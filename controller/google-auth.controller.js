import { createHash, createPublicKey, randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import User from "../model/user.model.js";
import { sessionCookieOptions, setSessionCookie } from "../service/auth-session.service.js";

const cookieName = "google_oauth";
const flowLifetime = 600;
const randomToken = () => randomBytes(32).toString("base64url");
const flowCookieOptions = () => ({ ...sessionCookieOptions(), path: "/api/auth/google" });
const flowAudience = "lets-hear:google-oauth";

const getGoogleConfig = () => {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const redirectUri = process.env.GOOGLE_REDIRECT_URI?.trim();
  if (!clientId || !clientSecret || !redirectUri || !process.env.JWT_SECRET) return null;
  return { clientId, clientSecret, redirectUri };
};

const clientUrl = (path) => new URL(path, process.env.CLIENT_URL || "http://localhost:5173");

const redirectError = (res, reason) => {
  const url = clientUrl("/login");
  url.searchParams.set("google", reason);
  return res.redirect(303, url.href);
};

export const startGoogleLogin = (_req, res) => {
  res.set("Cache-Control", "no-store");
  const config = getGoogleConfig();
  if (!config) return redirectError(res, "unavailable");

  const state = randomToken();
  const nonce = randomToken();
  const verifier = randomToken();
  const flow = jwt.sign({ state, nonce, verifier }, process.env.JWT_SECRET, {
    algorithm: "HS256",
    audience: flowAudience,
    expiresIn: flowLifetime,
  });
  res.cookie(cookieName, flow, { ...flowCookieOptions(), maxAge: flowLifetime * 1000 });

  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    prompt: "select_account",
    scope: "openid email profile",
    state,
    nonce,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  }).toString();
  return res.redirect(302, url.href);
};

async function exchangeGoogleCode(code, flow, { clientId, clientSecret, redirectUri }) {
  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
      code_verifier: flow.verifier,
    }),
  });
  if (!tokenResponse.ok) throw new Error("Google token exchange failed");
  const { id_token: idToken } = await tokenResponse.json();
  const header = typeof idToken === "string" && jwt.decode(idToken, { complete: true })?.header;
  if (header?.alg !== "RS256" || typeof header.kid !== "string") {
    throw new Error("Invalid Google token header");
  }

  const keyResponse = await fetch("https://www.googleapis.com/oauth2/v3/certs", {
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  if (!keyResponse.ok) throw new Error("Google signing keys unavailable");
  const { keys } = await keyResponse.json();
  const jwk = keys.find(({ kid, kty }) => kid === header.kid && kty === "RSA");
  if (!jwk) throw new Error("Unknown Google signing key");
  const claims = jwt.verify(idToken, createPublicKey({ key: jwk, format: "jwk" }), {
    algorithms: ["RS256"],
    audience: clientId,
    issuer: ["https://accounts.google.com", "accounts.google.com"],
  });
  if (
    !Number.isFinite(claims.exp) || claims.nonce !== flow.nonce ||
    (claims.azp !== undefined && claims.azp !== clientId) ||
    typeof claims.sub !== "string" || !claims.sub || claims.sub.length > 255 ||
    typeof claims.email !== "string" || claims.email_verified !== true
  ) {
    throw new Error("Invalid Google identity claims");
  }
  return claims;
}

async function resolveGoogleIdentity(googleSubject, email) {
  const user = await User.findOne({ googleSubject });
  if (user) return { user };
  // Email may change or be reassigned. Never replace a linked Google subject.
  const conflict = await User.findOne({ email }).select("isActive isEmailVerified +googleSubject");
  if (!conflict) return null;
  // Another callback may have created the user between the two reads.
  if (conflict.googleSubject === googleSubject) return { user: conflict };
  return { error: conflict.googleSubject ? "google_account_mismatch" : "email_in_use" };
}

async function findOrCreateGoogleUser(claims) {
  const googleSubject = claims.sub;
  const email = claims.email.trim().toLowerCase();
  const existing = await resolveGoogleIdentity(googleSubject, email);
  if (existing) return existing;

  const name = typeof claims.name === "string" ? claims.name : "";
  const prefix = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 17);
  try {
    const user = await User.create({
      googleSubject,
      email,
      username: `${prefix || "google"}_${randomBytes(6).toString("hex")}`,
      isEmailVerified: true,
    });
    return { user };
  } catch (error) {
    if (error.code !== 11000) throw error;
    const concurrent = await resolveGoogleIdentity(googleSubject, email);
    if (concurrent) return concurrent;
    throw error;
  }
}

export const finishGoogleLogin = async (req, res) => {
  res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  res.clearCookie(cookieName, flowCookieOptions());
  const config = getGoogleConfig();
  if (!config) return redirectError(res, "unavailable");

  const flowToken = req.headers.cookie?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${cookieName}=`))
    ?.slice(cookieName.length + 1);
  let flow;
  try {
    flow = jwt.verify(flowToken, process.env.JWT_SECRET, { algorithms: ["HS256"], audience: flowAudience });
  } catch {
    return redirectError(res, "expired");
  }

  if (typeof req.query.state !== "string" || req.query.state !== flow.state) {
    return redirectError(res, "expired");
  }
  if (req.query.error === "access_denied") return redirectError(res, "cancelled");
  if (typeof req.query.code !== "string" || !req.query.code) return redirectError(res, "failed");

  try {
    const claims = await exchangeGoogleCode(req.query.code, flow, config);
    const { user, error } = await findOrCreateGoogleUser(claims);
    if (error) return redirectError(res, error);
    if (!user.isActive || !user.isEmailVerified) return redirectError(res, "blocked");

    return (await setSessionCookie(res, user._id, false)).redirect(303, clientUrl("/").href);
  } catch (error) {
    console.error("Đăng nhập Google thất bại", { name: error.name });
    return redirectError(res, "failed");
  }
};
