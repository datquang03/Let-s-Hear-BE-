import { Router } from "express";
import { randomUUID } from "node:crypto";
import { availableTracks } from "../service/availability.service.js";
import { privateApi } from "../middlewares/playback.middleware.js";
import { isAdmin } from "../middlewares/auth.middleware.js";
import { check, errors, id, list } from "./social-utils.js";
import { personalizedMix } from "../service/recommendation.service.js";
import { autoplay, resolveContext, token, types } from "../service/autoplay.service.js";
import { Event, Hidden, State, Mix } from "../model/playback.model.js";
import Song, { playable } from "../model/song.model.js";
import Album from "../model/album.model.js";

export const music = Router();
export const sessions = Router();
const guard = [
  ...privateApi,
  (req,res,next) => {
    const allowed = req.path === "/me/not-interested" ? ["page", "limit"] : [];
    check(Object.keys(req.query).every(k => allowed.includes(k) && typeof req.query[k] === "string"));
    next();
  },
];
music.post("/me/recommendations/context", guard, async (req,res) =>
  res.json(await autoplay(req.user.id, req.body)));

music.post("/:songId/radio", guard, async (req,res) => {
  const songId = String(id(req.params.songId));
  const track = await Song.findOne({ _id: songId, ...playable }).select("audioFile").lean();
  check(track && (await availableTracks([track])).length, "Không tìm thấy bài hát", 404);
  const input = { ...req.body, context: { type: "SINGLE", id: songId }, seedSongIds: [songId] };
  res.json(await autoplay(req.user.id, input, "RADIO"));
});

music.post("/me/smart-shuffle", guard, async (req,res) => {
  check(["PLAYLIST","SAVED_PLAYLIST","FAVORITES"].includes(req.body.context?.type));
  res.json(await autoplay(req.user.id, req.body, "SMART_SHUFFLE"));
});

music.post("/me/mixes/:kind", guard, async (req,res) => {
  const { kind } = req.params;
  const { limit = 20 } = req.body;
  check(["DAILY","DISCOVER","ON_REPEAT","REDISCOVER","NEW","CHILL","FAVORITE_ARTISTS"].includes(kind));
  check(Number.isInteger(limit) && limit > 0 && limit <= 30);
  res.json({ data: await personalizedMix(req.user.id, kind, limit), meta: { kind, algorithmVersion: "v2" } });
});

music.post("/me/playback-events", guard, async (req,res) => {
  const user = req.user.id;
  const { eventId, playbackId, eventType, playedSeconds = 0, context, sessionId } = req.body;
  token(eventId);
  token(playbackId);
  if (eventType === "SKIP") check(req.body.playedSeconds != null);
  if (sessionId != null) token(sessionId);
  check(["PLAY_NEXT","ADD_TO_PLAYLIST","START","SKIP","COMPLETE","REPLAY","PAUSE","RESUME","ERROR","SEEK","CONTEXT_CHANGE"].includes(eventType));
  check(Number.isFinite(playedSeconds) && playedSeconds >= 0 && playedSeconds <= 86400);
  if (context) await resolveContext(user, context);
  const song = id(req.body.songId);
  check(await Song.exists({ ...playable, _id: song }), "Không tìm thấy bài hát", 404);
  if (["SKIP","COMPLETE","REPLAY","PLAY_NEXT","ADD_TO_PLAYLIST"].includes(eventType))
    await Event.updateOne({ user, eventId }, { $setOnInsert: {
      song, sessionId, playbackId, eventType, playedSeconds, expires: new Date(Date.now() + 90 * 86400000),
      createdAt: new Date(),
    } }, { upsert: true, timestamps: false });
  res.sendStatus(204);
});

music.get("/me/not-interested", guard, (req,res) =>
  list(req, res, Hidden.find({ user: req.user.id }).select("song -_id"), { song: -1 }));
music.put("/:songId/not-interested", guard, async (req,res) => {
  const song = id(req.params.songId);
  check(await Song.exists({ _id: song, isDeleted: { $ne: true } }), "Không tìm thấy bài hát", 404);
  const key = { user: req.user.id, song };
  await Hidden.updateOne(key, { $setOnInsert: key }, { upsert: true });
  res.sendStatus(204);
});
music.delete("/:songId/not-interested", guard, async (req,res) => {
  await Hidden.deleteOne({ user: req.user.id, song: id(req.params.songId) });
  res.sendStatus(204);
});

music.put("/album/:albumId/order", guard, isAdmin, async (req,res) => {
  const albumId = id(req.params.albumId);
  const { tracks } = req.body;
  check(Array.isArray(tracks) && tracks.length && tracks.length <= 500);
  const positions = new Set(), songs = new Set();
  const filter = { albumId, isDeleted: { $ne: true } };
  const ops = tracks.map(track => {
    const { discNumber = 1, trackNumber } = track ?? {};
    const _id = id(track?.songId);
    check([discNumber, trackNumber].every(n => Number.isSafeInteger(n) && n > 0));
    positions.add(discNumber + "/" + trackNumber);
    songs.add(String(_id));
    return { updateOne: { filter: { ...filter, _id }, update: { $set: { discNumber, trackNumber } } } };
  });
  check(positions.size === tracks.length && songs.size === tracks.length);
  async function reorder(session) {
    check(await Album.exists({ _id: albumId, isDeleted: { $ne: true } }).session(session), "Không tìm thấy album", 404);
    const live = await Song.distinct("_id", filter).session(session);
    check(live.length === tracks.length && live.every(k => songs.has(String(k))));
    const result = await Song.bulkWrite(ops, { session });
    check(result.matchedCount === tracks.length, "Album đã thay đổi", 409);
  }
  const topology = await Song.db.db.command({ hello: 1 });
  if (topology.setName || topology.msg === "isdbgrid") await Song.db.transaction(reorder);
  else await reorder(null);
  res.sendStatus(204);
});
music.use(errors);

