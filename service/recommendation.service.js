import Song, { playable } from "../model/song.model.js";
import History from "../model/listeningHistory.model.js";
import Favorite from "../model/favorite.model.js";
import { Event, Hidden } from "../model/playback.model.js";
import { availableTracks } from "./availability.service.js";
import { deliver } from "./playable-song.service.js";

const day = 86400000;
export const fields = "genre moods artistId artist tags albumId";
const features = ["genre", "moods", "artist", "tags"];
export const weights = [25, 20, 15, 10, 15, 10, 5];
function values(song, field) {
  const v = field === "artist" ? song.artistId || song.artist : song[field];
  return [v].flat().filter(x => x && x !== "Chưa có tên tác giả").map(x => String(x).toLowerCase());
}
function profile(songs, weight) {
  return features.map(field => {
    const counts = new Map();
    let total = 0;
    for (const s of songs) {
      const w = weight(s);
      const keys = values(s, field);
      if (!w || !keys.length) continue;
      total += w;
      for (const k of keys) counts.set(k, (counts.get(k) || 0) + w);
    }
    return total ? song => Math.max(0, ...values(song, field).map(k => (counts.get(k) || 0) / total)) : null;
  });
}
function mean(signals, w) {
  let sum = 0, total = 0;
  signals.forEach((v,i) => {
    if (v != null) { sum += v * w[i]; total += w[i]; }
  });
  return total ? sum / total : null;
}


export async function signalsFor(user) {
  const [history, favorites, events, hidden] = await Promise.all([
    History.find({ user }).sort({ listenedAt: -1, _id: -1 }).limit(200).select("song listenedAt listenedDuration").lean(),
    Favorite.find({ user }).sort({ song: -1 }).limit(300).select("song").lean(),
    Event.find({ user, expires: { $gt: new Date() } }).sort({ createdAt: -1, _id: -1 }).limit(300).lean(),
    Hidden.find({ user }).sort({ song: -1 }).select("song").limit(400).lean(),
  ]);
  return { user, history, favorites, events, hidden: hidden.map(row => row.song) };
}

export async function tasteFor({ user, history, favorites, events }, playbackSessionId) {
  const now = Date.now();
  const recent = new Map(), long = new Map(), session = new Map(), completed = new Map(), skips = new Map();
  const add = (map, k, w) => map.set(String(k), Math.min(4, (map.get(String(k)) || 0) + w));
  for (const h of history) {
    const age = Math.max(0, now - h.listenedAt) / day;
    add(age <= 30 ? recent : long, h.song, 2 ** (-age / 30));
  }
  for (const f of favorites) add(long, f.song, 3);
  const unique = new Set();
  const rapid = new Map();
  let count = 0;
  for (const e of events) {
    const key = [e.song, e.playbackId, e.eventType].join("/");
    if (unique.has(key)) continue;
    unique.add(key);
    if (e.eventType === "SKIP" && e.playedSeconds < 15) {
      add(skips, e.song, 1);
      if (e.playedSeconds < 5) add(rapid, e.song, 1);
    } else if (["COMPLETE","REPLAY","PLAY_NEXT","ADD_TO_PLAYLIST"].includes(e.eventType)) {
      const weight = { REPLAY: 2, COMPLETE: 1, PLAY_NEXT: 0.5, ADD_TO_PLAYLIST: 1 }[e.eventType];
      add(completed, e.song, weight * 2 ** (-Math.max(0, now - e.createdAt) / (30 * day)));
      const inSession = playbackSessionId ? e.sessionId === playbackSessionId : now - e.createdAt < 3600000;
      if (inSession && count++ < 15) add(session, e.song, weight);
    }
  }
  const keys = [...recent.keys(), ...long.keys(), ...completed.keys(), ...skips.keys()];
  const hidden = await Hidden.distinct("song", { user, song: { $in: keys } });
  const tracks = await Song.find({ ...playable, _id: { $in: keys, $nin: hidden } })
    .select(fields + " durationSeconds").lean();
  const duration = new Map(tracks.map(s => [String(s._id), s.durationSeconds]));
  for (const h of history) {
    const length = duration.get(String(h.song));
    if (length && h.listenedDuration >= length * 0.7 && now - h.listenedAt < 30 * day)
      add(completed, h.song, 0.35);
  }
  const layer = map => profile(tracks, s => {
    const k = String(s._id);
    return (map.get(k) || 0) / Math.max(1, skips.get(k) || 0);
  });
  const negative = profile(tracks, s => Math.max(0, (skips.get(String(s._id)) || 0) - 1));
  return { user, tracks, skips, rapid, negative, layers: [layer(session), layer(recent), layer(long)], behavior: layer(completed) };
}

