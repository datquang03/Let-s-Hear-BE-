import mongoose from "mongoose";

const listeningHistorySchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Vui lòng nhập ID người dùng!"],
    },
    song: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Song",
      required: [true, "Vui lòng nhập ID bài hát!"],
    },
    playbackId: {
      type: String,
      required: true,
      trim: true,
      minlength: 8,
      maxlength: 128,
      match: /^[\w-]+$/,
    },
    listenedAt: {
      type: Date,
      default: Date.now,
    },
    listenedDuration: {
      type: Number,
      default: 0,
      min: 0,
      max: 86400,
    },
  },
  { timestamps: true },
);

listeningHistorySchema.index(
  { user: 1, song: 1, playbackId: 1 },
  {
    unique: true,
    partialFilterExpression: { playbackId: { $type: "string" } },
  },
);
listeningHistorySchema.index({ song: 1, listenedAt: -1 });
listeningHistorySchema.index({ user: 1, song: 1, listenedAt: -1 });
listeningHistorySchema.index({ user: 1, listenedAt: -1, _id: -1 });
listeningHistorySchema.index({ listenedAt: -1 });

const ListeningHistory = mongoose.model(
  "ListeningHistory",
  listeningHistorySchema,
);

export default ListeningHistory;
