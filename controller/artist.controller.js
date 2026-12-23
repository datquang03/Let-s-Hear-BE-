import {partitioned} from "../config/database-manager.js";
import {songCounts} from "../service/history-store.js";
import mongoose from "mongoose";
import Artist, { ARTIST_PROFILE_TEXT } from "../model/artist.model.js";
import ListeningHistory from "../model/listeningHistory.model.js";
import Song from "../model/song.model.js";
import {
  ArtistAvatarError,
  removeArtistAvatar,
  storeArtistAvatar,
} from "../service/artist-avatar.service.js";

const activeArtist = { isDeleted: { $ne: true } };
const artistFields = "name avatar realName nationality hometown birthDate biography createdAt updatedAt";

const artistData = (artist) => ({
  _id: artist._id,
  ...Object.fromEntries(artistFields.split(" ").map((field) => [field, artist[field] ?? null])),
});

async function popularAcrossClusters(artist) {
  const filter={artistId:artist._id,isDeleted:{$ne:true}};
  const counts=await songCounts(await Song.distinct("_id",filter));
  const top=counts.sort((a,b)=>b.totalListens-a.totalListens || String(a._id).localeCompare(String(b._id))).slice(0,10);
  const songs=await Song.find({...filter,_id:{$in:top.map(r=>r._id)}}).select("-isDeleted -deleteAt").lean();
  return top.flatMap(row=>{
    const song=songs.find(s=>s._id.equals(row._id));
    return song?[{...song,totalListens:row.totalListens}]:[];
  });
}

const getPopularSongs = (artist) => (partitioned() ? popularAcrossClusters(artist) : Song.aggregate([
  { $match: { artistId: artist._id, isDeleted: { $ne: true } } },
  {
    $lookup: {
      from: ListeningHistory.collection.name,
      localField: "_id",
      foreignField: "song",
      pipeline: [{ $count: "total" }],
      as: "listens",
    },
  },
  { $unwind: "$listens" },
  { $sort: { "listens.total": -1, _id: 1 } },
  { $limit: 10 },
  { $set: { totalListens: "$listens.total" } },
  { $project: { isDeleted: 0, deleteAt: 0, listens: 0 } },
])).then((songs) => songs.map((song) => ({
  ...song,
  artist: artist.name,
  artistDetails: { _id: artist._id, name: artist.name, avatar: artist.avatar },
})));

export const validateArtistId = (req, res, next) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) {
    return res.status(400).json({ message: "ID nghệ sĩ không hợp lệ" });
  }
  return next();
};

export const listArtists = async (_req, res) => {
  const data = await Artist.find(activeArtist).select(artistFields)
    .collation({ locale: "vi", strength: 2 }).sort({ name: 1, _id: 1 }).lean();
  return res.json({ data: data.map(artistData) });
};

export const getArtist = async (req, res) => {
  const data = await Artist.findOne({ _id: req.params.id, ...activeArtist })
    .select(artistFields).lean();
  if (!data) return res.status(404).json({ message: "Nghệ sĩ không tồn tại" });
  const popularSongs = await getPopularSongs(data);
  return res.json({ data: { ...artistData(data), popularSongs } });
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
  for (const [field, maxLength] of Object.entries(ARTIST_PROFILE_TEXT)) {
    const value = req.body?.[field];
    if (value === undefined) continue;
    if (value !== null && (typeof value !== "string" || value.length > maxLength)) {
      return res.status(400).json({ message: `${field} phải là văn bản, tối đa ${maxLength} ký tự` });
    }
    updates[field] = value?.replace(/\r\n?/g, "\n").trim() || null;
  }
  const birthDate = req.body?.birthDate;
  if (birthDate !== undefined) {
    if (birthDate === null || birthDate === "") {
      updates.birthDate = null;
    } else {
      const validFormat = typeof birthDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(birthDate);
      const date = validFormat ? new Date(`${birthDate}T00:00:00.000Z`) : null;
      if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== birthDate) {
        return res.status(400).json({ message: "Ngày sinh phải là ngày hợp lệ theo định dạng YYYY-MM-DD" });
      }
      updates.birthDate = birthDate;
    }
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
