import jwt from "jsonwebtoken";
import User from "../model/user.model.js";

const unauthorized = (res) =>
  res.status(401).json({ message: "Vui lòng đăng nhập để tiếp tục" });

const forbidden = (res) =>
  res
    .status(403)
    .json({ message: "Bạn không có quyền truy cập chức năng này" });

const authenticate = async (req, res, next) => {
  const tokenCookie = req.headers.cookie
    ?.split(";")
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith("token="));
  const token = tokenCookie?.slice("token=".length);

  if (!token) {
    return unauthorized(res);
  }

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res
      .status(401)
      .json({ message: "Phiên đăng nhập không hợp lệ hoặc đã hết hạn" });
  }

  if (typeof payload !== "object" || typeof payload.id !== "string") {
    return unauthorized(res);
  }

  try {
    const user = await User.findById(payload.id).select("role isActive");
    if (!user) {
      return unauthorized(res);
    }
    if (!user.isActive) {
      return res.status(403).json({ message: "Tài khoản của bạn đã bị khóa" });
    }

    req.user = { id: String(user._id), role: user.role };
    return next();
  } catch (error) {
    console.error("Không thể xác thực tài khoản:", error);
    return res.status(500).json({ message: "Không thể xác thực tài khoản" });
  }
};

export const isAdmin = (req, res, next) => {
  if (!req.user) {
    return unauthorized(res);
  }
  if (req.user.role !== "admin") {
    return forbidden(res);
  }
  return next();
};

export default authenticate;
