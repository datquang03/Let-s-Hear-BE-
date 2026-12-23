import { readSession, touchPresence } from "../service/auth-session.service.js";
import User from "../model/user.model.js";

const unauthorized = (res) =>
  res.status(401).json({ message: "Vui lòng đăng nhập để tiếp tục" });

const forbidden = (res) =>
  res
    .status(403)
    .json({ message: "Bạn không có quyền truy cập chức năng này" });

const authenticate = async (req, res, next) => {
  const payload = readSession(req);
  if (!payload) return unauthorized(res);

  try {
    const user = await User.findById(payload.id).select("role isActive +presence");
    if (!user) {
      return unauthorized(res);
    }
    if (!user.isActive) {
      return res.status(403).json({ message: "Tài khoản của bạn đã bị khóa" });
    }

    const current = user.presence?.find(entry => entry.key === payload.key);
    if (!current || current.until.getTime() <= Date.now() + 90_000) {
      await touchPresence(payload);
    }
    req.user = { id: String(user._id), role: user.role };
    req.sessionKey = payload.key;
    req.sessionExpiresAt = payload.exp ? payload.exp * 1000 : Infinity;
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
