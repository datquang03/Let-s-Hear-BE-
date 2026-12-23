import {partitioned} from "../config/database-manager.js";
import {combinedChart} from "./history-store.js";
import { signalsFor, personalizedMix } from "./recommendation.service.js";
import { deliver } from "./playable-song.service.js";
import { playable } from "../model/song.model.js";
import History from "../model/listeningHistory.model.js";
import Song from "../model/song.model.js";

const day = 86400000;
const active = { isDeleted: { $ne: true } };
export const moods = ["chill", "sad", "happy", "romantic", "energetic", "relaxing", "nostalgic", "focus"];

export function labels(value, field) {
  if (typeof value === "string") {
    if (value.trim().startsWith("[")) {
      try { value = JSON.parse(value); } catch { return null; }
    } else value = value.trim() ? value.split(",") : [];
  }
  if (!Array.isArray(value) || value.length > (field === "moods" ? 8 : 100) ||
      value.some(v => typeof v !== "string")) return null;
  const result = value.map(v => v.trim().normalize("NFC").toLowerCase());
  if (result.some(v => !v || v.length > 40 || (field === "moods" && !moods.includes(v)))) return null;
  return [...new Set(result)];
}

export async function chart(days, genre, limit) {
  const end = Date.now();
  const boundary = new Date(end - days * day);
  const rows = partitioned() ? await combinedChart({listenedAt:{$gte:new Date(end-days*day*2),$lte:new Date(end)}},boundary,genre) : await History.aggregate([
    { $match: { listenedAt: { $gte: new Date(end - days * day * 2), $lte: new Date(end) } } },
    { $group: { _id: { song: "$song", user: "$user", current: { $gte: ["$listenedAt", boundary] } },
      plays: { $sum: 1 } } },
    { $group: { _id: { song: "$_id.song", current: "$_id.current" }, listeners: { $sum: 1 },
      plays: { $sum: "$plays" }, capped: { $sum: { $min: ["$plays", 5] } } } },
    { $lookup: { from: Song.collection.name, localField: "_id.song", foreignField: "_id",
      pipeline: [{ $match: { ...active, ...(genre ? { genre } : {}) } }, { $project: { _id: 1 } }], as: "track" } },
    { $match: { "track.0": { $exists: true } } },
    { $project: { _id: 0, song: "$_id.song", current: "$_id.current", plays: 1, listeners: 1,
      score: { $add: ["$capped", { $multiply: [3, "$listeners"] }] } } },
    { $sort: { score: -1, listeners: -1, song: 1 } },
  ]).collation({ locale: "vi", strength: 2 });
  const previous = new Map(rows.filter(r => !r.current).map((r, i) => [String(r.song), i + 1]));
  const top = rows.filter(r => r.current).slice(0, limit);
  const tracks = await Song.find({ ...active, _id: { $in: top.map(r => r.song) } }).lean();
  const byId = new Map(tracks.map(track => [String(track._id), track]));
  return top.map(({ song, plays, listeners, score }, i) => {
    const rank = i + 1;
    const previousRank = previous.get(String(song)) ?? null;
    return { rank, previousRank, change: previousRank ? previousRank - rank : null,
      plays, listeners, score, song: byId.get(String(song)) };
  }).filter(row => row.song);
}

async function starterMix(limit, filter) {
  const pool = await Song.find(filter).select("genre albumId album").sort({ _id: -1 }).limit(300).lean();
  const size = new Map();
  const keys = s => [s.genre && "g:" + s.genre, s.albumId || s.album && s.album !== "Chưa có tên album" && s.album]
    .filter(Boolean).map(String);
  for (const s of pool) for (const key of keys(s)) size.set(key, (size.get(key) || 0) + 1);
  const top = [...size].sort((a,b) => b[1] - a[1])[0]?.[0];
  const ids = pool.sort((a,b) => Number(keys(b).includes(top)) - Number(keys(a).includes(top)))
    .slice(0, limit).map(s => String(s._id));
  return ids;
}

export async function recommend(user, limit) {
  const signals = await signalsFor(user);
  if (!signals.history.length && !signals.favorites.length && !signals.events.length) {
    const ids = await starterMix(limit, { ...playable, _id: { $nin: signals.hidden } });
    return deliver(user, ids, {}, true);
  }
  return personalizedMix(user, "HOME", limit, signals);
}
