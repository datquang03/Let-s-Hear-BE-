import { randomUUID } from "node:crypto";
import { head } from "@vercel/blob";
import { generateClientTokenFromReadWriteToken } from "@vercel/blob/client";
import { parseWebStream } from "music-metadata";

const media = {
  audio: {
    directory: "songs",
    limit: 100 * 1024 ** 2,
    types: { mp3: "audio/mpeg", mp4: "video/mp4" },
  },
  cover: {
    directory: "covers",
    limit: 5 * 1024 ** 2,
    types: { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" },
  },
};

export const songBlobEnabled = () =>
  Boolean(process.env.BLOB_READ_WRITE_TOKEN && process.env.SONG_BLOB_ORIGIN);

export const createSongUploadToken = async (req, res) => {
  if (!songBlobEnabled()) {
    return res.status(503).json({ message: "Chưa cấu hình Vercel Blob cho bài hát" });
  }
  const { kind, extension } = req.body || {};
  const config = Object.hasOwn(media, kind) ? media[kind] : null;
  const contentType = config && Object.hasOwn(config.types, extension) && config.types[extension];
  if (!contentType) {
    return res.status(400).json({ message: "Định dạng tệp tải lên không hợp lệ" });
  }
  const pathname = `${config.directory}/${req.user.id}/${randomUUID()}.${extension}`;
  try {
    const token = await generateClientTokenFromReadWriteToken({
      pathname,
      allowedContentTypes: [contentType],
      maximumSizeInBytes: config.limit,
      addRandomSuffix: false,
      validUntil: Date.now() + 15 * 60_000,
    });
    return res.json({ data: { pathname, token, contentType } });
  } catch (error) {
    console.error("Không thể cấp quyền upload Blob", { name: error.name });
    return res.status(503).json({ message: "Không thể cấp quyền tải tệp lên" });
  }
};

export const readSongBlob = async (value, kind, userId) => {
  if (!songBlobEnabled() || typeof value !== "string") throw new Error("Invalid Blob URL");
  const config = media[kind];
  const origin = new URL(process.env.SONG_BLOB_ORIGIN);
  const url = new URL(value);
  const [, directory, owner, filename, ...extra] = url.pathname.split("/");
  const format = filename?.split(".").at(-1);
  if (
    origin.protocol !== "https:" || !origin.hostname.endsWith(".public.blob.vercel-storage.com") ||
    url.origin !== origin.origin || url.username || url.password || url.search || url.hash ||
    directory !== config.directory || owner !== userId || extra.length ||
    !/^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}\.[a-z\d]+$/.test(filename ?? "") ||
    !Object.hasOwn(config.types, format)
  ) {
    throw new Error("Invalid Blob URL");
  }

  const blob = await head(url.href, { abortSignal: AbortSignal.timeout(10_000) });
  if (blob.size < 1 || blob.size > config.limit || blob.contentType !== config.types[format]) {
    throw new Error("Invalid Blob metadata");
  }
  if (kind === "cover") return { coverImage: url.href };

  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(20_000) });
  if (!response.ok || !response.body) throw new Error("Blob unavailable");
  try {
    const metadata = await parseWebStream(response.body, {
      mimeType: blob.contentType, size: blob.size,
    }, { duration: true });
    return { audioFile: url.href, format, fileSize: blob.size, metadata };
  } finally {
    if (!response.body.locked) await response.body.cancel().catch(() => {});
  }
};
