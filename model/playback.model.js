import mongoose from "mongoose";

const oid = mongoose.Schema.Types.ObjectId;
function model(name, fields, unique, ttl = false, indexes = []) {
  const schema = new mongoose.Schema({ user: oid, ...fields, ...(ttl ? { expires: Date } : {}) },
    { timestamps: true });
  schema.index({ user: 1, ...unique }, { unique: true });
  if (ttl) schema.index({ expires: 1 }, { expireAfterSeconds: 0 });
  for (const index of indexes) schema.index(index);
  return mongoose.model(name, schema);
}

export const Hidden = model("HiddenSong", { song: oid }, { song: 1 });
export const Event = model("PlaybackEvent", {
  song: oid, sessionId: String, eventId: String, playbackId: String, eventType: String, playedSeconds: Number,
}, { eventId: 1 }, true, [{ user: 1, createdAt: -1 }]);
export const Mix = model("RecommendationSession", {
  lastRequest: String, signature: String, batch: [String], signals: String, reasons: Object,
  sessionId: String, contextKey: String, cursor: String, pending: [String], seen: [String], seeds: [String],
}, { sessionId: 1 }, true);
export const State = model("PlaybackState", { version: String, snapshot: Object }, {});
export const Budget = model("PlaybackBudget", { minute: Number, count: Number }, { minute: 1 }, true);
