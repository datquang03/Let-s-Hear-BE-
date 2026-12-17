import { publicUser } from "../model/user.model.js";
import Comment from "../model/comment.model.js";
import { labels, recommend } from "../service/discovery.service.js";
import mongoose from "mongoose";
import { unlink } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ListeningHistory from "../model/listeningHistory.model.js";
import Favorite from "../model/favorite.model.js";
import Artist from "../model/artist.model.js";
import Album, { ACTIVE_ALBUM_FILTER } from "../model/album.model.js";
import Song, { MAX_DESCRIPTION_LENGTH, MAX_LYRICS_LENGTH } from "../model/song.model.js";
import { analyzeStoredSongAudio, readSongBlob, SongBlobError } from "../service/song-blob.service.js";
import { analyzeSongAudio } from "../service/song-waveform.service.js";

const MAX_PAGE_SIZE = 100;
const MAX_SEARCH_LENGTH = 100;
const MIN_LISTEN_SECONDS = 30;
const MAX_LISTEN_SECONDS = 24 * 60 * 60;
const ACTIVE_SONG_FILTER = { isDeleted: { $ne: true } };
const SONG_UPLOAD_DIRECTORY = fileURLToPath(
  new URL("../uploads/songs/", import.meta.url),
);
const COVER_UPLOAD_DIRECTORY = fileURLToPath(
  new URL("../uploads/covers/", import.meta.url),
);

const removeUploadedFile = async (file) => {
  if (!file?.path) return;
  try {
    await unlink(file.path);
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.error("Không thể xóa tệp nhạc tải lên không sử dụng", error);
    }
  }
};

const getUploadedFiles = (req) =>
  Object.values(req.files || {}).flatMap((files) => files);

const removeUploadedFiles = async (req) => {
  await Promise.all(getUploadedFiles(req).map(removeUploadedFile));
};

const removeStoredFile = async (
  storedPath,
  prefix,
  directory,
  filenamePattern,
  description,
) => {
  if (typeof storedPath !== "string" || !storedPath.startsWith(prefix)) return;

  const filename = storedPath.slice(prefix.length);
  if (filename !== basename(filename) || !filenamePattern.test(filename)) {
    return;
  }

  try {
    await unlink(resolve(directory, filename));
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.error(`Không thể xóa ${description} cũ`, error);
    }
  }
};

const removeStoredSongFile = (audioFile) =>
  removeStoredFile(
    audioFile,
    "/uploads/songs/",
    SONG_UPLOAD_DIRECTORY,
    /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}\.(mp3|aac|m4a|mp4)$/i,
    "tệp nhạc",
  );

const removeStoredCoverFile = (coverImage) =>
  removeStoredFile(
    coverImage,
    "/uploads/covers/",
    COVER_UPLOAD_DIRECTORY,
    /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}\.(gif|jpe?g|png|webp)$/i,
    "ảnh bìa",
  );

const getUploadedAudioFields = async (file) => {
  let waveform;
  try {
    waveform = await analyzeSongAudio(file.path);
  } catch {
    return {
      error: "Không đọc được tệp nhạc. Hãy tải lên tệp MP3, AAC, M4A hoặc MP4 có âm thanh hợp lệ.",
    };
  }

  const extension = file.originalname
    .slice(file.originalname.lastIndexOf(".") + 1)
    .toLowerCase();
  return {
    fields: {
      audioFile: `/uploads/songs/${file.filename}`,
      ...waveform,
      format: extension,
      fileSize: file.size,
    },
  };
};

const getBlobSongFields = async (req) => {
  const { blobAudioUrl, blobCoverUrl } = req.body || {};
  const fields = {};
  if (blobAudioUrl !== undefined) {
    Object.assign(fields, await readSongBlob(blobAudioUrl, "audio", req.user.id));
  }
  if (blobCoverUrl !== undefined) {
    Object.assign(fields, await readSongBlob(blobCoverUrl, "cover", req.user.id));
  }
  return fields;
};

const resolveBlobSongFields = async (req, res) => {
  try {
    return await getBlobSongFields(req);
  } catch (error) {
    await removeUploadedFiles(req);
    if (error instanceof SongBlobError) {
      res.status(error.status).json({ message: error.message });
    } else {
      sendError(res, error, "Không thể kiểm tra tệp trên Blob");
    }
    return null;
  }
};

const sendError = (res, error, message) => {
  if (error?.name === "ValidationError" || error?.name === "CastError") {
    return res.status(400).json({ message: error.message });
  }
  if (error?.code === 11000) {
    return res.status(409).json({ message: "Dữ liệu đã tồn tại" });
  }

  console.error(message, error);
  return res.status(500).json({ message });
};

