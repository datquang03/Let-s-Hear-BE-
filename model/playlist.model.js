import mongoose from "mongoose";

const playlistSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Vui lòng nhập tên playlist!"],
      trim: true,
      minlength: [3, "Tên playlist phải có ít nhất 3 ký tự!"],
      maxlength: [100, "Tên playlist không được vượt quá 100 ký tự!"],
    },
    description: {
      type: String,
      default: "Chưa có mô tả",
      trim: true,
      maxlength: [500, "Mô tả playlist không được vượt quá 500 ký tự!"],
    },
    coverImage: {
      type: String,
      default: null,
    },
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Vui lòng nhập ID người dùng sở hữu playlist!"],
    },
    songs: [
      {
        song: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Song",
          required: true,
        },

        addedAt: {
          type: Date,
          default: Date.now,
        },
      },
    ],
    isPublic: { type: Boolean, default: false },
  },
  { timestamps: true, optimisticConcurrency: true },
);

playlistSchema.index({ owner: 1, updatedAt: -1 });
const Playlist = mongoose.model("Playlist", playlistSchema);
export default Playlist;
