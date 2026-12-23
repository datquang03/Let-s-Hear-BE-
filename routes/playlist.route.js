import {r2Origin} from "../config/media-origins.js";
import { enrichTracks } from "../service/playable-song.service.js";
import { Router } from "express";
import authenticate from "../middlewares/auth.middleware.js";
import { readSession } from "../service/auth-session.service.js";
import { createPlaylistCoverToken, readSongBlob, SongBlobError } from "../service/song-blob.service.js";
import Playlist from "../model/playlist.model.js";
import User from "../model/user.model.js";
import Song, { playable } from "../model/song.model.js";
import { Saved, removeNotifications, notify } from "../model/social.model.js";
import { check, id, list, errors } from "./social-utils.js";
import { availableTracks } from "../service/availability.service.js";

const router = Router();
const active = { isDeleted: { $ne: true } };
const summary = filter => Playlist.find(filter).select("-songs -__v").populate("owner", "username avatar");
const newest = { updatedAt: -1, _id: -1 };
router.use((_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); });
router.get("/", authenticate, (req, res) => list(req, res, summary({ owner: req.user.id }), newest));
router.get("/saved", authenticate, async (req, res) => {
  const ids = await Saved.distinct("playlist", { user: req.user.id });
  return list(req, res, summary({ _id: { $in: ids }, isPublic: true }), newest);
});
router.get("/user/:userId", (req, res) =>
  list(req, res, summary({ owner: id(req.params.userId), isPublic: true }), newest));

router.post("/cover-upload-token", authenticate, createPlaylistCoverToken);

async function fields(req) {
  const body = req.body ?? {};
  const result = {};
  for (const key of ["name", "description", "coverImage", "isPublic"]) {
    if (!Object.hasOwn(body, key)) continue;
    const value = body[key];
    if (key === "isPublic") check(typeof value === "boolean");
    else if (key === "coverImage") check(value === null || (typeof value === "string" &&
      value.length <= 2048 && URL.parse(value)?.protocol === "https:"));
    else check(typeof value === "string");
    result[key] = value;
  }
  if (Object.hasOwn(body, "blobCoverUrl")) {
    check(!Object.hasOwn(body, "coverImage"), "Chỉ gửi một ảnh bìa");
    result.coverImage = body.blobCoverUrl;
  }
  if (Object.hasOwn(body, "blobCoverUrl") ||
      (r2Origin() && URL.parse(result.coverImage ?? "")?.origin===r2Origin()) ||
      URL.parse(result.coverImage ?? "")?.hostname.endsWith(".blob.vercel-storage.com")) {
    const image = await readSongBlob(result.coverImage, "playlistCover", req.user.id);
    result.coverImage = image.coverImage;
  }
  check(Object.keys(result).length);
  return result;
}
router.post("/", authenticate, async (req, res) => {
  const data = await Playlist.create({ owner: req.user.id, isPublic: false, ...await fields(req) });
  res.status(201).json({ data });
});

router.param("pid", (req, res, next, value) => { req.pid = id(value); next(); });
router.get("/:pid", async (req, res) => {
  const session = readSession(req);
  const viewer = session && await User.exists({ _id: session.id, isActive: true }) ? session.id : null;
  const data = await Playlist.findOne({ _id: req.pid, ...(viewer ?
    { $or: [{ isPublic: true }, { owner: viewer }] } : { isPublic: true }) })
    .populate("owner", "username avatar").populate({ path: "songs.song", match: playable }).lean();
  check(data, "Không tìm thấy playlist", 404);
  const available = await availableTracks(data.songs.map(item => item.song).filter(Boolean));
  const tracks = new Map((await enrichTracks(available)).map(song => [String(song._id), song]));
  data.songs = data.songs.flatMap(item => {
    const song = tracks.get(String(item.song?._id));
    return song ? [{ ...item, song }] : [];
  });
  data.isSaved = !!viewer && !!await Saved.exists({ user: viewer, playlist: req.pid });
  res.json({ data });
});
router.use(authenticate);
router.put("/:pid/save", async (req, res) => {
  const playlist = await Playlist.findOne({ _id: req.pid, isPublic: true });
  check(playlist, "Không tìm thấy playlist", 404);
  check(!playlist.owner.equals(req.user.id), "Đây là playlist của bạn");
  const key = { user: req.user.id, playlist: req.pid };
  await Saved.updateOne(key, { $setOnInsert: key }, { upsert: true });
  await notify({ actor: req.user.id, recipient: playlist.owner, playlist: req.pid, type: "playlist_saved" });
  res.json({ data: { isSaved: true } });
});
router.delete("/:pid/save", async (req, res) => {
  await Saved.deleteOne({ user: req.user.id, playlist: req.pid });
  res.json({ data: { isSaved: false } });
});
router.post("/:pid/share", async (req, res) => {
  const recipient = id(req.body?.userId);
  check(!recipient.equals(req.user.id) && await User.exists({ _id: recipient, isActive: true }));
  check(await Playlist.exists({ _id: req.pid, isPublic: true }), "Không tìm thấy playlist", 404);
  await notify({ actor: req.user.id, recipient, playlist: req.pid, type: "playlist_shared" });
  res.sendStatus(204);
});

async function owned(req, res, next) {
  const data = await Playlist.findOne({ _id: req.pid, owner: req.user.id });
  check(data, "Không tìm thấy playlist của bạn", 404);
  req.playlist = data;
  next();
}
async function clearLinks(playlist) {
  await Promise.all([Saved.deleteMany({ playlist }), removeNotifications({ playlist })]);
}
router.patch("/:pid", owned, async (req, res) => {
  const changes = await fields(req);
  const data = await req.playlist.set(changes).save();
  if (changes.isPublic === false) await clearLinks(req.pid);
  res.json({ data });
});
router.delete("/:pid", owned, async (req, res) => {
  await req.playlist.deleteOne();
  await clearLinks(req.pid);
  res.sendStatus(204);
});
router.put("/:pid/songs/:songId", owned, async (req, res) => {
  const song = id(req.params.songId);
  check(await Song.exists({ _id: song, ...active }), "Không tìm thấy bài hát", 404);
  const data = req.playlist;
  if (!data.songs.some(item => item.song.equals(song))) {
    check(data.songs.length < 500, "Playlist tối đa 500 bài");
    data.songs.push({ song });
    await data.save();
  }
  res.json({ data });
});
router.delete("/:pid/songs/:songId", owned, async (req, res) => {
  const song = id(req.params.songId);
  const data = req.playlist;
  data.songs = data.songs.filter(item => !item.song.equals(song));
  res.json({ data: await data.save() });
});
router.put("/:pid/order", owned, async (req, res) => {
  const data = req.playlist;
  const ids = req.body?.songIds;
  check(Array.isArray(ids) && ids.length <= 500);
  const entries = new Map(data.songs.map(entry => [String(entry.song), entry]));
  const tracks = await Song.find({ _id: { $in: [...entries.keys()] }, ...playable }).select("audioFile").lean();
  const live = (await availableTracks(tracks)).map(s => s._id);
  const order = ids.map(value => String(id(value)));
  check(order.length === live.length && new Set(order).size === live.length &&
    live.every(value => order.includes(String(value))), "Hãy gửi đủ các bài đang có, mỗi bài một lần");
  data.songs = order.map(key => entries.get(key)).concat(data.songs.filter(e => !order.includes(String(e.song))));
  res.json({ data: await data.save() });
});
router.use((error, req, res, next) => {
  if (error instanceof SongBlobError) return res.status(error.status).json({ message: error.message });
  return next(error);
});
router.use(errors);
export default router;
