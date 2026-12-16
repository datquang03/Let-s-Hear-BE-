import jwt from "jsonwebtoken";
import { createHash, randomUUID } from "node:crypto";
import User from "../model/user.model.js";

export function readSession(req) {
  const token = req.headers.cookie?.split(";").map(c => c.trim())
    .find(c => c.startsWith("token="))?.slice(6);
  if (!token) return null;
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    if (typeof payload.id !== "string") return null;
    return { id: payload.id, key: sessionKey(token), exp: payload.exp };
  } catch {
    return null;
  }
}

const sessionKey = token => createHash("sha256").update(token).digest("hex");

export async function touchPresence({ id, key, exp }) {
  const now = new Date();
  const until = new Date(Math.min(Date.now() + 120_000, exp ? exp * 1000 : Infinity));
  // Replace this session and prune expired sessions atomically across serverless instances.
  await User.updateOne({ _id: id, isActive: true }, [
    { $set: { presence: { $concatArrays: [
      { $filter: {
        input: { $ifNull: ["$presence", []] },
        cond: { $and: [{ $gt: ["$$this.until", now] }, { $ne: ["$$this.key", key] }] },
      } },
      [{ key, until }],
    ] } } },
  ], { updatePipeline: true, timestamps: false });
}

const DAY_MS = 86_400_000;
const REMEMBER_MS = 30 * DAY_MS;

export const sessionCookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production" || process.env.VERCEL === "1",
  sameSite: "lax",
});

export async function setSessionCookie(res, userId, remember) {
  const persistent = remember === true;
  const token = jwt.sign({ id: userId }, process.env.JWT_SECRET, {
    jwtid: randomUUID(),
    expiresIn: persistent ? REMEMBER_MS / 1000 : process.env.JWT_EXPIRES_IN || "1d",
  });
  await touchPresence({ id: userId, key: sessionKey(token), exp: jwt.decode(token).exp });
  const options = sessionCookieOptions();
  if (persistent) options.maxAge = REMEMBER_MS;
  else if (remember === undefined) options.maxAge = DAY_MS;
  return res.cookie("token", token, options);
}
