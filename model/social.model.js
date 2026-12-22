import mongoose from "mongoose";
import { notificationsChanged } from "../service/notification-socket.service.js";

const { Schema } = mongoose;
const ref = (model, required = true) => ({ type: Schema.Types.ObjectId, ref: model, required });
function model(name, fields, indexes) {
  const schema = new Schema(fields, { timestamps: true });
  for (const [keys, options] of indexes) schema.index(keys, options);
  return mongoose.model(name, schema);
}

export const Notification = model("Notification", {
  recipient: ref("User"), actor: ref("User"), song: ref("Song", false),
  comment: ref("Comment", false), playlist: ref("Playlist", false),
  type: { type: String, enum: ["mention", "reply", "reaction", "playlist_saved", "playlist_shared", "pinned"] },
  icon: String, readAt: { type: Date, default: null },
}, [[{ recipient: 1, createdAt: -1 }], [{ recipient: 1, readAt: 1 }],
  [{ recipient: 1, actor: 1, type: 1, comment: 1, playlist: 1 }, { unique: true }]]);

export const Report = model("CommentReport", {
  reporter: ref("User"), comment: ref("Comment"), song: ref("Song"),
  reason: String, resolved: { type: Boolean, default: false },
}, [[{ reporter: 1, comment: 1 }, { unique: true }], [{ resolved: 1, createdAt: -1 }]]);

export const Saved = model("SavedPlaylist", {
  user: ref("User"), playlist: ref("Playlist"),
}, [[{ user: 1, playlist: 1 }, { unique: true }]]);

export const Playing = model("NowPlaying", {
  user: ref("User"), song: ref("Song"), session: String, position: Number, expires: Date,
}, [[{ user: 1 }, { unique: true }], [{ expires: 1 }, { expireAfterSeconds: 0 }],
  [{ song: 1, expires: 1 }]]);

export async function notify({ recipient, actor, type, comment, playlist, song, icon }) {
  if (!recipient || String(recipient) === String(actor)) return;
  const key = { recipient, actor, type, comment: comment ?? null, playlist: playlist ?? null };
  try {
    const update = { $setOnInsert: { ...key, song } };
    if (icon !== undefined) update.$set = { icon };
    const result = await Notification.updateOne(key, update, { upsert: true });
    if (result.upsertedCount || icon !== undefined) await notificationsChanged(recipient, result.upsertedId);
  } catch (error) {
    if (error.code !== 11000) console.error("Không thể lưu thông báo", error.name);
  }
}

export async function removeNotifications(filter) {
  const recipients = await Notification.distinct("recipient", filter);
  const result = await Notification.deleteMany(filter);
  if (result.deletedCount) await Promise.all(recipients.map(user => notificationsChanged(user)));
}
