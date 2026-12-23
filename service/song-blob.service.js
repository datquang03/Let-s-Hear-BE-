import {r2Origin,vercelOrigin} from "../config/media-origins.js";
import {selectStorage,signR2,storageMode,vercelReady} from "./storage-manager.js";
import { randomUUID } from "node:crypto";
import { access, mkdtemp, rmdir, unlink } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { generateClientTokenFromReadWriteToken } from "@vercel/blob/client";
import { analyzeSongAudio } from "./song-waveform.service.js";

const cover = {
  directory: "covers",
  limit: 5 * 1024 ** 2,
  types: { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" },
};
const media = {
  audio: {
    directory: "songs",
    limit: 100 * 1024 ** 2,
    types: { mp3: "audio/mpeg", aac: "audio/aac", m4a: "audio/mp4", mp4: "video/mp4" },
  },
  cover,
  playlistCover: { ...cover, directory: "playlist-covers" },
};

export const songBlobEnabled = () =>
  storageMode()!=="vercel" || vercelReady();

export const createSongUploadToken = (req, res) =>
  issueUploadToken(req, res, req.body?.kind === "playlistCover" ? null : req.body?.kind);

export const createPlaylistCoverToken = (req, res) =>
  issueUploadToken(req, res, "playlistCover");

async function issueUploadToken(req, res, kind) {
  if (!songBlobEnabled()) {
    return res.status(503).json({ message: "Chưa cấu hình Vercel Blob cho bài hát" });
  }
  const extension = typeof req.body?.extension === "string" ? req.body.extension.toLowerCase() : "";
  const config = typeof kind === "string" && Object.hasOwn(media, kind) ? media[kind] : null;
  const contentType = config && Object.hasOwn(config.types, extension) && config.types[extension];
  if (!contentType) {
    return res.status(400).json({ message: "Định dạng tệp tải lên không hợp lệ" });
  }
  const size=req.body?.size;
  if ((size!==undefined || storageMode()!=="vercel") &&
      (!Number.isSafeInteger(size) || size<1 || size>config.limit)) {
    return res.status(400).json({message:"Dung lượng tệp không hợp lệ. Hãy tải lại trang và thử lại."});
  }
  res.set("Cache-Control","private, no-store");
  const pathname = `${config.directory}/${req.user.id}/${randomUUID()}.${extension}`;
  try {
    const provider=await selectStorage(size);
    if (provider==="r2") return res.json({data:await signR2(pathname,contentType,size)});
    const token = await generateClientTokenFromReadWriteToken({
      pathname,
      allowedContentTypes: [contentType],
      maximumSizeInBytes: size ?? config.limit,
      addRandomSuffix: false,
      allowOverwrite: false,
      validUntil: Date.now() + 15 * 60_000,
    });
    return res.json({ data: { provider, pathname, token, contentType } });
  } catch (error) {
    console.error("Không thể cấp quyền upload Blob", { name: error.name });
    return res.status(503).json({ message: "Không thể cấp quyền tải tệp lên" });
  }
}

export const readSongBlob = async (value, kind, userId) => {
  const isCover = kind === "cover" || kind === "playlistCover";
  const label = isCover ? "Ảnh bìa" : "Tệp nhạc";
  const config = Object.hasOwn(media,kind) ? media[kind] : null;
  const origins=[vercelOrigin(),r2Origin()].filter(Boolean);
  if (!origins.length) throw new SongBlobError(503,"Chưa cấu hình kho lưu trữ");
  const url = typeof value === "string" ? URL.parse(value) : null;
  if (!url || !origins.includes(url.origin) || url.username || url.password || url.search || url.hash) {
    throw new SongBlobError(400, `${label} không thuộc kho lưu trữ được cấu hình trên backend`);
  }
  const [, directory, owner, filename, ...extra] = url.pathname.split("/");
  const format = filename?.split(".").at(-1);
  if (
    directory !== config.directory || owner !== userId || extra.length ||
    !/^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}\.[a-z\d]+$/.test(filename ?? "") ||
    !Object.hasOwn(config.types, format)
  ) {
    throw new SongBlobError(400, `Đường dẫn Blob của ${label.toLowerCase()} không hợp lệ cho tài khoản này`);
  }

  let response;
  try {
    response = await fetch(url, {
      method: isCover ? "HEAD" : "GET",
      redirect: "error",
      signal: AbortSignal.timeout(25_000),
    });
  } catch {
    throw new SongBlobError(502, `Backend chưa đọc được ${label.toLowerCase()} từ kho lưu trữ`);
  }
  try {
    if (response.status === 404) {
      throw new SongBlobError(400, `${label} chưa có trên kho lưu trữ hoặc đã bị xóa`);
    }
    if (!response.ok) {
      throw new SongBlobError(502, `Kho lưu trữ không trả được ${label.toLowerCase()} (HTTP ${response.status})`);
    }
    const size = Number(response.headers.get("content-length"));
    const mimeType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    const validType = mimeType === config.types[format] ||
      (format === "m4a" && ["audio/x-m4a", "audio/m4a"].includes(mimeType)) ||
      (format === "mp4" && mimeType === "audio/mp4");
    if (!Number.isSafeInteger(size) || size < 1 || size > config.limit || !validType) {
      throw new SongBlobError(400, `${label} trên kho lưu trữ có dung lượng hoặc định dạng không hợp lệ`);
    }
    if (isCover) return { coverImage: url.href };
    if (!response.body) throw new SongBlobError(502, "Kho lưu trữ không trả nội dung tệp nhạc");

    const directory = await mkdtemp(join(tmpdir(), "song-audio-"));
    const path = join(directory, filename);
    try {
      let bytes = 0;
      const sizeLimit = new Transform({
        transform(chunk, _encoding, callback) {
          bytes += chunk.length;
          if (bytes > size) callback(new Error("Dung lượng Blob vượt giới hạn"));
          else callback(null, chunk);
        },
      });
      await pipeline(response.body, sizeLimit, createWriteStream(path));
      if (bytes !== size) throw new Error("Tệp nhạc trên kho lưu trữ tải chưa đầy đủ");
      const waveform = await analyzeSongAudio(path);
      return { audioFile: url.href, format, fileSize: size, ...waveform };
    } finally {
      await unlink(path).catch((error) => {
        if (error.code !== "ENOENT") throw error;
      });
      await rmdir(directory);
    }
  } catch (error) {
    if (error instanceof SongBlobError) throw error;
    throw new SongBlobError(400, "Không đọc được nội dung MP3, AAC, M4A hoặc MP4 trên kho lưu trữ");
  } finally {
    if (response.body && !response.body.locked) await response.body.cancel().catch(() => {});
  }
};

export const analyzeStoredSongAudio = async (audioFile, owner) => {
  if (typeof audioFile !== "string") throw new Error("Thiếu đường dẫn âm thanh");
  if (audioFile.startsWith("https://")) {
    const { duration, durationSeconds, peaks, analysis } = await readSongBlob(audioFile, "audio", String(owner));
    return { duration, durationSeconds, peaks, analysis };
  }

  const match = /^\/uploads\/songs\/([\w-]+\.(?:mp3|aac|m4a|mp4))$/i.exec(audioFile);
  if (!match) throw new Error("Đường dẫn audio không được hỗ trợ");
  const path = new URL(`../uploads/songs/${match[1]}`, import.meta.url);
  try {
    await access(path);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return analyzeSongAudio(new URL(`../public${audioFile}`, import.meta.url));
  }
  return analyzeSongAudio(path);
};

export class SongBlobError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