const path = "/me/playback-session";
const lanes = ["contextQueue","forward","playNextQueue","playLastQueue","autoplayQueue"];
function queueItem(q) {
  const item = { queueItemId: token(q?.queueItemId), songId: String(id(q.songId)) };
  if (q.lane !== undefined) {
    check(lanes.includes(q.lane));
    item.lane = q.lane;
  }
  if (q.sourceType !== undefined) {
    check(types.includes(q.sourceType));
    item.sourceType = q.sourceType;
  }
  if (q.originalIndex !== undefined) {
    check(Number.isSafeInteger(q.originalIndex) && q.originalIndex >= 0);
    item.originalIndex = q.originalIndex;
  }
  return item;
}

async function available(snapshot, user) {
  const ids = [...snapshot.queue.map(q => q.songId), ...(snapshot.historyIds ?? []), ...(snapshot.originalOrderIds ?? [])];
  const [tracks, hidden] = await Promise.all([
    Song.find({ ...playable, _id: { $in: ids } }).select("audioFile").lean(),
    Hidden.distinct("song", { user, song: { $in: ids } }),
  ]);
  const live = new Set((await availableTracks(tracks)).map(s => String(s._id)));
  const blocked = new Set(hidden.map(String));
  snapshot.queue = snapshot.queue.filter(q => {
    const auto = q.lane ? q.lane === "autoplayQueue" : q.queueItemId.startsWith("autoplayQueue_");
    return live.has(q.songId) && !(auto && blocked.has(q.songId));
  });
  for (const field of ["historyIds","originalOrderIds"])
    if (snapshot[field]) snapshot[field] = snapshot[field].filter(k => live.has(k));
  if (snapshot.recommendationSessionId) {
    const mix = await Mix.findOne({ user, sessionId: snapshot.recommendationSessionId,
      contextKey: JSON.stringify(snapshot.context), expires: { $gt: new Date() } }).select("cursor").lean();
    if (!mix || mix.cursor !== snapshot.nextCursor) {
      delete snapshot.recommendationSessionId;
      delete snapshot.nextCursor;
    }
  }
  if (!snapshot.queue.some(q => q.queueItemId === snapshot.currentQueueItemId)) {
    snapshot.currentQueueItemId = null;
    snapshot.position = 0;
  }
  return snapshot;
}
sessions.put(path, guard, async (req,res) => {
  const user = req.user.id;
  const { version = null, deviceId, context, queue, currentQueueItemId = null,
    position = 0, shuffle = false, repeat = "OFF", autoPlay = true, volume = 1 } = req.body;
  token(deviceId);
  if (version !== null) token(version);
  check(Array.isArray(queue) && queue.length <= 500);
  check(Number.isFinite(position) && position >= 0 && position <= 86400 &&
    Number.isFinite(volume) && volume >= 0 && volume <= 1 &&
    typeof shuffle === "boolean" && typeof autoPlay === "boolean" && ["OFF","ONE","ALL"].includes(repeat));
  const items = queue.map(queueItem);
  check(new Set(items.map(q => q.queueItemId)).size === items.length &&
    (currentQueueItemId === null || items.some(q => q.queueItemId === currentQueueItemId)));
  const extra = {};
  for (const [key, max] of [["historyIds",100],["originalOrderIds",500]]) {
    const values = req.body[key];
    if (values === undefined) continue;
    check(Array.isArray(values) && values.length <= max);
    extra[key] = values.map(value => String(id(value)));
  }
  if (req.body.recommendationSessionId != null || req.body.nextCursor != null) {
    extra.recommendationSessionId = token(req.body.recommendationSessionId);
    extra.nextCursor = token(req.body.nextCursor);
  }
  const snapshot = await available({ ...extra, queue: items, currentQueueItemId, position, shuffle, repeat,
    autoPlay, volume, deviceId, context: (await resolveContext(user, context)).context }, user);
  const data = await State.findOneAndUpdate({ user, version }, { $set: { snapshot, version: randomUUID() } },
    { upsert: version === null, returnDocument: "after" }).select("snapshot version updatedAt -_id").lean();
  check(data, "Phiên đã thay đổi", 409);
  res.json({ data });
});
sessions.get(path, guard, async (req,res) => {
  const data = await State.findOne({ user: req.user.id }).select("snapshot version updatedAt -_id").lean();
  if (data) {
    try { await resolveContext(req.user.id, data.snapshot.context); }
    catch (err) {
      if (err.httpStatus !== 404) throw err;
      data.snapshot = null;
    }
    if (data.snapshot) await available(data.snapshot, req.user.id);
  }
  res.json({ data });
});
sessions.delete(path, guard, async (req,res) => {
  const result = await State.deleteOne({ user: req.user.id, version: token(req.body?.version) });
  check(result.deletedCount, "Phiên đã thay đổi", 409);
  res.sendStatus(204);
});
sessions.use(errors);
