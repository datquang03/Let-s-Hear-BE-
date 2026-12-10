import User from "../model/user.model.js";

export const getAllUsers = async (req, res) => {
  try {
    const users = await User.find().select("-password");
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
    const user = await User.findById(userId).select("-password");
    if (!user) {
      return res.status(404).json({ message: "Người dùng không tồn tại" });
    }
    res.status(200).json({ data: user });
  } catch (error) {
    res.status(500).json({
      message: "Không thể lấy thông tin người dùng",
      error: error.message || "Đã xảy ra lỗi khi lấy thông tin người dùng",
    });
  }
};

export const updateUser = async (req, res) => {
  try {
    const userId = req.params.id;
    const updates = {};
    const isAdmin = req.user.role === "admin";

    if (isAdmin) {
      for (const field of ["username", "email", "role", "isActive", "avatar"]) {
        if (req.body[field] !== undefined) updates[field] = req.body[field];
      }
    }
    if (req.file) {
      updates.avatar = `/uploads/avatars/${req.file.filename}`;
    }
    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ message: "Không có thông tin để cập nhật" });
    }

    const user = await User.findByIdAndUpdate(
      userId,
      { $set: updates },
      { new: true, runValidators: true },
    ).select("-password");
    if (!user) {
      return res.status(404).json({ message: "Người dùng không tồn tại" });
    }
    res.status(200).json({ data: user });
  } catch (error) {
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
    ).select("-password");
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