export async function rank({ source = [], taste, excluded, albumId, current, filter = {}, tail = [],
  excludeFavorites = false, offset = 0 }) {
  const context = profile(source, s => String(s._id) === current ? 1.25 : 1);
  const { layers, behavior, negative, skips } = taste;
  const filters = [];
  const musical = [0, 1, 3];
  const hasMusic = musical.some(i => context[i]);
  const basis = context.some(Boolean) ? source : taste.tracks;
  for (const field of hasMusic ? ["genre","tags","moods"] : ["genre","artistId","tags","moods","artist"]) {
    const keys = [...new Set(basis.flatMap(s => s[field] || [])
      .filter(v => v && v !== "Chưa có tên tác giả").map(String))];
    if (keys.length) filters.push({ [field]: { $in: keys.slice(0, 100) } });
  }
  const base = { ...playable, _id: { $nin: [...excluded] }, ...(albumId && { albumId: { $ne: albumId } }) };
  const query = { $and: [base, filter] };
  if (context.some(Boolean) && filters.length) query.$or = filters;
  const fetchPool = (where, direction, size) => Song.find(where).select(fields + " audioFile")
    .sort({ _id: direction }).limit(size).lean();
  const targeted = filters.length ? { ...query, $or: filters } : query;
  const groups = await Promise.all([fetchPool(targeted,-1,250), fetchPool(query,1,150)]);
  const candidates = new Map(groups.flat().map(s => [String(s._id),s]));
  const scope = { user: taste.user, song: { $in: [...candidates.keys()] } };
  const [hidden, liked] = await Promise.all([
    Hidden.distinct("song", scope), excludeFavorites ? Favorite.distinct("song", scope) : [],
  ]);
  for (const k of [...hidden, ...liked]) candidates.delete(String(k));
  const pool = await availableTracks([...candidates.values()], { candidates: true });
  if (!pool.length) return [];
  const plays = await History.find({ song: { $in: pool.map(s => s._id) },
    listenedAt: { $gte: new Date(Date.now() - 7 * day) } })
    .sort({ listenedAt: -1 }).limit(2000).select("song").lean();
  const counts = new Map();
  for (const p of plays) counts.set(String(p.song), (counts.get(String(p.song)) || 0) + 1);
  const peak = Math.max(1, ...counts.values());
  const ranked = [];
  const knownArtists = new Set([...source, ...taste.tracks].flatMap(s => values(s, "artist")));
  for (const song of pool) {
    const key = String(song._id);
    const match = p => p.map(f => f?.(song));
    const similarities = match(context);
    if (hasMusic ? !musical.some(i => similarities[i]) : context[2] && !similarities[2]) continue;
    const affinity = mean(layers.map(p => mean(match(p), weights)), [45,35,20]);
    const completion = mean(match(behavior), weights);
    const signals = [...similarities, affinity, completion, plays.length ? (counts.get(key) || 0) / peak : null];
    const penalty = Math.max(0, (skips.get(key) || 0) - 1) * 0.2 +
      Math.max(0, (taste.rapid.get(key) || 0) - 1) * 0.05 + 0.08 * (mean(match(negative), weights) || 0);
    const reason = similarities[1] ? "SAME_MOOD" : similarities[0] ? "SAME_GENRE" :
      similarities[3] ? "SAME_TAG" : similarities[2] ? "SAME_ARTIST" : affinity || completion ?
      "BASED_ON_TASTE" : counts.has(key) ? "TRENDING_MATCH" : "DISCOVERY";
    const artist = values(song,"artist")[0];
    const explore = artist && !knownArtists.has(artist) && (similarities.some(Boolean) || affinity > 0);
    ranked.push({ key, reason, explore, artist, album: String(song.albumId || ""),
      score: (mean(signals, weights) || 0) - penalty });
  }
  ranked.sort((a,b) => b.score - a.score || a.key.localeCompare(b.key));
  const ordered = tail.map(s => ({ artist: values(s,"artist")[0], album: String(s.albumId || "") }));
  while (ranked.length) {
    const last = ordered.at(-1);
    const ok = r => !r.artist || r.artist !== last?.artist || r.artist !== ordered.at(-2)?.artist;
    let i = ranked.findIndex(ok);
    if (i >= 0 && last?.album && ranked[i].album === last.album) {
      const alternate = ranked.findIndex(r => ok(r) && r.album !== last.album && r.score >= ranked[i].score - 0.12);
      if (alternate >= 0) i = alternate;
    }
    if (i >= 0 && (offset + ordered.length - tail.length + 1) % 5 === 0) {
      const discovery = ranked.findIndex(r => r.explore && ok(r) && r.score >= ranked[i].score - 0.10);
      if (discovery >= 0) i = discovery;
    }
    ordered.push(ranked.splice(Math.max(0,i), 1)[0]);
  }
  return ordered.slice(tail.length);
}

