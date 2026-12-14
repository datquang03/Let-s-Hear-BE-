import mongoose from "mongoose";
import Artist from "../model/artist.model.js";
import {
  ArtistAvatarError,
  removeArtistAvatar,
  storeArtistAvatar,
} from "../service/artist-avatar.service.js";

const activeArtist = { isDeleted: { $ne: true } };
const artistFields = "name avatar createdAt updatedAt";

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
  const updates = {};

  if (create || name !== undefined) {
    if (typeof name !== "string" || !name.trim() || name.trim().length > 100) {
      return res.status(400).json({ message: "Tên nghệ sĩ phải có từ 1 đến 100 ký tự" });
    }
    updates.name = name.trim();
  }
  if (req.file) updates.avatar = await storeArtistAvatar(req.file);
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
    if (req.file) await removeArtistAvatar(updates.avatar);
    return res.status(404).json({ message: "Nghệ sĩ không tồn tại" });
  }
  if (updates.avatar !== undefined) await removeArtistAvatar(previous.avatar);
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
  await removeArtistAvatar(previous.avatar);
  return res.status(204).end();
};

export const handleArtistError = (error, _req, res, _next) => {
  if (error instanceof ArtistAvatarError) {
    return res.status(error.status).json({ message: error.message });
  }
  console.error("Không thể xử lý yêu cầu nghệ sĩ", error);
  return res.status(500).json({ message: "Không thể xử lý yêu cầu nghệ sĩ" });
};
