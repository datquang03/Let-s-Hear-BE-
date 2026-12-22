import mongoose from "mongoose";

export const icons = ["👍", "❤️", "😂", "😮", "😢", "😡"];
const { ObjectId } = mongoose.Schema.Types;
const schema = new mongoose.Schema({
  song: { type: ObjectId, ref: "Song", required: true },
  author: { type: ObjectId, ref: "User", required: true },
  parent: { type: ObjectId, ref: "Comment", default: null },
  pinned: { type: Boolean, default: false },
  editedAt: Date,
  mentions: { type: [new mongoose.Schema({
    user: { type: ObjectId, ref: "User" }, username: String, start: Number, end: Number,
  }, { _id: false })], default: [] },
  content: { type: String, trim: true, required: true, maxlength: 2000 },
  reactions: { type: Map, of: { type: String, enum: icons }, default: {} },
}, { timestamps: true, optimisticConcurrency: true });

schema.index({ song: 1, parent: 1, _id: -1 });
schema.index({ author: 1, createdAt: -1 });
export default mongoose.model("Comment", schema);
