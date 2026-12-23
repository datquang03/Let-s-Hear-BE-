import { Router } from "express";
import chat from "./room-chat.route.js";
import { randomBytes } from "node:crypto";
import { Types } from "mongoose";
import Album, { ACTIVE_ALBUM_FILTER } from "../model/album.model.js";
import { privateApi } from "../middlewares/playback.middleware.js";
import { Room } from "../model/v3.model.js";
import Song, { playable } from "../model/song.model.js";
import User from "../model/user.model.js";
import { availableTracks } from "../service/availability.service.js";
import { roomChanged } from "../service/notification-socket.service.js";
import { check, errors, id } from "./social-utils.js";

const router = Router();
const invite = () => randomBytes(24).toString("base64url");
const expires = () => new Date(Date.now() + 6 * 3600000);
const live = () => ({ expires: { $gt: new Date() } });
const missing = "Không tìm thấy phòng";
const capacity = 100;
router.use("/:roomId/chat", chat);
router.use(privateApi, (req,res,next)=>{
  check(!Object.keys(req.query).length);
  next();
});
async function track(song) {
  const item = await Song.findOne({ _id:song, ...playable }).select("audioFile durationSeconds").lean();
  check(item && (await availableTracks([item])).length, "Bài hát không khả dụng",404);
  return item;
}
function inOrder(items, ids, key) {
  check(Array.isArray(ids) && ids.length === items.length, "Hãy gửi đủ các bài trong nhóm");
  const byId = new Map(items.map(item => [String(item[key]), item]));
  return ids.map(value => {
    const k = String(id(value));
    const item = byId.get(k);
    check(item, "Bài bị trùng hoặc không thuộc nhóm");
    byId.delete(k);
    return item;
  });
}

async function addAlbum(queue, user, body) {
  const albumId = id(body.albumId);
  check(await Album.exists({ _id:albumId, ...ACTIVE_ALBUM_FILTER }), "Không tìm thấy album", 404);
  const tracks = await Song.find({ albumId, ...playable })
    .sort({ discNumber:1, trackNumber:1, _id:1 }).select("audioFile").limit(501).lean();
  check(tracks.length <= 500, "Album quá lớn để thêm vào phòng", 409);
  const available = await availableTracks(tracks);
  check(available.length, "Album không có bài khả dụng", 409);
  check(queue.length + available.length <= capacity, "Hàng đợi không đủ chỗ cho cả album", 409);
  const ordered = body.songIds === undefined ? available : inOrder(available, body.songIds, "_id");
  const albumBatchId = new Types.ObjectId();
  for (const item of ordered) queue.push({song:item._id, addedBy:user, albumId, albumBatchId});
}

function reorderAlbum(room, body) {
  const batch = id(body.albumBatchId);
  const belongs = item => batch.equals(item.albumBatchId);
  const pending = room.queue.slice(1).filter(belongs);
  check(pending.length, "Không có bài chờ trong nhóm album này", 404);
  const ordered = inOrder(pending, body.itemIds, "_id");
  let next = 0;
  room.queue = room.queue.map((item,i) => i > 0 && belongs(item) ? ordered[next++] : item);
}

