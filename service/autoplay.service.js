import { randomUUID, createHash } from "node:crypto";
import { signalsFor, tasteFor, rank, fields } from "./recommendation.service.js";
import { deliver } from "./playable-song.service.js";
import Song, { playable } from "../model/song.model.js";
import Album from "../model/album.model.js";
import Artist from "../model/artist.model.js";
import Playlist from "../model/playlist.model.js";
import Favorite from "../model/favorite.model.js";
import { Saved } from "../model/social.model.js";
import { Mix } from "../model/playback.model.js";
import { check, id } from "../routes/social-utils.js";

export const types = "SINGLE ALBUM PLAYLIST SAVED_PLAYLIST ARTIST FAVORITES SEARCH CHART RECENTLY_PLAYED RECOMMENDATION MOOD".split(" ");
export function token(value) {
  check(typeof value === "string" && /^[\w-]{1,128}$/.test(value));
  return value;
}
function ids(values = [], max) {
  check(Array.isArray(values) && values.length <= max);
  return values.map(v => String(id(v)));
}
export async function resolveContext(user, input) {
  const type = input?.type;
  check(types.includes(type));
  const context = { type };
  const required = ["PLAYLIST", "SAVED_PLAYLIST", "ALBUM", "ARTIST"].includes(type);
  if (required || input.id != null) context.id = String(id(input.id));
  const key = context.id;
  const missing = "Không tìm thấy nguồn phát";
  let members = [];
  if (type.endsWith("PLAYLIST")) {
    const playlist = await Playlist.findOne({ _id: key, $or: [{ owner: user }, { isPublic: true }] })
      .select("songs.song isPublic").lean();
    check(playlist, missing, 404);
    if (type === "SAVED_PLAYLIST")
      check(playlist.isPublic && await Saved.exists({ user, playlist: key }), missing, 404);
    members = playlist.songs.map(item => String(item.song));
  } else if (required) {
    const Model = type === "ALBUM" ? Album : Artist;
    check(await Model.exists({ _id: key, isDeleted: { $ne: true } }), missing, 404);
  }
  return { context, members };
}

const digest = data => createHash("sha256").update(JSON.stringify(data)).digest("hex");

export async function autoplay(user, body, mode = "AUTOPLAY") {
  const { limit = 10, cursor = null } = body;
  check(Number.isInteger(limit) && limit > 0 && limit <= 30);
  const sessionId = token(body.sessionId);
  if (cursor !== null) token(cursor);
  const seeds = ids(body.seedSongIds, 50);
  const omitted = [...ids(body.excludeSongIds, 500), ...ids(body.recentlyPlayedIds, 100)];
  const current = body.currentSongId == null ? null : String(id(body.currentSongId));
  if (current) seeds.unshift(current);
  const { context, members } = await resolveContext(user, body.context);
  const { type, id: key } = context;
  if (type === "SINGLE" && key) seeds.push(key);
  const contextKey = JSON.stringify(mode === "AUTOPLAY" ? context : { ...context, mode });
  const requestId = body.requestId == null ? null : token(body.requestId);
  const player = body.playbackSessionId == null ? null : token(body.playbackSessionId);
  const signature = digest([contextKey, cursor, limit, current, seeds, omitted, player]);
  const now = Date.now();
  const session = await Mix.findOne({ user, sessionId }).lean();
  const respond = async state => ({
    data: await deliver(user, state.batch, state.reasons),
    pagination: { nextCursor: state.cursor, hasMore: !!state.cursor },
    meta: { contextType: type, strategy: "context-aware", algorithmVersion: "v2", mode },
  });
  function canReplay(state) {
    if (!requestId || state?.lastRequest !== requestId || state.expires <= Date.now()) return false;
    check(state.signature === signature, "requestId đã được dùng cho nội dung khác", 409);
    return true;
  }
  if (canReplay(session)) return respond(session);
  if (cursor !== null) check(session && session.expires > now && session.cursor === cursor &&
    session.contextKey === contextKey, "Cursor không hợp lệ hoặc đã hết hạn", 409);
  else check(!session || session.expires <= now, "Session đã tồn tại", 409);

  const signals = await signalsFor(user);
  const { history, favorites, events, hidden } = signals;
  const fingerprint = digest([player, events.map(e => e._id), history.map(h => h._id),
    favorites.map(f => f.song), hidden, members]);
  const seen = cursor ? session.seen : [];
  const original = cursor ? session.seeds : seeds;
  const excluded = new Set([...seen, ...members, ...original, ...seeds, ...omitted, ...hidden.map(String)]);
  if (type === "FAVORITES") for (const f of favorites) excluded.add(String(f.song));
  for (const h of history) if (now - h.listenedAt < 3600000) excluded.add(String(h.song));
  const albumId = type === "ALBUM" ? key : undefined;
  const refresh = !cursor || session.signals !== fingerprint;
  let pending = refresh ? [] : session.pending.filter(k => !excluded.has(k));
  const reasons = refresh ? {} : { ...session.reasons };
  if (pending.length) {
    const valid = await Song.find({ ...playable, _id: { $in: pending },
      ...(albumId && { albumId: { $ne: albumId } }) }).select("_id").lean();
    const live = new Set(valid.map(s => String(s._id)));
    if (type === "FAVORITES") {
      const liked = await Favorite.distinct("song", { user, song: { $in: pending } });
      for (const song of liked) live.delete(String(song));
    }
    pending = pending.filter(k => live.has(k));
  }
  if (pending.length <= limit && seen.length < 5000) {
    const sourceIds = type === "FAVORITES" ? favorites.map(f => f.song) : members.length ? members : mode === "RADIO" ? [key] : original;
    const filter = albumId ? { albumId } : type === "ARTIST" ? { artistId: key } : { _id: { $in: sourceIds } };
    const previous = seen.concat(pending).slice(-2);
    const [taste, source, tail] = await Promise.all([
      tasteFor(signals, player),
      Song.find({ ...playable, ...filter }).sort({ _id: 1 }).limit(500).select(fields).lean(),
      Song.find({ _id: { $in: previous } }).select(fields).lean(),
    ]);
    if (!source.length && seeds.length)
      source.push(...await Song.find({ ...playable, _id: { $in: seeds } }).select(fields).lean());
    tail.sort((a,b) => previous.indexOf(String(a._id)) - previous.indexOf(String(b._id)));
    const rows = await rank({ source, taste, excluded: new Set([...excluded, ...pending]), albumId, current, tail,
      excludeFavorites: type === "FAVORITES", offset: seen.length + pending.length });
    for (const row of rows) {
      pending.push(row.key);
      reasons[row.key] = row.reason;
    }
  }
  const batch = pending.splice(0, limit);
  const update = { user, sessionId, contextKey, cursor: pending.length ? randomUUID() : null,
    pending, seeds: original, seen: seen.concat(batch), expires: new Date(now + 1800000),
    batch, lastRequest: requestId, signature, signals: fingerprint,
    reasons: Object.fromEntries(batch.concat(pending).map(k => [k, reasons[k]])) };
  // Only the winner advances the cursor. A concurrent retry reads that winner's batch.
  let won;
  if (session) {
    const result = await Mix.updateOne({ _id: session._id, cursor: session.cursor, expires: session.expires }, update);
    won = result.matchedCount;
  } else {
    try { await Mix.create(update); won = true; }
    catch (error) { if (error.code !== 11000) throw error; }
  }
  if (won) return respond(update);
  const winner = requestId && await Mix.findOne({ user, sessionId }).lean();
  check(canReplay(winner), "Session đã thay đổi", 409);
  return respond(winner);
}
