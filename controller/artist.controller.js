import { unlink } from "node:fs/promises";
import { join } from "node:path";
import mongoose from "mongoose";
import Artist from "../model/artist.model.js";
import { artistAvatarDirectory } from "../middlewares/avatar-upload.middleware.js";

const activeArtist = { isDeleted: { $ne: true } };
const avatarPrefix = "/uploads/artist-avatars/";
const artistFields = "name avatar createdAt updatedAt";

const removeAvatar = async (avatar) => {
  if (!avatar?.startsWith(avatarPrefix)) return;
  const filename = avatar.slice(avatarPrefix.length);
  if (!/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}\.(gif|jpg|png|webp)$/i.test(filename)) {
    return;
  }
  try {
    await unlink(join(artistAvatarDirectory, filename));
  } catch (error) {
    if (error.code !== "ENOENT") console.error("Không thể xóa avatar nghệ sĩ", error);
  }
};

const artistData = ({ _id, name, avatar, createdAt, updatedAt }) => ({
  _id, name, avatar, createdAt, updatedAt,
});

export const validateArtistId = (req, res, next) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) {
    return res.status(400).json({ message: "ID nghệ sĩ không hợp lệ" });
  }
  return next();
};

export const listArtists = async (_req, res) => {
  const data = await Artist.find(activeArtist).select(artistFields)
    .collation({ locale: "vi", strength: 2 }).sort({ name: 1, _id: 1 }).lean();
  return res.json({ data });
};

export const getArtist = async (req, res) => {
  const data = await Artist.findOne({ _id: req.params.id, ...activeArtist })
    .select(artistFields).lean();
  if (!data) return res.status(404).json({ message: "Nghệ sĩ không tồn tại" });
  return res.json({ data });
};

const saveArtist = (create) => async (req, res) => {
  const { name, avatar } = req.body || {};
  const uploadedAvatar = req.file && avatarPrefix + req.file.filename;
  const updates = {};

  if (create || name !== undefined) {
    if (typeof name !== "string" || !name.trim() || name.trim().length > 100) {
      await removeAvatar(uploadedAvatar);
      return res.status(400).json({ message: "Tên nghệ sĩ phải có từ 1 đến 100 ký tự" });
    }
    updates.name = name.trim();
  }
  if (uploadedAvatar) updates.avatar = uploadedAvatar;
  else if (avatar === null || avatar === "") updates.avatar = null;
  else if (avatar !== undefined) {
    return res.status(400).json({ message: "Hãy gửi ảnh qua trường file avatar" });
  }
  if (Object.keys(updates).length === 0) {
    return res.status(400).json({ message: "Không có thông tin để cập nhật" });
  }

  if (create) {
    const artist = await Artist.create(updates);
    return res.status(201).json({ data: artistData(artist) });
  }

  const updatedAt = new Date();
  const previous = await Artist.findOneAndUpdate(
    { _id: req.params.id, ...activeArtist },
    { $set: { ...updates, updatedAt } },
    { runValidators: true, timestamps: false },
  ).lean();
  if (!previous) {
    await removeAvatar(uploadedAvatar);
    return res.status(404).json({ message: "Nghệ sĩ không tồn tại" });
  }
  if (updates.avatar !== undefined) await removeAvatar(previous.avatar);
  return res.json({ data: artistData({ ...previous, ...updates, updatedAt }) });
};

export const createArtist = saveArtist(true);
export const updateArtist = saveArtist(false);

export const deleteArtist = async (req, res) => {
  const previous = await Artist.findOneAndUpdate(
    { _id: req.params.id, ...activeArtist },
    { $set: { isDeleted: true, avatar: null } },
  ).lean();
  if (!previous) return res.status(404).json({ message: "Nghệ sĩ không tồn tại" });
  await removeAvatar(previous.avatar);
  return res.status(204).end();
};

export const handleArtistError = async (error, req, res, _next) => {
  if (req.file) await removeAvatar(avatarPrefix + req.file.filename);
  console.error("Không thể xử lý yêu cầu nghệ sĩ", error);
  return res.status(500).json({ message: "Không thể xử lý yêu cầu nghệ sĩ" });
};