export async function personalizedMix(user, kind, limit, signals) {
  signals ??= await signalsFor(user);
  const taste = await tasteFor(signals);
  const { history, favorites, hidden } = signals;
  const excluded = new Set(hidden.map(String));
  const familiar = new Set([...history, ...favorites].map(row => String(row.song)));
  const filter = {};
  if (["HOME","DISCOVER"].includes(kind)) {
    for (const k of familiar) excluded.add(k);
  } else {
    for (const h of history) if (Date.now() - h.listenedAt < 3600000) excluded.add(String(h.song));
  }
  if (kind === "CHILL") filter.moods = { $in: ["chill", "relaxing"] };
  if (kind === "NEW") filter.releaseDate = { $gte: new Date(Date.now() - 30 * day), $lte: new Date() };
  if (kind === "FAVORITE_ARTISTS") {
    const liked = new Set(favorites.map(f => String(f.song)));
    filter.artistId = { $in: taste.tracks.filter(s => liked.has(String(s._id)) && s.artistId).map(s => s.artistId) };
  }
  if (["ON_REPEAT","REDISCOVER"].includes(kind)) {
    const counts = new Map();
    for (const h of history) {
      const key = String(h.song);
      const age = (Date.now() - h.listenedAt) / day;
      if (kind === "REDISCOVER" && age < 30) excluded.add(key);
      if (kind === "REDISCOVER" || age <= 30) counts.set(key,(counts.get(key) || 0) + 1);
    }
    filter._id = { $in: [...counts].filter(([,n]) => kind === "REDISCOVER" || n >= 2).map(([k]) => k) };
  }
  let rows = await rank({ taste, excluded, filter, excludeFavorites: ["HOME","DISCOVER"].includes(kind) });
  if (!rows.length && kind === "HOME" && familiar.size)
    rows = await rank({ taste, excluded: new Set(hidden.map(String)), filter: { _id: { $in: [...familiar] } } });
  const batch = rows.slice(0, limit);
  return deliver(user, batch.map(r => r.key), Object.fromEntries(batch.map(r => [r.key,r.reason])), kind === "HOME");
}
