import mongoose from "mongoose";
import User, { publicUser } from "../model/user.model.js";
import {
  createUserAvatarToken,
  readUserAvatar,
  storeUserAvatar,
  UserAvatarError,
} from "../service/user-avatar.service.js";

export const getUserAvatarUploadToken = async (req, res, next) => {
  try {
    if (!await User.exists({ _id: req.params.id })) {
      return res.status(404).json({ message: "Người dùng không tồn tại" });
    }
    const data = await createUserAvatarToken(req.params.id, req.body?.contentType);
    return res.set("Cache-Control", "no-store").json({ data });
  } catch (error) {
    if (error instanceof UserAvatarError) return res.status(error.status).json({ message: error.message });
    return next(error);
  }
};

export const getAllUsers = async (req, res) => {
  try {
    const users = await User.find().select("+presence");
    res.status(200).json({ data: users });
  } catch (error) {
    res.status(500).json({
      message: "Không thể lấy danh sách người dùng",
      error: error.message || "Đã xảy ra lỗi khi lấy danh sách người dùng",
    });
  }
};

export const getUserById = async (req, res) => {
  try {
    const userId = req.params.id;
    res.set("Cache-Control", "private, no-store");
    if (!mongoose.isObjectIdOrHexString(userId)) {
      return res.status(400).json({ message: "ID người dùng không hợp lệ" });
    }
    const canViewAccount = req.user.id === userId.toLowerCase() || req.user.role === "admin";
    const user = canViewAccount
      ? await User.findById(userId).select("+presence")
      : await User.findOne({ _id: userId, isActive: true })
          .select("username avatar role createdAt isActive +presence").lean();
    if (!user) {
      return res.status(404).json({ message: "Người dùng không tồn tại" });
    }
    const data = canViewAccount ? user : { ...publicUser(user), createdAt: user.createdAt };
    res.status(200).json({ data });
  } catch (error) {
    res.status(500).json({
      message: "Không thể lấy thông tin người dùng",
    });
  }
};

export const updateUser = async (req, res) => {
  try {
    const userId = req.params.id;
    const updates = {};
    const isAdmin = req.user.role === "admin";
    const body = req.body || {};

    if (isAdmin) {
      for (const field of ["username", "email", "role", "isActive", "avatar"]) {
        if (body[field] !== undefined) updates[field] = body[field];
      }
    }
    if (req.file && body.blobAvatarUrl !== undefined) {
      return res.status(400).json({ message: "Chỉ gửi một ảnh hồ sơ mỗi lần cập nhật" });
    }
    if (req.file || body.blobAvatarUrl !== undefined) {
      if (!await User.exists({ _id: userId })) {
        return res.status(404).json({ message: "Người dùng không tồn tại" });
      }
      updates.avatar = req.file
        ? await storeUserAvatar(userId, req.file)
        : await readUserAvatar(userId, body.blobAvatarUrl);
    }
    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ message: "Không có thông tin để cập nhật" });
    }

    const user = await User.findByIdAndUpdate(
      userId,
      { $set: updates },
      { new: true, runValidators: true },
    ).select("+presence");
    if (!user) {
      return res.status(404).json({ message: "Người dùng không tồn tại" });
    }
    res.status(200).json({ data: user });
  } catch (error) {
    if (error instanceof UserAvatarError) return res.status(error.status).json({ message: error.message });
    res.status(500).json({
      message: "Không thể cập nhật thông tin người dùng",
      error: error.message || "Đã xảy ra lỗi khi cập nhật thông tin người dùng",
    });
  }
};

export const updateUserStatus = async (req, res) => {
  try {
    const userId = req.params.id;
    const { isActive } = req.body;
    const user = await User.findByIdAndUpdate(
      userId,
      { isActive },
      { new: true },
    ).select("+presence");
    if (!user) {
      return res.status(404).json({ message: "Người dùng không tồn tại" });
    }
    res.status(200).json({ data: user });
  } catch (error) {
    res.status(500).json({
      message: "Không thể cập nhật trạng thái người dùng",
      error:
        error.message || "Đã xảy ra lỗi khi cập nhật trạng thái người dùng",
    });
  }
};
