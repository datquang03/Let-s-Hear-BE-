import History from "../model/listeningHistory.model.js";
import Song from "../model/song.model.js";
import Favorite from "../model/favorite.model.js";

const day = 86400000;
const active = { isDeleted: { $ne: true } };
export const moods = ["chill", "sad", "happy", "romantic", "energetic", "relaxing", "nostalgic", "focus"];

export function labels(value, field) {
  if (typeof value === "string") {
    if (value.trim().startsWith("[")) {
      try { value = JSON.parse(value); } catch { return null; }
    } else value = value.trim() ? value.split(",") : [];
  }
  if (!Array.isArray(value) || value.length > (field === "moods" ? 8 : 15) ||
      value.some(v => typeof v !== "string")) return null;
  const result = value.map(v => v.trim().normalize("NFC").toLowerCase());
  if (result.some(v => !v || v.length > 40 || (field === "moods" && !moods.includes(v)))) return null;
  return [...new Set(result)];
}

export async function chart(days, genre, limit) {
  const end = Date.now();
  const boundary = new Date(end - days * day);
  const rows = await History.aggregate([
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

function attributes(track) {
  const pairs = [];
  if (track.genre) pairs.push(["genre", track.genre, 3]);
  if (track.artistId || (track.artist && track.artist !== "Chưa có tên tác giả"))
    pairs.push(["artist", String(track.artistId || track.artist), 4]);
  for (const value of track.moods ?? []) pairs.push(["mood", value, 2]);
  for (const value of track.tags ?? []) pairs.push(["tag", value, 1]);
  return pairs.map(([field, value, weight]) => [field + ":" + value.toLowerCase(), weight]);
}

async function starterMix(limit) {
  // Sample a distinct group so a large album doesn't crowd out smaller ones.
  const fields = Math.random() < 0.5 ? ["genre", "album"] : ["album", "genre"];
  let tracks = [];
  for (const field of fields) {
    const group = field === "genre" ? "$genre" : { $ifNull: ["$albumId", "$album"] };
    const [choice] = await Song.aggregate([
      { $match: active },
      { $group: { _id: group } },
      { $match: { _id: { $nin: [null, "", "Chưa có tên album"] } } },
      { $sample: { size: 1 } },
    ]);
    if (!choice) continue;
    tracks = await Song.aggregate([
      { $match: { ...active, $expr: { $eq: [group, { $literal: choice._id }] } } },
      { $sample: { size: limit } },
    ]);
    if (tracks.length) break;
  }
  if (tracks.length === limit) return tracks;
  const other = await Song.aggregate([
    { $match: { ...active, _id: { $nin: tracks.map(track => track._id) } } },
    { $sample: { size: limit - tracks.length } },
  ]);
  return tracks.concat(other);
}

export async function recommend(user, limit) {
  const [history, favorites] = await Promise.all([
    History.find({ user }).sort({ listenedAt: -1 }).limit(200).select("song listenedAt").lean(),
    Favorite.find({ user }).sort({ _id: -1 }).limit(100).select("song").lean(),
  ]);
  const weights = new Map();
  for (const row of history) {
    const key = String(row.song);
    const age = Math.max(0, Date.now() - row.listenedAt.getTime());
    weights.set(key, Math.min(5, (weights.get(key) || 0) + 1 / (1 + age / (30 * day))));
  }
  for (const row of favorites) weights.set(String(row.song), (weights.get(String(row.song)) || 0) + 5);
  const seeds = await Song.find({ ...active, _id: { $in: [...weights.keys()] } })
    .select("genre artist artistId tags moods").lean();
  if (!seeds.length) return starterMix(limit);
  const profile = new Map();
  for (const song of seeds) {
    for (const [key] of attributes(song))
      profile.set(key, (profile.get(key) || 0) + weights.get(String(song._id)));
  }
  const trending = await chart(7, "", 50);
  const boost = new Map(trending.map(r => [String(r.song._id), 3 / Math.sqrt(r.rank)]));
  const filters = [{ _id: { $in: [...boost.keys()] } }];
  for (const field of ["genre", "artist", "artistId", "tags", "moods"]) {
    const values = seeds.flatMap(s => s[field] || []);
    if (values.length) filters.push({ [field]: { $in: values } });
  }
  const unseen = { ...active, _id: { $nin: [...weights.keys()] } };
  const pool = filter => Song.find(filter).sort({ createdAt: -1, _id: -1 }).limit(300)
    .select("artist artistId genre tags moods createdAt").lean();
  const [matches, fresh] = await Promise.all([pool({ ...unseen, $or: filters }), pool(unseen)]);
  const candidates = new Map([...matches, ...fresh].map(s => [String(s._id), s]));
  // A small catalog can be entirely covered by this user's history.
  if (!candidates.size) {
    for (const song of seeds) candidates.set(String(song._id), song);
  }
  const score = s => attributes(s).reduce((sum, [key, weight]) =>
    sum + weight * Math.log1p(profile.get(key) || 0), boost.get(String(s._id)) || 0);
  const ranked = [...candidates.values()].map(song => ({ song, score: score(song) }))
    .sort((a, b) => b.score - a.score || b.song._id.toString().localeCompare(a.song._id.toString()));
  const counts = new Map(), selected = [], rest = [];
  for (const { song } of ranked) {
    const artist = String(song.artistId || song.artist);
    const n = counts.get(artist) || 0;
    (n < 2 ? selected : rest).push(song._id);
    counts.set(artist, n + 1);
  }
  const ids = selected.concat(rest).slice(0, limit);
  const tracks = await Song.find({ ...active, _id: { $in: ids } }).lean();
  const lookup = new Map(tracks.map(s => [String(s._id), s]));
  return ids.map(key => lookup.get(String(key))).filter(Boolean);
}