const getSongId = (req, res) => {
  const { id } = req.params;
  if (!mongoose.isObjectIdOrHexString(id)) {
    res.status(400).json({ message: "ID bài hát không hợp lệ" });
    return null;
  }
  return id;
};

const getPagination = (req, res) => {
  const parseValue = (value, fallback) => {
    if (value === undefined) return fallback;
    if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) ? parsed : null;
  };

  const page = parseValue(req.query.page, 1);
  const limit = parseValue(req.query.limit, 20);
  const skip = page && limit ? (page - 1) * limit : null;
  if (
    page === null ||
    page < 1 ||
    limit === null ||
    limit < 1 ||
    limit > MAX_PAGE_SIZE ||
    !Number.isSafeInteger(skip)
  ) {
    res.status(400).json({
      message: `page phải là số nguyên dương; limit phải từ 1 đến ${MAX_PAGE_SIZE}`,
    });
    return null;
  }

  return { page, limit, skip };
};

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const withArtist = (song, artist) => ({
  ...song,
  peaks: song.peaks ?? [],
  durationSeconds: song.durationSeconds ?? null,
  lyrics: song.lyrics ?? null,
  description: song.description ?? null,
  artist: artist?.name ?? song.artist,
  artistDetails: artist
    ? { _id: artist._id, name: artist.name, avatar: artist.avatar }
    : null,
});

const withAlbum = (song, album) => ({
  ...song,
  album: album?.name ?? song.album,
  albumDetails: album
    ? { _id: album._id, name: album.name, coverImage: album.coverImage }
    : null,
});

const relatedNameFilters = async (field, name) => {
  const Model = field === "artist" ? Artist : Album;
  const ids = await Model.distinct("_id", { name });
  const ref = `${field}Id`;
  return [{ [ref]: null, [field]: name }, { [ref]: { $in: ids } }];
};

const getListenCounts = async (songs) => {
  if (songs.length === 0) return songs;

  const artistIds = songs.flatMap(({ artistId }) => artistId ? [artistId] : []);
  const albumIds = songs.flatMap(({ albumId }) => albumId ? [albumId] : []);
  const [counts, artists, albums] = await Promise.all([
    ListeningHistory.aggregate([
      { $match: { song: { $in: songs.map((song) => song._id) } } },
      { $group: { _id: "$song", totalListens: { $sum: 1 } } },
    ]),
    artistIds.length
      ? Artist.find({ _id: { $in: artistIds } }).select("name avatar").lean()
      : [],
    albumIds.length
      ? Album.find({ _id: { $in: albumIds } }).select("name coverImage").lean()
      : [],
  ]);
  const countsBySong = new Map(
    counts.map((entry) => [String(entry._id), entry.totalListens]),
  );

  const artistsById = new Map(artists.map((artist) => [String(artist._id), artist]));
  const albumsById = new Map(albums.map((album) => [String(album._id), album]));
  return songs.map((song) => ({
    ...withAlbum(
      withArtist(song, artistsById.get(String(song.artistId))),
      albumsById.get(String(song.albumId)),
    ),
    totalListens: countsBySong.get(String(song._id)) || 0,
  }));
};

