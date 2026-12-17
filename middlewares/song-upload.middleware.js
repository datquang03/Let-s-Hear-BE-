import { randomUUID } from "node:crypto";
import { mkdir, open, unlink } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import multer from "multer";

const songDirectory = fileURLToPath(
  new URL("../uploads/songs/", import.meta.url),
);
const coverDirectory = fileURLToPath(
  new URL("../uploads/covers/", import.meta.url),
);
const MAX_SONG_SIZE = 100 * 1024 * 1024;
const MAX_COVER_SIZE = 5 * 1024 * 1024;
const ACCEPTED_AUDIO = {
  ".aac": new Set(["audio/aac", "audio/x-aac", "audio/aacp", "audio/vnd.dlna.adts", "application/octet-stream"]),
  ".mp3": new Set(["audio/mpeg", "audio/mp3", "application/octet-stream"]),
  ".m4a": new Set(["audio/mp4", "audio/x-m4a", "audio/m4a", "video/mp4", "application/mp4", "application/octet-stream"]),
  ".mp4": new Set([
    "audio/mp4",
    "video/mp4",
    "application/mp4",
    "application/octet-stream",
  ]),
};
const ACCEPTED_COVERS = {
  ".gif": {
    mimeType: "image/gif",
    signature: (header) =>
      ["GIF87a", "GIF89a"].includes(header.toString("ascii", 0, 6)),
  },
  ".jpg": {
    mimeType: "image/jpeg",
    signature: (header) =>
      header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff,
  },
  ".jpeg": {
    mimeType: "image/jpeg",
    signature: (header) =>
      header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff,
  },
  ".png": {
    mimeType: "image/png",
    signature: (header) =>
      header
        .subarray(0, 8)
        .equals(
          Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        ),
  },
  ".webp": {
    mimeType: "image/webp",
    signature: (header) =>
      header.toString("ascii", 0, 4) === "RIFF" &&
      header.toString("ascii", 8, 12) === "WEBP",
  },
};

const storage = multer.diskStorage({
  destination: (_req, file, callback) => {
    const directory = file.fieldname === "coverImage" ? coverDirectory : songDirectory;
    mkdir(directory, { recursive: true }).then(
      () => callback(null, directory),
      (error) => callback(error),
    );
  },
  filename: (_req, file, callback) => {
    const extension = file.originalname
      .slice(file.originalname.lastIndexOf("."))
      .toLowerCase();
    callback(null, `${randomUUID()}${extension}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_SONG_SIZE, files: 2 },
  fileFilter: (_req, file, callback) => {
    const extension = file.originalname
      .slice(file.originalname.lastIndexOf("."))
      .toLowerCase();
    const acceptedAudio =
      file.fieldname === "audioFile" &&
      ACCEPTED_AUDIO[extension]?.has(file.mimetype);
    const acceptedCover =
      file.fieldname === "coverImage" &&
      ACCEPTED_COVERS[extension]?.mimeType === file.mimetype;
    if (!acceptedAudio && !acceptedCover) {
      callback(
        new Error(
          "audioFile phải là MP3, AAC, M4A hoặc MP4. Ảnh bìa phải là JPG, PNG, WEBP hoặc GIF.",
        ),
      );
      return;
    }
    callback(null, true);
  },
});

const getUploadedFiles = (req) =>
  Object.values(req.files || {}).flatMap((files) => files);

const removeUploadedFiles = async (files) => {
  await Promise.all(
    files.map(async (file) => {
      try {
        await unlink(file.path);
      } catch (error) {
        if (error.code !== "ENOENT") {
          console.error("Không thể dọn tệp upload không hợp lệ", error);
        }
      }
    }),
  );
};

const hasValidCoverSignature = async (file) => {
  const extension = file.originalname
    .slice(file.originalname.lastIndexOf("."))
    .toLowerCase();
  const coverType = ACCEPTED_COVERS[extension];
  if (!coverType) return false;

  const handle = await open(file.path, "r");
  try {
    const header = Buffer.alloc(12);
    const { bytesRead } = await handle.read(header, 0, header.length, 0);
    return bytesRead >= 8 && coverType.signature(header);
  } finally {
    await handle.close();
  }
};

const uploadSongAudio = (req, res, next) => {
  upload.fields([
    { name: "audioFile", maxCount: 1 },
    { name: "coverImage", maxCount: 1 },
  ])(req, res, async (error) => {
    const files = getUploadedFiles(req);
    if (error) {
      await removeUploadedFiles(files);

      if (error instanceof multer.MulterError) {
        const isTooLarge = error.code === "LIMIT_FILE_SIZE";
        return res.status(isTooLarge ? 413 : 400).json({
          message: isTooLarge
            ? "File vượt quá giới hạn cho phép (nhạc tối đa 100 MB, ảnh tối đa 5 MB)."
            : "Chỉ nhận một file 'audioFile' và tối đa một file 'coverImage'.",
        });
      }

      return res.status(400).json({
        message: error.message || "Tệp upload không hợp lệ.",
      });
    }

    const coverFile = req.files?.coverImage?.[0];
    if (coverFile) {
      if (coverFile.size > MAX_COVER_SIZE) {
        await removeUploadedFiles(files);
        return res
          .status(413)
          .json({ message: "Ảnh bìa không được vượt quá 5 MB." });
      }

      try {
        if (!(await hasValidCoverSignature(coverFile))) {
          await removeUploadedFiles(files);
          return res.status(400).json({
            message: "Nội dung ảnh bìa không khớp với định dạng file.",
          });
        }
      } catch (signatureError) {
        await removeUploadedFiles(files);
        console.error("Không thể xác thực ảnh bìa được tải lên", signatureError);
        return res.status(400).json({ message: "Không thể đọc ảnh bìa." });
      }
    }

    return next();
  });
};

export default uploadSongAudio;
