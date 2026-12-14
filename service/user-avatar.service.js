import { randomUUID } from "node:crypto";
import { put } from "@vercel/blob";
import { generateClientTokenFromReadWriteToken } from "@vercel/blob/client";
import { IMAGE_EXTENSIONS, MAX_AVATAR_SIZE } from "../middlewares/avatar-upload.middleware.js";

const avatarPrefix = (userId) => `user-avatars/${userId.toLowerCase()}/`;
const imageTypes = Object.fromEntries(
  Object.entries(IMAGE_EXTENSIONS).map(([type, extension]) => [extension, type]),
);

export class UserAvatarError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const getBlobToken = () => {
  const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
  if (!token) throw new UserAvatarError(503, "Chưa cấu hình Vercel Blob cho ảnh hồ sơ");
  return token;
};

const getBlobOrigin = () => {
  const origin = URL.parse(process.env.SONG_BLOB_ORIGIN?.trim() ?? "");
  if (origin?.protocol !== "https:" || !origin.hostname.endsWith(".public.blob.vercel-storage.com")) {
    throw new UserAvatarError(503, "Chưa cấu hình địa chỉ kho Blob public");
  }
  return origin.origin;
};

export async function createUserAvatarToken(userId, contentType) {
  if (typeof contentType !== "string" || !Object.hasOwn(IMAGE_EXTENSIONS, contentType)) {
    throw new UserAvatarError(400, "Chỉ chấp nhận ảnh JPG, PNG, WEBP hoặc GIF");
  }
  const readWriteToken = getBlobToken();
  getBlobOrigin();
  const pathname = `${avatarPrefix(userId)}${randomUUID()}${IMAGE_EXTENSIONS[contentType]}`;
  try {
    const token = await generateClientTokenFromReadWriteToken({
      token: readWriteToken,
      pathname,
      allowedContentTypes: [contentType],
      maximumSizeInBytes: MAX_AVATAR_SIZE,
      addRandomSuffix: false,
      allowOverwrite: false,
      validUntil: Date.now() + 10 * 60_000,
    });
    return { pathname, token, contentType };
  } catch {
    throw new UserAvatarError(502, "Không thể cấp quyền tải ảnh hồ sơ");
  }
}

export async function storeUserAvatar(userId, file) {
  if (!file.size) throw new UserAvatarError(400, "Tệp ảnh rỗng");
  const token = getBlobToken();
  const pathname = `${avatarPrefix(userId)}${randomUUID()}${IMAGE_EXTENSIONS[file.mimetype]}`;
  try {
    const { url } = await put(pathname, file.buffer, {
      token, access: "public", contentType: file.mimetype, addRandomSuffix: false,
    });
    return url;
  } catch {
    throw new UserAvatarError(502, "Không thể tải ảnh hồ sơ lên Blob");
  }
}

export async function readUserAvatar(userId, value) {
  const origin = getBlobOrigin();
  const url = typeof value === "string" ? URL.parse(value) : null;
  const prefix = "/" + avatarPrefix(userId);
  const filename = url?.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) : "";
  const match = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}(\.(?:gif|jpg|png|webp))$/.exec(filename);
  if (!url || url.origin !== origin || url.username || url.password || url.search || url.hash || !match) {
    throw new UserAvatarError(400, "URL ảnh hồ sơ không hợp lệ");
  }

  let response;
  try {
    response = await fetch(url, { method: "HEAD", redirect: "error", signal: AbortSignal.timeout(8000) });
  } catch {
    throw new UserAvatarError(502, "Không thể đọc ảnh hồ sơ từ Blob");
  }
  if (response.status === 404) throw new UserAvatarError(400, "Ảnh hồ sơ chưa có trên Blob");
  if (!response.ok) throw new UserAvatarError(502, "Không thể đọc ảnh hồ sơ từ Blob");
  const size = Number(response.headers.get("content-length"));
  const type = response.headers.get("content-type")?.split(";")[0].trim();
  if (!Number.isSafeInteger(size) || size < 1 || size > MAX_AVATAR_SIZE || type !== imageTypes[match[1]]) {
    throw new UserAvatarError(400, "Ảnh hồ sơ có định dạng hoặc dung lượng không hợp lệ");
  }
  return url.href;
}