const listSongs = async (req, res, filter, message) => {
  const pagination = getPagination(req, res);
  if (!pagination) return;

  try {
    const query = { ...ACTIVE_SONG_FILTER, ...filter };
    for (const [param, field] of [["mood", "moods"], ["tag", "tags"]]) {
      if (req.query[param] === undefined) continue;
      const values = labels(req.query[param], field);
      if (!values?.length) return res.status(400).json({ message: "Bộ lọc không hợp lệ" });
      query[field] = { $in: values };
    }
    for (const field of ["artist", "album"]) {
      if (query[field] instanceof RegExp) {
        query.$and ??= [];
        query.$and.push({ $or: await relatedNameFilters(field, query[field]) });
        delete query[field];
      }
      const genericSearch = query.$or?.find((condition) => condition[field]);
      if (genericSearch) {
        query.$or = query.$or.filter((condition) => condition !== genericSearch)
          .concat(await relatedNameFilters(field, genericSearch[field]));
      }
    }
    const [songs, total] = await Promise.all([
      Song.find(query)
        .sort({ createdAt: -1, _id: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit)
        .populate({ path: "owner", select: "username role avatar isActive +presence", transform: publicUser })
        .lean(),
      Song.countDocuments(query),
    ]);

    res.status(200).json({
      data: await getListenCounts(songs),
      pagination: {
        page: pagination.page,
        limit: pagination.limit,
        total,
        pages: Math.ceil(total / pagination.limit),
      },
    });
  } catch (error) {
    sendError(res, error, message);
  }
};

const validateDuration = (value) => {
  if (typeof value !== "string") return false;
  const parts = value.trim().split(":");
  if (parts.length === 2) {
    return /^\d{1,3}:[0-5]\d$/.test(value.trim());
  }
  return parts.length === 3 && /^\d{1,3}:[0-5]\d:[0-5]\d$/.test(value.trim());
};

const isValidDate = (value) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(new Date(`${value}T00:00:00.000Z`).getTime()) &&
  new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;

const normalizeSongPayload = (body = {}, isCreate) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { payload: {}, errors: ["Dữ liệu bài hát phải là một đối tượng"] };
  }
  const fields = [
    "title",
    "artist",
    "album",
    "genre",
    "coverImage",
    "audioFile",
    "duration",
    "format",
    "fileSize",
    "releaseDate",
    "lyrics",
    "description",
  ];
  const payload = {};
  const errors = [];
  for (const field of ["moods", "tags"]) {
    if (body[field] === undefined) continue;
    const values = labels(body[field], field);
    if (values) payload[field] = values;
    else errors.push(field + " không hợp lệ");
  }

  for (const field of fields) {
    if (body[field] !== undefined) payload[field] = body[field];
  }

  if (
    isCreate &&
    (typeof payload.title !== "string" || !payload.title.trim())
  ) {
    errors.push("Vui lòng nhập tên bài hát");
  }
  if (
    isCreate &&
    (typeof payload.audioFile !== "string" || !payload.audioFile.trim())
  ) {
    errors.push("Vui lòng cung cấp đường dẫn tệp âm thanh");
  }
  if (isCreate && !validateDuration(payload.duration)) {
    errors.push("Thời lượng phải theo định dạng mm:ss hoặc hh:mm:ss");
  }

  for (const field of ["title", "artist", "album", "genre"]) {
    if (payload[field] === undefined) continue;
    if (typeof payload[field] !== "string") {
      errors.push(`${field} phải là chuỗi`);
      continue;
    }

    payload[field] = payload[field].trim();
    const maxLength = field === "title" ? 200 : field === "genre" ? 50 : 100;
    if (field === "title" && !payload[field]) {
      errors.push("Tên bài hát không được để trống");
    } else if (payload[field].length > maxLength) {
      errors.push(`${field} không được vượt quá ${maxLength} ký tự`);
    }
  }

  for (const field of ["coverImage", "audioFile"]) {
    if (payload[field] === undefined) continue;
    if (field === "coverImage" && payload[field] === null) continue;
    if (
      typeof payload[field] !== "string" ||
      !payload[field].trim() ||
      payload[field].length > 2048
    ) {
      errors.push(`${field} phải là chuỗi không rỗng, tối đa 2048 ký tự`);
    } else {
      payload[field] = payload[field].trim();
    }
  }

  if (payload.duration !== undefined && !validateDuration(payload.duration)) {
    errors.push("Thời lượng phải theo định dạng mm:ss hoặc hh:mm:ss");
  } else if (payload.duration !== undefined) {
    payload.duration = payload.duration.trim();
  }

  if (payload.format !== undefined) {
    if (
      typeof payload.format !== "string" ||
      !/^[a-zA-Z0-9]{2,10}$/.test(payload.format.trim())
    ) {
      errors.push("Định dạng tệp không hợp lệ");
    } else {
      payload.format = payload.format.trim().toLowerCase();
    }
  }

  if (payload.fileSize !== undefined) {
    if (!Number.isSafeInteger(payload.fileSize) || payload.fileSize < 0) {
      errors.push("Dung lượng tệp phải là số nguyên không âm tính theo byte");
    }
  }

  for (const [field, label, maxLength] of [
    ["lyrics", "Lời bài hát", MAX_LYRICS_LENGTH],
    ["description", "Mô tả bài hát", MAX_DESCRIPTION_LENGTH],
  ]) {
    const value = payload[field];
    if (value === undefined || value === null) continue;
    if (typeof value !== "string" || value.length > maxLength) {
      errors.push(`${label} phải là văn bản, tối đa ${maxLength} ký tự`);
    } else {
      payload[field] = value.replace(/\r\n?/g, "\n").trim() || null;
    }
  }

  if (payload.releaseDate !== undefined) {
    if (payload.releaseDate === null || payload.releaseDate === "") {
      payload.releaseDate = null;
    } else if (
      typeof payload.releaseDate !== "string" ||
      !isValidDate(payload.releaseDate)
    ) {
      errors.push("Ngày phát hành phải theo định dạng YYYY-MM-DD");
    } else {
      payload.releaseDate = new Date(`${payload.releaseDate}T00:00:00.000Z`);
    }
  }

  return { payload, errors };
};

