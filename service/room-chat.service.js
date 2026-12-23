import mongoose from "mongoose";
import User from "../model/user.model.js";
import { Room } from "../model/v3.model.js";
import { resolveSocialFields, sameSocialFields } from "./room-message.service.js";
import { check } from "../routes/social-utils.js";

export const retention = 200;
export const emojis = ["❤️","🔥","👏","🎵","😂","👍","😍","🥹","✨","🎧"];

export async function roomForChat(roomId,user,history = true) {
  const query = Room.findOne({_id:roomId,members:user,closing:null,expires:{$gt:new Date()}})
    .select("members host");
  if (history) query.select("+messages +chatVersion __v position playing anchor").slice("queue",1);
  const room = await query.lean();
  check(room,"Không tìm thấy phòng",404);
  room.messages ??= [];
  room.chatVersion ??= 0;
  return room;
}

export async function presentMessages(messages) {
  if (!messages.length) return [];
  const authors = await User.find({_id:{$in:messages.map(m=>m.sender)}}).select("username avatar").lean();
  const users = new Map(authors.map(u=>[String(u._id),u]));
  return messages.map(({sender,...fields})=>({
    ...fields,sender:users.get(String(sender)) ?? {_id:sender,username:null,avatar:null},
  }));
}

// Chat compare-and-swap is independent of Room.__v used by the music player.
export async function changeMessage(roomId,user,action,input) {
  for (let attempt=0; attempt<6; attempt++) {
    const room = await roomForChat(roomId,user);
    const revision = room.chatVersion+1;
    const now = new Date();
    const filter = {_id:room._id,members:new mongoose.Types.ObjectId(user),closing:null,expires:{$gt:now},
      chatVersion:room.chatVersion || {$in:[null,0]}};
    let message, update;
    if (action==="SEND") {
      const {clientId,text,replyTo} = input;
      const prior = room.messages.find(m=>String(m.sender)===user && m.clientId===clientId);
      if (prior) {
        check(!prior.deletedAt && prior.text===text && String(prior.replyTo)===String(replyTo) &&
          sameSocialFields(prior,input),"Mã tin nhắn đã được dùng",409,"CHAT_ID_CONFLICT");
        return {message:prior,changed:false};
      }
      if (replyTo) check(room.messages.some(m=>m._id.equals(replyTo) && !m.deletedAt),
        "Tin nhắn gốc không còn trong phòng",404);
      const recent = room.messages.filter(m=>String(m.sender)===user && now-m.createdAt<10000);
      check(recent.length<8,"Bạn đang gửi tin quá nhanh",429);
      const social = await resolveSocialFields(room,input,filter);
      message = {...social,_id:new mongoose.Types.ObjectId(),sender:new mongoose.Types.ObjectId(user),
        clientId,text,replyTo,createdAt:now,sequence:revision,revision,reactions:[]};
      update = {$push:{messages:{$each:[message],$slice:-retention}}};
    } else {
      const index = room.messages.findIndex(m=>m._id.equals(input.messageId));
      message = room.messages[index];
      check(message,"Không tìm thấy tin nhắn",404);
      if (action==="DELETE") {
        if (String(message.sender)!==user) {
          check(String(room.host)===user,"Chỉ người gửi hoặc chủ phòng được xóa",403);
          filter.host=room.host;
        }
        if (message.deletedAt) return {message,changed:false};
        message.text="";
        message.reactions=[];
        message.deletedAt=now;
        message.replyTo=null;
        delete message.moment;
        delete message.mentions;
      } else {
        check(!message.deletedAt,"Tin nhắn đã bị xóa",404);
        const previous = message.reactions.find(r=>String(r.user)===user);
        if (previous?.emoji===input.emoji) return {message,changed:false};
        message.reactions = message.reactions.filter(r=>String(r.user)!==user);
        if (input.emoji) {
          check(message.reactions.length<100,"Tin nhắn đã đủ cảm xúc",409);
          message.reactions.push({user:new mongoose.Types.ObjectId(user),emoji:input.emoji});
        }
      }
      message.revision=revision;
      update = {$set:{["messages."+index]:message}};
    }
    // All fields come from validated scalars or server data. Avoid playback timestamps and version hooks.
    filter.$expr={$gt:["$expires","$$NOW"]};
    const result = await Room.collection.updateOne(filter,{...update,$inc:{chatVersion:1,...(action==="SEND" && {sentCount:1})}});
    if (result.matchedCount) return {message,changed:true};
  }
  check(false,"Phòng đang bận, vui lòng thử lại",409);
}

// Signals contain identifiers only. Resolve current membership and message at delivery time.
export async function deliverChat(io,signal) {
  const {roomId,messageId,actor,action,until} = signal;
  const filter = {_id:new mongoose.Types.ObjectId(roomId),closing:null,expires:{$gt:new Date()}};
  const projection = {members:1};
  if (messageId) {
    filter["messages._id"]=new mongoose.Types.ObjectId(messageId);
    projection["messages.$"]=1;
  } else if (until<=Date.now()) return;
  const room = await Room.collection.findOne(filter,{projection});
  if (!room) return;
  if (!messageId && !room.members.some(m=>String(m)===actor)) return;
  const active = await User.distinct("_id",{_id:{$in:room.members},isActive:true});
  if (!active.length) return;
  const target = io.to(active.map(uid=>"user:"+uid));
  if (!messageId) return target.emit("room:typing",{roomId,userId:actor,until});
  const [message] = await presentMessages(room.messages);
  target.emit("room:chat",{roomId,action:message.deletedAt?"DELETE":action,message});
}
