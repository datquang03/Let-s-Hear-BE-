import mongoose from "mongoose";

const oid = mongoose.Schema.Types.ObjectId;
const search = new mongoose.Schema({
  user: oid, text: String, key: String, expires: Date,
}, { timestamps: true });
search.index({ user: 1, key: 1 }, { unique: true });
search.index({ user: 1, updatedAt: -1 });
search.index({ updatedAt: -1 });
search.index({ expires: 1 }, { expireAfterSeconds: 0 });
export const Search = mongoose.model("SearchEntry", search);

const room = new mongoose.Schema({
  host: oid, members: [oid], invite: { type: String, select: false },
  queue: [{ song: oid, addedBy: oid, votes: [oid] }],
  position: { type: Number, default: 0 },
  playing: { type: Boolean, default: false },
  anchor: { type: Date, default: Date.now },
  expires: Date,
}, { timestamps: true, optimisticConcurrency: true });
room.index({ expires: 1 }, { expireAfterSeconds: 0 });
room.index({ members: 1, expires: -1 });
export const Room = mongoose.model("ListeningRoom", room);