const resolveSongArtist = async (req, res) => {
  const artistId = req.body?.artistId;
  if (!mongoose.isObjectIdOrHexString(artistId)) {
    await removeUploadedFiles(req);
    res.status(400).json({ message: "Vui lòng chọn nghệ sĩ qua artistId hợp lệ" });
    return null;
  }
  const artist = await Artist.findOne({ _id: artistId, isDeleted: { $ne: true } })
    .select("name avatar").lean();
  if (!artist) {
    await removeUploadedFiles(req);
    res.status(404).json({ message: "Nghệ sĩ không tồn tại" });
    return null;
  }
  return artist;
};

const resolveSongAlbum = async (req, res) => {
  const albumId = req.body?.albumId;
  if (albumId === undefined) return undefined;
  if (albumId === null || albumId === "") return null;
  if (!mongoose.isObjectIdOrHexString(albumId)) {
    await removeUploadedFiles(req);
    res.status(400).json({ message: "albumId không hợp lệ" });
    return false;
  }
  const album = await Album.findOne({ _id: albumId, ...ACTIVE_ALBUM_FILTER })
    .select("name coverImage").lean();
  if (!album) {
    await removeUploadedFiles(req);
    res.status(404).json({ message: "Album không tồn tại" });
    return false;
  }
  return album;
};

const getSearchTerm = (value, field, res) => {
  if (typeof value !== "string" || !value.trim()) {
    res.status(400).json({ message: `Vui lòng nhập ${field}` });
    return null;
  }
  const term = value.trim();
  if (term.length > MAX_SEARCH_LENGTH) {
    res.status(400).json({
      message: `${field} không được vượt quá ${MAX_SEARCH_LENGTH} ký tự`,
    });
    return null;
  }
  return term;
};

const getSongOr404 = async (songId, res) => {
  const song = await Song.findOne({
    _id: songId,
    ...ACTIVE_SONG_FILTER,
  });
  if (!song) {
    res.status(404).json({ message: "Bài hát không tồn tại" });
    return null;
  }
  return song;
};

const canManageSong = (song, req, res) => {
  if (req.user.role === "admin" || String(song.owner) === req.user.id) {
    return true;
  }
  res.status(403).json({ message: "Bạn không có quyền sửa bài hát này" });
  return false;
};

export const getAllSongs = (req, res) =>
  listSongs(req, res, {}, "Không thể lấy danh sách bài hát");

export const addSongToFavorites = async (req, res) => {
  const songId = getSongId(req, res);
  if (!songId) return;

  try {
    const song = await Song.exists({ _id: songId, ...ACTIVE_SONG_FILTER });
    if (!song) {
      return res.status(404).json({ message: "Bài hát không tồn tại" });
    }

    const favorite = { user: req.user.id, song: song._id };
    let added = false;
    try {
      const result = await Favorite.updateOne(
        favorite,
        { $setOnInsert: favorite },
        { upsert: true },
      );
      added = result.upsertedCount === 1;
    } catch (error) {
      if (error?.code !== 11000) throw error;
    }

    return res.status(added ? 201 : 200).json({
      data: { songId: song._id, isFavorite: true },
    });
  } catch (error) {
    return sendError(res, error, "Không thể thêm bài hát vào danh sách yêu thích");
  }
};

export const removeSongFromFavorites = async (req, res) => {
  const songId = getSongId(req, res);
  if (!songId) return;

  try {
    await Favorite.deleteOne({ user: req.user.id, song: songId });
    return res.json({ data: { songId, isFavorite: false } });
  } catch (error) {
    return sendError(res, error, "Không thể bỏ bài hát khỏi danh sách yêu thích");
  }
};

export const getMyFavorites = (req, res) => listFavorites(req, res, req.user.id);

export async function listFavorites(req, res, userId) {
  res.set("Cache-Control", "private, no-store");
  const message = "Không thể lấy danh sách bài hát yêu thích";
  try {
    const songIds = await Favorite.distinct("song", { user: userId });
    return listSongs(req, res, { _id: { $in: songIds } }, message);
  } catch (error) {
    return sendError(res, error, message);
  }
}

