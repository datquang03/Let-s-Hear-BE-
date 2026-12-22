import Artist from "../model/artist.model.js";
import Album from "../model/album.model.js";
import Song, { playable } from "../model/song.model.js";
import { availableTracks } from "./availability.service.js";
import { Hidden } from "../model/playback.model.js";

export async function enrichTracks(songs) {
  if (!songs.length) return [];
  const lookup = async (Model, field, select) => {
    const ids = songs.map(s => s[field]).filter(Boolean);
    if (!ids.length) return new Map();
    const rows = await Model.find({ _id: { $in: ids } }).select(select).lean();
    return new Map(rows.map(item => [String(item._id), item]));
  };
  const [artists, albums] = await Promise.all([
    lookup(Artist, "artistId", "name avatar"), lookup(Album, "albumId", "name coverImage"),
  ]);
  return songs.map(s => {
    const artistDetails = artists.get(String(s.artistId)) ?? null;
    const albumDetails = albums.get(String(s.albumId)) ?? null;
    return { ...s, artistDetails, albumDetails, artist: artistDetails?.name ?? s.artist,
      album: albumDetails?.name ?? s.album, durationSeconds: s.durationSeconds ?? null };
  });
}

export async function deliver(user, ids, reasons = {}, full = false) {
  if (!ids.length) return [];
  const blocked = await Hidden.distinct("song", { user, song: { $in: ids } });
  const query = Song.find({ ...playable, _id: { $in: ids, $nin: blocked } });
  if (!full) query.select("title genre tags moods artist artistId album albumId audioFile coverImage duration durationSeconds discNumber trackNumber");
  const tracks = await enrichTracks(await availableTracks(await query.lean()));
  const byId = new Map(tracks.map(s => [String(s._id), s]));
  return ids.flatMap(k => {
    const song = byId.get(k);
    if (!song) return [];
    if (reasons[k]) song.recommendation = { reason: reasons[k] };
    return [song];
  });
}
