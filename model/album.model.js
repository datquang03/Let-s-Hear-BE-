import mongoose from "mongoose";

export const ACTIVE_ALBUM_FILTER = { isDeleted: { $ne: true } };

const albumSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, trim: true, maxlength: 2000, default: null },
    coverImage: { type: String, default: null, maxlength: 2048 },
    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true },
);

export default mongoose.model("Album", albumSchema);