export const getAllArtists = async (_req, res) => {
  try {
    const songs = await Song.find({
      ...ACTIVE_SONG_FILTER,
      $or: [
        { artistId: { $ne: null } },
        { artist: { $type: "string", $ne: "Chưa có tên tác giả" } },
      ],
    })
      .sort({ createdAt: -1, _id: -1 })
      .populate({ path: "owner", select: "username role avatar isActive +presence", transform: publicUser })
      .lean();

    const artistsByName = new Map();
    for (const song of await getListenCounts(songs)) {
      const name = song.artist.trim();
      if (!name) continue;

      const key = song.artistId ? String(song.artistId) : name.toLowerCase();
      if (!artistsByName.has(key)) {
        artistsByName.set(key, {
          artist: name,
          artistId: song.artistId ?? null,
          avatar: song.artistDetails?.avatar ?? null,
          songs: [],
        });
      }
      artistsByName.get(key).songs.push(song);
    }

    const data = [...artistsByName.values()]
      .sort((first, second) => first.artist.localeCompare(second.artist, "vi"))
      .map((entry) => ({ ...entry, songCount: entry.songs.length }));

    return res.status(200).json({ data });
  } catch (error) {
    return sendError(res, error, "Không thể lấy danh sách nghệ sĩ");
  }
};

export const getSongById = async (req, res) => {
  const songId = getSongId(req, res);
  if (!songId) return;

  try {
    const song = await Song.findOne({
      _id: songId,
      ...ACTIVE_SONG_FILTER,
    })
      .populate({ path: "owner", select: "username role avatar isActive +presence", transform: publicUser })
      .lean();
    if (!song) {
      return res.status(404).json({ message: "Bài hát không tồn tại" });
    }
    const [[songWithCount], commentCount] = await Promise.all([
      getListenCounts([song]), Comment.countDocuments({ song: songId }),
    ]);
    return res.status(200).json({ data: { ...songWithCount, commentCount } });
  } catch (error) {
    return sendError(res, error, "Không thể lấy thông tin bài hát");
  }
};

export const createSong = async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.user.id)) {
    await removeUploadedFiles(req);
    return res
      .status(401)
      .json({ message: "Tài khoản đăng nhập không hợp lệ" });
  }
  const audioFile = req.files?.audioFile?.[0];
  const coverImage = req.files?.coverImage?.[0];
  if (!audioFile && req.body?.blobAudioUrl === undefined) {
    await removeUploadedFiles(req);
    return res.status(400).json({
      message: "Vui lòng đính kèm tệp nhạc trong trường FormData 'audioFile'",
    });
  }

  try {
    const artist = await resolveSongArtist(req, res);
    if (!artist) return;
    const album = await resolveSongAlbum(req, res);
    if (album === false) return;
    const blobFields = await resolveBlobSongFields(req, res);
    if (!blobFields) return;
    const audio = audioFile ? await getUploadedAudioFields(audioFile) : { fields: {} };
    if (audio.error) {
      await removeUploadedFiles(req);
      return res.status(400).json({ message: audio.error });
    }

    const { payload, errors } = normalizeSongPayload(
      {
        ...(req.body || {}),
        ...blobFields,
        ...audio.fields,
        artist: artist.name,
        ...(album ? { album: album.name } : {}),
        ...(coverImage
          ? { coverImage: `/uploads/covers/${coverImage.filename}` }
          : {}),
      },
      true,
    );
    if (errors.length) {
      await removeUploadedFiles(req);
      return res
        .status(400)
        .json({ message: "Dữ liệu bài hát không hợp lệ", errors });
    }

    const song = await Song.create({
      ...payload,
      peaks: audio.fields.peaks ?? blobFields.peaks,
      durationSeconds: audio.fields.durationSeconds ?? blobFields.durationSeconds,
      artistId: artist._id,
      ...(album ? { albumId: album._id } : {}),
      owner: req.user.id,
    });
    return res.status(201).json({
      data: { ...withAlbum(withArtist(song.toObject(), artist), album), totalListens: 0 },
    });
  } catch (error) {
    await removeUploadedFiles(req);
    return sendError(res, error, "Không thể tạo bài hát mới");
  }
};

