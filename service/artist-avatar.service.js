import { randomUUID } from "node:crypto";
import { unlink } from "node:fs/promises";
import { del, put } from "@vercel/blob";
import { IMAGE_EXTENSIONS } from "../middlewares/avatar-upload.middleware.js";

const filenamePattern = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}\.(gif|jpg|png|webp)$/i;
const legacyPrefix = "/uploads/artist-avatars/";
const blobPrefix = "/artist-avatars/";

export class ArtistAvatarError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const storeArtistAvatar = async (file) => {
  if (!process.env.BLOB_READ_WRITE_TOKEN?.trim()) {
    throw new ArtistAvatarError(503, "Chưa cấu hình Vercel Blob cho ảnh đại diện nghệ sĩ");
  }

  const filename = randomUUID() + IMAGE_EXTENSIONS[file.mimetype];
  try {
    const { url } = await put(`artist-avatars/${filename}`, file.buffer, {
      access: "public",
      contentType: file.mimetype,
      addRandomSuffix: false,
    });
    return url;
  } catch (error) {
    console.error("Không thể tải avatar nghệ sĩ lên Blob", { name: error.name });
    throw new ArtistAvatarError(502, "Không thể tải ảnh đại diện nghệ sĩ lên Blob");
  }
};

export const removeArtistAvatar = async (avatar) => {
  if (typeof avatar !== "string") return;

  try {
    if (avatar.startsWith(legacyPrefix)) {
      const filename = avatar.slice(legacyPrefix.length);
      if (filenamePattern.test(filename)) {
        await unlink(new URL(`../uploads/artist-avatars/${filename}`, import.meta.url));
      }
      return;
    }

    const url = URL.parse(avatar);
    const origin = URL.parse(process.env.SONG_BLOB_ORIGIN?.trim() ?? "");
    if (
      url?.protocol === "https:" &&
      url.origin === origin?.origin &&
      url.hostname.endsWith(".public.blob.vercel-storage.com") &&
      !url.username && !url.password && !url.search && !url.hash &&
      url.pathname.startsWith(blobPrefix) &&
      filenamePattern.test(url.pathname.slice(blobPrefix.length))
    ) {
      await del(url.href);
    }
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.error("Không thể xóa avatar nghệ sĩ", { name: error.name, code: error.code });
    }
  }
};
