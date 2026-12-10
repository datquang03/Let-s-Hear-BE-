import express from "express";
import {
  getAllUsers,
  getUserById,
  updateUser,
  updateUserStatus,
} from "../controller/user.controller.js";
import authenticate, { isAdmin } from "../middlewares/auth.middleware.js";
import uploadAvatar from "../middlewares/avatar-upload.middleware.js";

const router = express.Router();

const authorizeUserUpdate = (req, res, next) => {
  if (req.user.role !== "admin" && req.user.id !== req.params.id) {
    return res
      .status(403)
      .json({ message: "Bạn không có quyền cập nhật hồ sơ này" });
  }
  return next();
};

router.get("/", authenticate, isAdmin, getAllUsers);
router.get("/:id", authenticate, getUserById);
router.put("/:id", authenticate, authorizeUserUpdate, uploadAvatar, updateUser);
router.patch("/:id/status", authenticate, isAdmin, updateUserStatus);

export default router;