export const updateSong = async (req, res) => {
  const songId = getSongId(req, res);
  if (!songId) {
    await removeUploadedFiles(req);
    return;
  }

  let saved = false;
  try {
    const song = await getSongOr404(songId, res);
    if (!song || !canManageSong(song, req, res)) {
      await removeUploadedFiles(req);
      return;
    }

    const audioFile = req.files?.audioFile?.[0];
    const coverImage = req.files?.coverImage?.[0];
    const uploadedFields = await resolveBlobSongFields(req, res);
    if (!uploadedFields) return;
    if (audioFile) {
      const audio = await getUploadedAudioFields(audioFile);
      if (audio.error) {
        await removeUploadedFiles(req);
        return res.status(400).json({ message: audio.error });
      }
      Object.assign(uploadedFields, audio.fields);
    }
    if (coverImage) {
      uploadedFields.coverImage = `/uploads/covers/${coverImage.filename}`;
    }

    if (req.body?.artistId !== undefined) {
      const artist = await resolveSongArtist(req, res);
      if (!artist) return;
      uploadedFields.artist = artist.name;
      uploadedFields.artistId = artist._id;
    } else if (song.artistId && req.body?.artist !== undefined) {
      // Existing clients may include the display name when editing other fields.
      uploadedFields.artist = song.artist;
    }

    const album = await resolveSongAlbum(req, res);
    if (album === false) return;
    if (album) uploadedFields.album = album.name;
    else if (album === null) uploadedFields.album = req.body.album ?? "Chưa có tên album";
    else if (song.albumId && req.body?.album !== undefined) uploadedFields.album = song.album;

    const { payload, errors } = normalizeSongPayload(
      { ...(req.body || {}), ...uploadedFields },
      false,
    );
    if (uploadedFields.artistId) payload.artistId = uploadedFields.artistId;
    if (album !== undefined) payload.albumId = album?._id ?? null;
    if (errors.length) {
      await removeUploadedFiles(req);
      return res
        .status(400)
        .json({ message: "Dữ liệu bài hát không hợp lệ", errors });
    }
    if (uploadedFields.peaks) {
      payload.peaks = uploadedFields.peaks;
      payload.durationSeconds = uploadedFields.durationSeconds;
    } else if (payload.audioFile && payload.audioFile !== song.audioFile) {
      try {
        Object.assign(payload, await analyzeStoredSongAudio(payload.audioFile, song.owner));
      } catch (error) {
        await removeUploadedFiles(req);
        return res.status(error instanceof SongBlobError ? error.status : 400)
          .json({ message: "Không thể phân tích tệp âm thanh được chọn" });
      }
    }
    if (Object.keys(payload).length === 0) {
      await removeUploadedFiles(req);
      return res
        .status(400)
        .json({ message: "Không có thông tin để cập nhật" });
    }

    const previousAudioFile = song.audioFile;
    const previousCoverImage = song.coverImage;
    Object.assign(song, payload);
    await song.save();
    saved = true;
    if (uploadedFields.audioFile && previousAudioFile !== song.audioFile) {
      await removeStoredSongFile(previousAudioFile);
    }
    if (uploadedFields.coverImage && previousCoverImage !== song.coverImage) {
      await removeStoredCoverFile(previousCoverImage);
    }

    const [songWithCount] = await getListenCounts([song.toObject()]);
    return res.status(200).json({ data: songWithCount });
  } catch (error) {
    if (!saved) await removeUploadedFiles(req);
    return sendError(res, error, "Không thể cập nhật bài hát");
  }
};

export const deleteSong = async (req, res) => {
  const songId = getSongId(req, res);
  if (!songId) return;

  try {
    const song = await getSongOr404(songId, res);
    if (!song || !canManageSong(song, req, res)) return;

    song.isDeleted = true;
    song.deleteAt = new Date();
    await song.save();
    return res.status(200).json({ message: "Xóa bài hát thành công" });
  } catch (error) {
    return sendError(res, error, "Không thể xóa bài hát");
  }
};

export const deleteAllSongs = async (_req, res) => {
  try {
    const result = await Song.updateMany(
      { ...ACTIVE_SONG_FILTER },
      { $set: { isDeleted: true, deleteAt: new Date() } },
    );
    return res.status(200).json({
      message: "Xóa tất cả bài hát thành công",
      deletedCount: result.modifiedCount,
    });
  } catch (error) {
    return sendError(res, error, "Không thể xóa tất cả bài hát");
  }
};

export const searchSongs = async (req, res) => {
  const filter = {};
  const { q } = req.query;
  if (q !== undefined) {
    if (typeof q !== "string" || !q.trim()) {
      return res.status(400).json({ message: "Từ khóa tìm kiếm không hợp lệ" });
    }
    if (q.trim().length > MAX_SEARCH_LENGTH) {
      return res.status(400).json({
        message: `Từ khóa tìm kiếm không được vượt quá ${MAX_SEARCH_LENGTH} ký tự`,
      });
    }

    const searchTerm = new RegExp(escapeRegExp(q.trim()), "i");
    filter.$or = ["title", "artist", "album", "genre"].map((field) => ({
      [field]: searchTerm,
    }));
  }

  for (const field of ["title", "artist", "album", "genre"]) {
    const value = req.query[field];
    if (value === undefined) continue;
    if (typeof value !== "string" || !value.trim()) {
      return res
        .status(400)
        .json({ message: `Giá trị tìm kiếm ${field} không hợp lệ` });
    }
    if (value.trim().length > MAX_SEARCH_LENGTH) {
      return res.status(400).json({
        message: `Giá trị tìm kiếm ${field} không được vượt quá ${MAX_SEARCH_LENGTH} ký tự`,
      });
    }
    filter[field] = new RegExp(escapeRegExp(value.trim()), "i");
  }
  if (Object.keys(filter).length === 0) {
    return res
      .status(400)
      .json({ message: "Nhập từ khóa q hoặc ít nhất một tiêu chí tìm kiếm" });
  }
  return listSongs(req, res, filter, "Không thể tìm kiếm bài hát");
};