// Only the first waiting track of each album competes with singles and other albums.
function nextByVotes(rest) {
  const groups = new Set();
  let winner;
  for (const item of rest) {
    if (item.albumBatchId) {
      const batch = String(item.albumBatchId);
      if (groups.has(batch)) continue;
      groups.add(batch);
    }
    if (!winner || item.votes.length > winner.votes.length) winner = item;
  }
  return winner;
}
function view(room,user) {
  return { _id:room._id, host:room.host, members:room.members, queue:room.queue,
    playing:room.playing, position:room.position, anchor:room.anchor, serverTime:Date.now(),
    expires:room.expires, version:room.__v, ...(String(room.host)===user && {invite:room.invite}) };
}
router.get("/",async(req,res)=>{
  const data = await Room.find({ ...live(), members:req.user.id }).select("host expires updatedAt")
    .sort({expires:-1}).limit(30).lean();
  res.json({data});
});
router.post("/",async(req,res)=>{
  const user = req.user.id;
  const queue = [];
  check(req.body.albumId === undefined || req.body.songId === undefined, "Chỉ chọn bài lẻ hoặc album");
  if (req.body.albumId !== undefined) {
    await addAlbum(queue,user,req.body);
  } else if (req.body.songId !== undefined) {
    const song = id(req.body.songId);
    await track(song);
    queue.push({song,addedBy:user});
  }
  check(await Room.countDocuments({...live(),host:user}) < 5,"Đã đủ phòng đang mở",409);
  const room = await Room.create({host:user,members:[user],invite:invite(),queue,expires:expires()});
  res.status(201).json({data:view(room,user)});
});
router.post("/:roomId/join", async(req,res)=>{
  const user = req.user.id;
  const code = req.body.invite;
  check(typeof code === "string" && /^[\w-]{32}$/.test(code));
  const room = await Room.findOne({_id:id(req.params.roomId),invite:code,...live()}).select("+invite");
  check(room,missing,404);
  if (!room.members.includes(user)) {
    check(room.members.length < 20,"Phòng đã đầy",409);
    room.members.push(user);
    await room.save();
    await roomChanged(room,room.members,"JOIN");
  }
  res.json({data:view(room,user)});
});
router.use("/:roomId",async(req,res,next)=>{
  const room = await Room.findOne({_id:id(req.params.roomId),members:req.user.id,...live()}).select("+invite");
  check(room,missing,404);
  req.room = room;
  next();
});
router.get("/:roomId",(req,res)=>res.json({data:view(req.room,req.user.id)}));
router.post("/:roomId/reactions",async(req,res)=>{
  const emoji = req.body.emoji;
  check(["❤️","🔥","👏","🎵","😂","👍"].includes(emoji));
  await roomChanged(req.room,req.room.members,"REACTION",{user:req.user.id,emoji});
  res.sendStatus(204);
});
function reset(room,playing=false) {
  room.position=0;
  room.anchor=new Date();
  room.playing=playing && room.queue.length>0;
}
router.post("/:roomId/commands",async(req,res)=>{
  const room = req.room;
  const user = req.user.id;
  const {action,version,position} = req.body;
  const host = String(room.host) === user;
  const recipients = room.members.map(String);
  check(Number.isSafeInteger(version) && version>=0);
  check(version===room.__v,"Phòng đã thay đổi",409);
  check(["ADD","ADD_ALBUM","REORDER_ALBUM","REMOVE","VOTE","UNVOTE","PLAY","PAUSE","SEEK","NEXT","TRANSFER","KICK","ROTATE_INVITE","LEAVE","CLOSE"].includes(action));
  check(host || ["ADD","ADD_ALBUM","VOTE","UNVOTE","LEAVE"].includes(action),"Chỉ chủ phòng được thao tác",403);
  if (action === "CLOSE" || (action === "LEAVE" && room.members.length === 1)) {
    const result = await Room.deleteOne({_id:room._id,__v:version});
    check(result.deletedCount,"Phòng đã thay đổi",409);
    await roomChanged(room,recipients,"CLOSE");
    return res.sendStatus(204);
  }
  if (action === "ADD_ALBUM") {
    await addAlbum(room.queue,user,req.body);
  } else if (action === "REORDER_ALBUM") {
    reorderAlbum(room,req.body);
  } else if (action === "ADD") {
    check(room.queue.length < capacity,"Hàng đợi đã đầy",409);
    const song = id(req.body.songId);
    await track(song);
    room.queue.push({song,addedBy:user});
  } else if (["REMOVE","VOTE","UNVOTE"].includes(action)) {
    const item = room.queue.id(id(req.body.itemId));
    check(item,"Không tìm thấy mục",404);
    const current = room.queue[0] === item;
    if (action === "REMOVE") {
      item.deleteOne();
      if (current) reset(room);
    } else {
      check(!current);
      if (action === "VOTE") item.votes.addToSet(user);
      else item.votes.pull(user);
    }
  } else if (["PLAY","PAUSE","SEEK"].includes(action)) {
    check(room.queue.length,"Hàng đợi trống",409);
    const song = await track(room.queue[0].song);
    check(Number.isFinite(position) && position >= 0 && position <= (song.durationSeconds || 86400));
    room.position=position;
    room.anchor=new Date();
    if (action !== "SEEK") room.playing=action==="PLAY";
  } else if (action==="NEXT") {
    check(room.queue.length,"Hàng đợi trống",409);
    const rest = room.queue.slice(1);
    const winner = nextByVotes(rest);
    room.queue = winner ? [winner,...rest.filter(item=>item!==winner)] : [];
    reset(room,room.playing);
  } else if (action==="TRANSFER") {
    const to = id(req.body.userId);
    check(room.members.includes(to) && !to.equals(user) && await User.exists({_id:to,isActive:true}));
    room.host=to;
    room.invite=invite();
  } else if (action==="KICK" || action==="LEAVE") {
    const departing = action==="KICK" ? String(id(req.body.userId)) : user;
    check(room.members.includes(departing) && (action==="LEAVE" || departing!==user));
    room.members.pull(departing);
    for (const item of room.queue) item.votes.pull(departing);
    if (departing === String(room.host)) room.host=room.members[0];
    room.invite=invite();
  } else room.invite=invite();
  room.expires=expires();
  await room.save();
  await roomChanged(room,recipients,action);
  if (action==="LEAVE") return res.sendStatus(204);
  res.json({data:view(room,user)});
});
router.use(errors);
export default router;
