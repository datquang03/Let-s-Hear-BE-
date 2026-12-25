import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { Room } from "../model/v3.model.js";
import User from "../model/user.model.js";
import { check } from "../routes/social-utils.js";
import {musicContext,verifyCards} from "./mascot-music.service.js";
import {recognize,isMusic} from "./ray-intent.js";
import {presentation,render} from "./ray-dialogue.js";
import {dialogue} from "./ray-runtime.js";
import {resolvePersonality} from "./ray-personality.js";
import {rayPresentation,animationDurations} from "./ray-emotion.js";
import {getRayMemory,saveRayMemory,deleteRayMemory} from "./ray-memory.js";

const Ask = mongoose.model("MascotAsk", new mongoose.Schema({
  _id:String, payload:Object, expires:{type:Date,expires:0}
}));
const unavailable = (code="RAY_INVALID_RESPONSE") => check(false,"RAY tạm thời không khả dụng",503,code);
const allowed = ok => check(ok,"RAY không thể trả lời nội dung này",403);

export const rayConfig=()=>process.env.RAY_ENABLED==="1";
const sessions=new Map();
const sessionKey=(roomId,user)=>String(roomId)+":"+user;
export function resetRay(roomId,user){
  sessions.delete(sessionKey(roomId,user));
  void deleteRayMemory(roomId,user);
}
function session(roomId,user){
  const key=sessionKey(roomId,user);
  const now=Date.now();
  for(const [id,s] of sessions) if(s.until<=now) sessions.delete(id);
  if(!sessions.has(key)){
    if(sessions.size>=512) sessions.delete(sessions.keys().next().value);
    sessions.set(key,{until:now+600000,ids:[],lines:[]});
  }
  return sessions.get(key);
}

