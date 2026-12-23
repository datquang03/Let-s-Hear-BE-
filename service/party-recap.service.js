import mongoose from "mongoose";
import { Room } from "../model/v3.model.js";
import Song from "../model/song.model.js";
import User from "../model/user.model.js";
import { check } from "../routes/social-utils.js";

export const Recap=mongoose.model("PartyRecap",new mongoose.Schema({
  members:[mongoose.Schema.Types.ObjectId], data:Object, expires: {type:Date,expires:0}
},{versionKey:false}));
const fields={members:1,party:1,sentCount:1,liveCounts:1,createdAt:1,expires:1,closing:1};
const day=86400000;
const missing="Không tìm thấy tổng kết";

export async function migratePartyIndexes() {
  await Room.createIndexes();
  await Recap.createIndexes();
  const indexes=await Room.collection.indexes();
  // Retire only the old single-field, zero-delay TTL on ListeningRoom.
  const legacy=indexes.find(i=>i.key.expires===1 && Object.keys(i.key).length===1 &&
    i.expireAfterSeconds===0 && !i.partialFilterExpression);
  if (legacy) await Room.collection.dropIndex(legacy.name);
}

export function startParty(user) {
  return {seen:[user],starts:{},playedMs:0};
}

// Only V3 commands own party. Chat and live reactions increment separate fields.
export async function saveParty(room,action,departing) {
  const now=new Date();
  const party=room.party ?? {...startParty(String(room.host)),partial:true};
  party.starts??={};
  party.seen=[...new Set([...party.seen,...room.members.map(String),...(departing?[departing]:[])])];
  if (["PLAY","PAUSE","SEEK","NEXT","REMOVE"].includes(action)) {
    const item=room.queue[0];
    const key=item?.id;
    if (action!=="REMOVE" || party.segment?.key!==key) {
      const at=action==="REMOVE" && room.playing ? now : room.anchor;
      party.playedMs+=elapsed(party,at);
      delete party.segment;
      if (room.playing && item) {
        const song=await Song.findById(item.song).select("durationSeconds").lean();
        const duration=song?.durationSeconds;
        if (duration>0) {
          const remaining=Math.max(0,Math.floor((duration-room.position)*1000));
          if (remaining) {
            party.starts[key]=String(item.song);
            party.segment={key,at,remaining};
          }
        } else party.partial=true;
      }
    }
  }
  if (!room.party || ["PLAY","PAUSE","NEXT","SEEK","JOIN","REMOVE"].includes(action)) {
    room.party=party;
    room.markModified("party");
  }
  room.$where={closing:null,$expr:{$gt:["$expires","$$NOW"]}};
  await room.save();
}

function elapsed(party,end) {
  const s=party.segment;
  return s ? Math.min(s.remaining,Math.max(0,end-s.at)) : 0;
}

function summarize(room,end) {
  const p=room.party;
  const counts=room.liveCounts??{};
  const songs=new Map();
  const entries=Object.entries(p?.starts??{});
  for (const [key,songId] of entries) {
    const row=songs.get(songId)??{songId,starts:0,reactions:0};
    row.starts++;
    row.reactions+=counts[key]??0;
    songs.set(songId,row);
  }
  return {roomId:String(room._id),startedAt:room.createdAt??null,endedAt:end,
    partial:!p || !!p.partial || !room.createdAt,
    uniqueMembers:new Set([...(p?.seen??[]),...room.members.map(String)]).size,
    tracksStarted:entries.length,playingMs:(p?.playedMs??0)+elapsed(p??{},end??new Date()),
    messagesSent:room.sentCount??0,liveReactions:Object.values(counts).reduce((a,b)=>a+b,0),
    highlights:[...songs.values()].sort((a,b)=>b.reactions-a.reactions || b.starts-a.starts ||
      a.songId.localeCompare(b.songId)).slice(0,5)};
}

// Freeze before copying. A crashed writer leaves a recoverable closing record.
export async function archiveRoom(roomId,notify,version) {
  const manual=version!==undefined;
  const room=await Room.collection.findOneAndUpdate({_id:roomId,closing:null,
    ...(manual?{__v:version}:{}),$expr:{[manual?"$gt":"$lte"]:["$expires","$$NOW"]}},
    [{$set:{closing:manual?"$$NOW":"$expires"}}],{returnDocument:"after",projection:fields});
  if (manual) check(room,"Phòng đã thay đổi",409);
  const source=room??await Room.collection.findOne({_id:roomId,closing:{$ne:null}},{projection:fields});
  if (!source) return;
  const expires=new Date(+source.closing+day);
  if (expires>Date.now()) {
    const members=await User.distinct("_id",{_id:{$in:source.members},isActive:true});
    const saved=await Recap.updateOne({_id:roomId},{$setOnInsert:{
      members,data:summarize(source,source.closing),expires}},{upsert:true});
    if (saved.upsertedCount) await notify("recap",{roomId:String(roomId)});
  }
  await Room.collection.updateOne({_id:roomId,closing:source.closing},{$set:{purgeAt:new Date()}});
  await Room.collection.deleteOne({_id:roomId,closing:source.closing});
}

export async function recapFor(roomId,user,notify) {
  const room=await Room.collection.findOne({_id:roomId,members:new mongoose.Types.ObjectId(user)},
    {projection:fields});
  if (room && !room.closing && room.expires>Date.now()) return summarize(room,null);
  if (room) await archiveRoom(roomId,notify);
  const saved=await Recap.findOne({_id:roomId,members:user,expires:{$gt:new Date()}}).lean();
  check(saved,missing,404);
  return saved.data;
}

export async function sweepRecaps(notify) {
  const due=await Room.collection.find({$or:[{closing:{$ne:null}},{closing:null,expires:{$lte:new Date()}}]},
    {projection:{_id:1},limit:50}).toArray();
  for (const room of due) await archiveRoom(room._id,notify);
}
