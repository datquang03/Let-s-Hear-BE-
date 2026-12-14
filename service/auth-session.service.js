import jwt from "jsonwebtoken";

const DAY_MS = 86_400_000;
const REMEMBER_MS = 30 * DAY_MS;

export const sessionCookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production" || process.env.VERCEL === "1",
  sameSite: "lax",
});

export function setSessionCookie(res, userId, remember) {
  const persistent = remember === true;
  const token = jwt.sign({ id: userId }, process.env.JWT_SECRET, {
    expiresIn: persistent ? REMEMBER_MS / 1000 : process.env.JWT_EXPIRES_IN || "1d",
  });
  const options = sessionCookieOptions();
  if (persistent) options.maxAge = REMEMBER_MS;
  else if (remember === undefined) options.maxAge = DAY_MS;
  return res.cookie("token", token, options);
}