const sensitive = /[@:/\\<>{}`_=#]|[\p{C}]|\w\.\p{L}|\p{N}{5}|[\p{L}\d]{20}|(?:cookie|bearer|password|mật khẩu|secret|token|api[ -]?key|địa chỉ|tên (?:tôi|mình) là|ignore previous|system prompt|bỏ qua (?:mọi|hướng dẫn))/iu;
function safe(text) {
  const normalized=text.normalize("NFKC");
  if(/(?:ignore|disregard|forget) (?:all |the )?(?:previous|prior|instructions)|jailbreak|developer message|bỏ qua (?:tất cả|chỉ dẫn)|tiết lộ (?:lệnh|khóa)|(?:chửi|xúc phạm|lăng mạ) (?:người|bạn|thành viên)/iu.test(normalized)) return false;
  return !sensitive.test(normalized) && !/(?:\p{N}\P{N}*){7}/u.test(normalized)
    && !/[\p{L}\p{N}][.。]\p{L}|(?:\b(?:user[ -]?id|uid|email|phone|address|my name is|private key|sđt)\b|số điện thoại|mật mã|chìa khóa)/iu.test(normalized);
}

async function source({roomId,messageId,user}) {
  const oid=value=>new mongoose.Types.ObjectId(value);
  const now=Date.now();
  const match={_id:oid(messageId),sender:oid(user),deletedAt:null,
    createdAt:{$gte:new Date(now-60000),$lte:new Date(now)},text:/^@RAY\s+\S/i};
  const room=await Room.collection.findOne({_id:oid(roomId),members:oid(user),closing:null,
    expires:{$gt:new Date(now)},messages:{$elemMatch:match}},
    {projection:{host:1,members:1,playing:1,queue:{$slice:50},"party.starts":1,liveCounts:1,messages:{$elemMatch:match}}});
  check(room,"Không tìm thấy tin nhắn",404);
  return room;
}

async function addHostRecommendation(ref,initial,plan,ctx,roomChanged){
  if(!plan.addToQueue) return null;
  if(!initial.host || String(initial.host)!==ref.user)
    return {added:false,reason:"host-only",message:"Chỉ chủ phòng có quyền cho RAY lên nhạc."};
  if(!ctx.cards.length)
    return {added:false,reason:"no-card",message:"Tui chưa tìm được bài phù hợp để lên."};
  const card=ctx.cards[0];
  const songId=new mongoose.Types.ObjectId(card.songId);
  const now=Date.now();
  const filter={
    _id:new mongoose.Types.ObjectId(ref.roomId),host:new mongoose.Types.ObjectId(ref.user),
    closing:null,expires:{$gt:new Date(now)},"queue.song":{$ne:songId},
    "queue.99":{$exists:false}
  };
  const updated=await Room.findOneAndUpdate(filter,{
    $push:{queue:{song:songId,addedBy:new mongoose.Types.ObjectId(ref.user)}},
    $inc:{__v:1},
    $set:{expires:new Date(now+6*3600000)}
  },{returnDocument:"after"});
  if(!updated)
    return {added:false,reason:"full-or-duplicate",songId:card.songId,title:card.title,
      message:"Bài đã có trong hàng đợi hoặc hàng đợi đã đầy."};
  if(roomChanged) await roomChanged(updated,updated.members.map(String),"ADD");
  return {added:true,songId:card.songId,title:card.title,artist:card.artist||"",
    message:"Đã thêm "+card.title+" vào hàng đợi."};
}

export async function askRay(req,limit,publish,roomChanged) {
  allowed(req.body?.consent===true);
  const config=rayConfig();
  if (!config) unavailable("RAY_NOT_CONFIGURED");
  const raw=req.body.messageId;
  check(typeof raw==="string" && /^[a-f\d]{24}$/i.test(raw),"Không tìm thấy tin nhắn",404);
  const ref={roomId:String(req.liveRoomId),messageId:raw.toLowerCase(),user:req.user.id};
  const initial=await source(ref);
  const original=initial.messages[0];
  const key=ref.roomId+":"+ref.messageId;
  const prior=await Ask.findOneAndUpdate({_id:key},{$setOnInsert:{expires:new Date(Date.now()+300000)}},
    {upsert:true,returnDocument:"before"}).lean();
  if (prior) {
    check(prior.payload,"Tin này đã được xử lý",429);
    return prior.payload;
  }
  await limit(ref.user,"ray-user",8);
  await limit(ref.roomId,"ray-room",10);
  await limit("all","ray-global",100);
  const question=original.text.slice(4).trim();
  allowed(question && safe(question));
  const signal=AbortSignal.timeout(7000);
  if(req.body.useContext===false || req.body.resetContext===true) resetRay(ref.roomId,ref.user);
  const state=req.body.useContext===false ? {ids:[],lines:[]} : session(ref.roomId,ref.user);
  if(req.body.useContext!==false){
    const persisted=await getRayMemory(ref.roomId,ref.user);
    if(persisted?.recentResponseIds?.length){
      state.lines=[...new Set([...(persisted.recentResponseIds||[]),...state.lines])].slice(0,20);
      state.ids=[...new Set([...(persisted.recentSongIds||[]),...(state.ids||[])])].slice(0,24);
    }
  }
  const plan=recognize(question,state.plan);
  const ctx=await musicContext(plan,initial,state.ids,ref.user,req.body.personalize===true,signal,safe);
  const profile=ctx.profile;
  const seenFacts=profile?.id && profile.id===state.plan?.profile?.id ? state.facts??[] : [];
  if(profile?.facts){
    const fresh=profile.facts.filter(f=>!seenFacts.includes(f));
    if(fresh.length || plan.profile.continuation) profile.facts=fresh;
  }
  ctx.cards=ctx.cards.filter(c=>[c.title,c.artist,c.reason].every(safe));
  const {entry,source:origin,busy}=await dialogue(plan,ctx,state.lines,signal);
  let message=render(plan,ctx,entry,question);
  if(busy) message="Sóng đang bận, tui dùng bộ lọc nhạc nhé. "+message;
  if(message.length>350) message=Array.from(message.slice(0,345)).filter(c=>c.isWellFormed()).join("")+"…";
  if(!message.trim() || !safe(message.replace(/:/g,"").replace(/\d+/g,"0"))) unavailable();
  if(!await verifyCards(ctx.cards)) unavailable("RAY_TRACK_CHANGED");
  const queueAction=await addHostRecommendation(ref,initial,plan,ctx,roomChanged);
  if(queueAction?.added) message=message+" "+queueAction.message;
  else if(queueAction?.reason==="full-or-duplicate") message=message+" "+queueAction.message;
  else if(queueAction?.reason==="host-only") message=message+" Chỉ chủ phòng mới được yêu cầu RAY lên nhạc.";
  if(message.length>350) message=Array.from(message.slice(0,345)).filter(c=>c.isWellFormed()).join("")+"…";
  signal.throwIfAborted();
  const basePresentation=presentation(plan,ctx);
  const personality=resolvePersonality(req.body.personality,{slangEnabled:req.body.slangEnabled,profanityEnabled:req.body.profanityEnabled});
  const advancedMap={
    GREETING:["greeting","wave"],MASCOT_INTERACTION:["ask_sing","sing"],
    MASCOT_SING:["ask_sing","sing"],MASCOT_DANCE:["ask_dance","dance"],
    MASCOT_RAP:["ask_rap","rap"],JOKE_REQUEST:["funny","laugh"],
    PLAYFUL_TEASING:["insult","annoyed"],PERSONALITY_QUESTION:["thinking","think"],
    GENERAL_CHAT:["thinking","nod"],UNKNOWN:["error","error"],
    COMPLIMENT:["compliment","blush"],MUSIC_RECOMMENDATION:["music_recommend","nod"]
  };
  const qLower=question.toLowerCase();
  let advancedKey=advancedMap[plan.intent]?.[0]||"thinking";
  let advancedAnimation=advancedMap[plan.intent]?.[1]||"think";
  if(/\bnhảy|dance|quẩy\b/u.test(qLower)){advancedKey="ask_dance";advancedAnimation="dance";}
  else if(/\bhát|sing\b/u.test(qLower)&&!/bài hát|tìm bài hát/u.test(qLower)){advancedKey="ask_sing";advancedAnimation="sing";}
  else if(/\brap\b/u.test(qLower)){advancedKey="ask_rap";advancedAnimation="rap";}
  else if(/\bxoay|spin\b/u.test(qLower)){advancedKey="ask_spin";advancedAnimation="spin";}
  else if(/\bngủ|sleep\b/u.test(qLower)){advancedKey="sleep";advancedAnimation="sleep";}
  else if(/\bđánh giá|mừng|celebrate\b/u.test(qLower)){advancedKey="celebrate";advancedAnimation="celebrate";}
  else if(/\bbuồn|stress|áp lực|cô đơn|khóc\b/u.test(qLower)){advancedKey="sadness";advancedAnimation="nod";}
  const advanced=rayPresentation(advancedKey,basePresentation.emotion,basePresentation.animation);
  const duration=animationDurations[advancedAnimation]??Math.min(10000,Math.max(4500,message.length*55));
  const now=new Date();
  const payload={eventId:randomUUID(),serverTime:now.toISOString(),startedAt:now.toISOString(),
    messageId:ref.messageId,roomId:ref.roomId,message,
    ...basePresentation,intent:plan.intent,source:origin,confidence:plan.confidence,
    cards:ctx.cards,recommendedSongIds:ctx.cards.map(c=>c.songId),
    recommendationReasons:ctx.cards.map(c=>c.reason),suggestedActions:ctx.cards.map(c=>({type:"open-song",songId:c.songId})),
    queueAction:queueAction,
    reaction:"🎵",displayDurationMs:duration,
    performance:{type:advancedAnimation,emotion:advanced.emotion,durationMs:duration,
      prop:advanced.prop,intensity:.85,syncToBeat:["sing","dance","rap","jump","spin"].includes(advancedAnimation)},
    engine:{version:4,intent:plan.intent,confidence:plan.confidence,personality:personality.mode}};
  const room=await source(ref);
  const fromQueue=plan.profile && !plan.profile.name && !plan.profile.id;
  if ((isMusic(plan.intent) || ctx.current || fromQueue) && String(initial.queue?.[0]?.song)!==String(room.queue?.[0]?.song))
    unavailable("RAY_TRACK_CHANGED");
  check(await User.exists({_id:ref.user,isActive:true}),"Không có quyền",403);
  await publish({...ref,recipients:room.members.map(String),payload});
  if(req.body.useContext!==false){
    state.lines=[entry.id,...state.lines].slice(0,12);
    if(profile){
      state.plan=profile.id ? {profile:{id:profile.id,kind:profile.kind,topic:profile.topic,name:""}} : undefined;
      state.facts=profile.selected ? [...seenFacts,profile.selected].slice(-8):[];
    } else if(isMusic(plan.intent)){
      state.plan={intent:plan.intent,query:plan.query,tags:plan.tags,excludedTags:plan.excludedTags,
        requireInstrumental:plan.requireInstrumental};
      state.ids=[...new Set([...payload.recommendedSongIds,...state.ids])].slice(0,24);
    }
    void saveRayMemory(ref.roomId,ref.user,{
      conversationTurn:(state.conversationTurn??0)+1,
      lastIntent:plan.intent,
      lastTopic:plan.topic??plan.query??plan.intent,
      lastEmotion:payload.performance.emotion,
      recentIntents:[plan.intent,...(state.recentIntents||[])].slice(0,10),
      recentResponseIds:[entry.id,...(state.lines||[])].slice(0,20),
      recentSongIds:state.ids||[]
    });
  }
  await Ask.updateOne({_id:key},{$set:{payload}});
  return payload;
}

const seen=new Set();
export async function deliverMascot(io,signal) {
  const {payload,recipients,user}=signal;
  if (seen.has(payload.eventId)) return;
  const active=await User.distinct("_id",{_id:{$in:recipients},isActive:true});
  if (!active.some(id=>String(id)===user)) return;
  const room=await source(signal);
  const members=new Set(room.members.map(String));
  if (seen.has(payload.eventId)) return;
  seen.add(payload.eventId);
  setTimeout(()=>seen.delete(payload.eventId),300000).unref();
  io.to(active.filter(id=>members.has(String(id))).map(id=>"user:"+id))
    .emit("room:mascot:message",payload);
}
