import express from "express";
import mongoose from "mongoose";
import authenticate, { isAdmin } from "../middlewares/auth.middleware.js";
import Album, { ACTIVE_ALBUM_FILTER } from "../model/album.model.js";
import { readSongBlob, SongBlobError } from "../service/song-blob.service.js";

const router = express.Router();
const albumFields = "name description coverImage createdAt updatedAt";
const activeAlbumById = (id) => ({ _id: id, ...ACTIVE_ALBUM_FILTER });
const notFound = (res) => res.status(404).json({ message: "Album không tồn tại" });

router.param("id", (req, res, next, id) => {
  if (!mongoose.isObjectIdOrHexString(id)) {
    return res.status(400).json({ message: "ID album không hợp lệ" });
  }
  return next();
});

router.get("/", async (_req, res) => {
  const data = await Album.find(ACTIVE_ALBUM_FILTER).select(albumFields)
    .collation({ locale: "vi", strength: 2 }).sort({ name: 1, _id: 1 }).lean();
  return res.json({ data });
});

router.get("/:id", async (req, res) => {
  const data = await Album.findOne(activeAlbumById(req.params.id)).select(albumFields).lean();
  return data ? res.json({ data }) : notFound(res);
});

const saveAlbum = (create) => async (req, res) => {
  const { name, description, blobCoverUrl, coverImage } = req.body || {};
  const updates = {};
  if (description !== undefined) {
    if (description !== null && (typeof description !== "string" || description.trim().length > 2000)) {
      return res.status(400).json({ message: "Mô tả album tối đa 2000 ký tự" });
    }
    updates.description = description?.trim() || null;
  }
  if (create || name !== undefined) {
    if (typeof name !== "string" || !name.trim() || name.trim().length > 100) {
      return res.status(400).json({ message: "Tên album phải có từ 1 đến 100 ký tự" });
    }
    updates.name = name.trim();
  }
  if (coverImage !== undefined && (coverImage !== null || blobCoverUrl !== undefined)) {
    return res.status(400).json({ message: "Gửi blobCoverUrl để thêm ảnh hoặc coverImage: null để bỏ ảnh" });
  }
  if (blobCoverUrl !== undefined) {
    Object.assign(updates, await readSongBlob(blobCoverUrl, "cover", req.user.id));
  } else if (coverImage === null) {
    updates.coverImage = null;
  }
  if (!Object.keys(updates).length) {
    return res.status(400).json({ message: "Không có thông tin để cập nhật" });
  }

  if (create) {
    const saved = await Album.create(updates);
    const { _id, name, description, coverImage, createdAt, updatedAt } = saved;
    return res.status(201).json({ data: { _id, name, description, coverImage, createdAt, updatedAt } });
  }
  const data = await Album.findOneAndUpdate(
    activeAlbumById(req.params.id), { $set: updates }, { returnDocument: "after", runValidators: true },
  ).select(albumFields).lean();
  return data ? res.json({ data }) : notFound(res);
};

router.post("/", authenticate, isAdmin, saveAlbum(true));
router.put("/:id", authenticate, isAdmin, saveAlbum(false));
router.delete("/:id", authenticate, isAdmin, async (req, res) => {
  const { matchedCount } = await Album.updateOne(
    activeAlbumById(req.params.id), { $set: { isDeleted: true } },
  );
  return matchedCount ? res.status(204).end() : notFound(res);
});

router.use((error, _req, res, _next) => {
  if (error instanceof SongBlobError) return res.status(error.status).json({ message: error.message });
  console.error("Không thể xử lý yêu cầu album", error);
  return res.status(500).json({ message: "Không thể xử lý yêu cầu album" });
});

export default router;