const getSongsByField = (field, paramName, message) => async (req, res) => {
  const term = getSearchTerm(req.params[paramName], paramName, res);
  if (!term) return;
  return listSongs(
    req,
    res,
    { [field]: new RegExp(escapeRegExp(term), "i") },
    message,
  );
};

export const getSongsByGenre = getSongsByField(
  "genre",
  "genre",
  "Không thể lấy bài hát theo thể loại",
);

const getSongsByArtistName = getSongsByField(
  "artist", "artistId", "Không thể lấy bài hát theo nghệ sĩ",
);

export const getSongsByArtist = (req, res) =>
  mongoose.isObjectIdOrHexString(req.params.artistId)
    ? listSongs(req, res, { artistId: req.params.artistId }, "Không thể lấy bài hát theo nghệ sĩ")
    : getSongsByArtistName(req, res);

const getSongsByAlbumName = getSongsByField(
  "album",
  "albumId",
  "Không thể lấy bài hát theo album",
);

export const getSongsByAlbum = (req, res) =>
  mongoose.isObjectIdOrHexString(req.params.albumId)
    ? listSongs(req, res, { albumId: req.params.albumId }, "Không thể lấy bài hát theo album")
    : getSongsByAlbumName(req, res);

export const getSongsByTitle = getSongsByField(
  "title",
  "title",
  "Không thể lấy bài hát theo tiêu đề",
);

export const getSongsByReleaseDate = async (req, res) => {
  const date = getSearchTerm(req.params.releaseDate, "ngày phát hành", res);
  if (!date) return;
  if (!isValidDate(date)) {
    return res.status(400).json({
      message: "Ngày phát hành phải theo định dạng YYYY-MM-DD",
    });
  }

  const start = new Date(`${date}T00:00:00.000Z`);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);
  return listSongs(
    req,
    res,
    { releaseDate: { $gte: start, $lt: end } },
    "Không thể lấy bài hát theo ngày phát hành",
  );
};

export const recordSongListen = async (req, res) => {
  const songId = getSongId(req, res);
  if (!songId) return;

  const { playbackId, listenedDuration } = req.body || {};
  if (typeof playbackId !== "string" || !/^[\w-]{8,128}$/.test(playbackId)) {
    return res.status(400).json({
      message: "playbackId phải là mã duy nhất từ 8 đến 128 ký tự",
    });
  }
  if (
    typeof listenedDuration !== "number" ||
    !Number.isFinite(listenedDuration) ||
    listenedDuration < MIN_LISTEN_SECONDS ||
    listenedDuration > MAX_LISTEN_SECONDS
  ) {
    return res.status(400).json({
      message: `Chỉ ghi nhận lượt nghe khi thời lượng nghe từ ${MIN_LISTEN_SECONDS} giây trở lên`,
    });
  }
  if (!mongoose.isObjectIdOrHexString(req.user.id)) {
    return res
      .status(401)
      .json({ message: "Tài khoản đăng nhập không hợp lệ" });
  }

  try {
    const song = await Song.exists({
      _id: songId,
      ...ACTIVE_SONG_FILTER,
    });
    if (!song) {
      return res.status(404).json({ message: "Bài hát không tồn tại" });
    }

    let alreadyCounted = false;
    try {
      await ListeningHistory.create({
        user: req.user.id,
        song: songId,
        playbackId: playbackId.trim(),
        listenedDuration,
      });
    } catch (error) {
      if (error?.code !== 11000) throw error;
      alreadyCounted = true;
    }

    const [totalListens, userListens] = await Promise.all([
      ListeningHistory.countDocuments({ song: songId }),
      ListeningHistory.countDocuments({ song: songId, user: req.user.id }),
    ]);
    // set hasCounted to true if the playbackId has already been recorded for this user and song
    return res.status(200).json({
      message: alreadyCounted
        ? "Lượt nghe đã được ghi nhận trước đó"
        : "Ghi nhận lượt nghe thành công",
      data: { totalListens, userListens, hasCounted: alreadyCounted },
    });
  } catch (error) {
    return sendError(res, error, "Không thể ghi nhận lượt nghe");
  }
};

