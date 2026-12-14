import multer from "multer";

export const MAX_AVATAR_SIZE = 5 * 1024 * 1024;
export const IMAGE_EXTENSIONS = {
  "image/gif": ".gif",
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

const createAvatarUpload = (storage) => {
  const upload = multer({
    storage,
    limits: { fileSize: MAX_AVATAR_SIZE, files: 1 },
    fileFilter: (_req, file, callback) => {
      if (!Object.hasOwn(IMAGE_EXTENSIONS, file.mimetype)) {
        callback(new Error("Chỉ chấp nhận ảnh JPG, PNG, WEBP hoặc GIF."));
        return;
      }
      callback(null, true);
    },
  });

  const uploadAvatar = (req, res, next) => {
    upload.single("avatar")(req, res, (error) => {
      if (!error) return next();

      if (error instanceof multer.MulterError) {
        const isTooLarge = error.code === "LIMIT_FILE_SIZE";
        return res.status(isTooLarge ? 413 : 400).json({
          message: isTooLarge
            ? "Ảnh đại diện không được vượt quá 5 MB."
            : "Không thể tải ảnh đại diện lên.",
        });
      }

      return res.status(400).json({
        message: error.message || "Ảnh đại diện không hợp lệ.",
      });
    });
  };

  return uploadAvatar;
};

const uploadAvatar = createAvatarUpload(multer.memoryStorage());
export { uploadAvatar as uploadArtistAvatar };
export default uploadAvatar;
