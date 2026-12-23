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

const message = new mongoose.Schema({
  moment: new mongoose.Schema({ queueItemId:oid, positionMs:Number, songId:oid,
    title:String, artist:String, coverImage:String },{_id:false}),
  mentions: {type:[new mongoose.Schema({ userId:oid, username:String, start:Number, end:Number },
    {_id:false})],default:undefined},
  sender: oid, clientId: String, text: String, replyTo: oid,
  sequence: Number, revision: Number, createdAt: Date, deletedAt: Date,
  reactions: [new mongoose.Schema({ user: oid, emoji: String }, { _id: false })],
});
const room = new mongoose.Schema({
  closing: Date, purgeAt: Date,
  party: { type: Object, select:false },
  sentCount: {type:Number,select:false},
  liveCounts: {type:Object,select:false},
  poll: {type:Object,select:false},
  pollKeys: {type:Object,select:false},
  messages: { type: [message], default: undefined, select: false },
  chatVersion: { type: Number, default: 0, select: false },
  host: oid, members: [oid], invite: { type: String, select: false },
  queue: [{ song: oid, addedBy: oid, votes: [oid], albumId: oid, albumBatchId: oid }],
  position: { type: Number, default: 0 },
  playing: { type: Boolean, default: false },
  anchor: { type: Date, default: Date.now },
  expires: Date,
}, { timestamps: true, optimisticConcurrency: true });
// Only archived rooms may be removed by MongoDB TTL.
room.index({purgeAt:1},{expireAfterSeconds:0});
room.index({closing:1,expires:1});
room.index({"poll.status":1,"poll.endsAt":1});
room.index({ members: 1, expires: -1 });
export const Room = mongoose.model("ListeningRoom", room);

const quota = new mongoose.Schema({ user: oid, minute: Number, count: Number, expires: Date });
quota.index({ user: 1, minute: 1 }, { unique: true });
quota.index({ expires: 1 }, { expireAfterSeconds: 0 });
export const ChatQuota = mongoose.model("RoomChatQuota", quota);