export const getMyListeningHistory = async (req, res) => {
  const pagination = getPagination(req, res);
  if (!pagination) return;

  const filter = { user: req.user.id };
  try {
    const [entries, total] = await Promise.all([
      ListeningHistory.find(filter)
        .select("song listenedAt listenedDuration")
        .sort({ listenedAt: -1, _id: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit)
        .lean(),
      ListeningHistory.countDocuments(filter),
    ]);

    const songIds = [...new Set(entries.map(({ song }) => String(song)))];
    const songs = songIds.length
      ? await Song.find({ ...ACTIVE_SONG_FILTER, _id: { $in: songIds } }).lean()
      : [];
    const songsById = new Map(
      (await getListenCounts(songs)).map((song) => [String(song._id), song]),
    );

    return res.json({
      data: entries.map((entry) => ({
        ...entry,
        songId: entry.song,
        song: songsById.get(String(entry.song)) ?? null,
      })),
      pagination: {
        page: pagination.page,
        limit: pagination.limit,
        total,
        pages: Math.ceil(total / pagination.limit),
      },
    });
  } catch (error) {
    return sendError(res, error, "Không thể lấy lịch sử nghe nhạc");
  }
};

export const getMyListeningInsights = async (req, res) => {
  const userId = new mongoose.Types.ObjectId(req.user.id);
  const cardLimit = 10;

  try {
    const [insights] = await ListeningHistory.aggregate([
      { $match: { user: userId } },
      {
        $group: {
          _id: "$song",
          userListens: { $sum: 1 },
          lastListenedAt: { $max: "$listenedAt" },
        },
      },
      {
        $lookup: {
          from: Song.collection.name,
          localField: "_id",
          foreignField: "_id",
          pipeline: [{ $match: ACTIVE_SONG_FILTER }],
          as: "song",
        },
      },
      { $unwind: "$song" },
      {
        $facet: {
          recentlyPlayed: [
            { $sort: { lastListenedAt: -1, _id: 1 } },
            { $limit: cardLimit },
            { $project: { _id: 0, song: 1, userListens: 1, lastListenedAt: 1 } },
          ],
          mostPlayed: [
            { $sort: { userListens: -1, lastListenedAt: -1, _id: 1 } },
            { $limit: cardLimit },
            { $project: { _id: 0, song: 1, userListens: 1, lastListenedAt: 1 } },
          ],
          topGenres: [
            { $match: { "song.genre": { $type: "string", $ne: "" } } },
            {
              $group: {
                _id: "$song.genre",
                userListens: { $sum: "$userListens" },
              },
            },
            { $sort: { userListens: -1, _id: 1 } },
            { $limit: cardLimit },
            { $project: { _id: 0, genre: "$_id", userListens: 1 } },
          ],
        },
      },
    ]).collation({ locale: "vi", strength: 2 });

    const recommendedSongs = await recommend(userId, cardLimit);

    const songs = new Map();
    for (const { song } of [...insights.recentlyPlayed, ...insights.mostPlayed]) {
      songs.set(String(song._id), song);
    }
    for (const song of recommendedSongs) songs.set(String(song._id), song);

    const songsWithCounts = await getListenCounts([...songs.values()]);
    const byId = new Map(songsWithCounts.map((song) => [String(song._id), song]));
    const attachSong = (entry) => ({ ...entry, song: byId.get(String(entry.song._id)) });

    return res.status(200).json({
      data: {
        recentlyPlayed: insights.recentlyPlayed.map(attachSong),
        mostPlayed: insights.mostPlayed.map(attachSong),
        topGenres: insights.topGenres,
        recommendedSongs: recommendedSongs.map((song) => byId.get(String(song._id))),
      },
    });
  } catch (error) {
    return sendError(res, error, "Không thể lấy thông tin nghe nhạc cá nhân");
  }
};

export const getSongListenStats = async (req, res) => {
  const songId = getSongId(req, res);
  if (!songId) return;

  try {
    const song = await Song.exists({
      _id: songId,
      ...ACTIVE_SONG_FILTER,
    });
    if (!song) {
      return res.status(404).json({ message: "Bài hát không tồn tại" });
    }

    const [totalListens, userListens] = await Promise.all([
      ListeningHistory.countDocuments({ song: songId }),
      ListeningHistory.countDocuments({ song: songId, user: req.user.id }),
    ]);
    return res.status(200).json({ data: { totalListens, userListens } });
  } catch (error) {
    return sendError(res, error, "Không thể lấy thống kê lượt nghe");
  }
};
