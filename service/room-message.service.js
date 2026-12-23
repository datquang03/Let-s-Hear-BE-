import Song, { playable } from "../model/song.model.js";
import User from "../model/user.model.js";
import { enrichTracks } from "./playable-song.service.js";
import { availableTracks } from "./availability.service.js";
import { check, id } from "../routes/social-utils.js";

export const momentToleranceMs = 5000;

export function socialFields(body, text) {
  const {moment, mentions = []} = body;
  const input = {};
  if (moment != null) {
    check(Number.isSafeInteger(moment.positionMs) && moment.positionMs >= 0,
      "Mốc thời gian không hợp lệ", 400, "INVALID_MOMENT");
    input.moment = {queueItemId:id(moment.queueItemId), positionMs:moment.positionMs};
  }
  check(Array.isArray(mentions) && mentions.length <= 100, "Danh sách nhắc tên không hợp lệ",400,"INVALID_MENTIONS");
  input.mentions = mentions.map(entry=>{
    const {start,end,userId} = entry ?? {};
    check(Number.isSafeInteger(start) && Number.isSafeInteger(end) && start>=0 && start<end &&
      end<=text.length && text[start]==="@", "Vị trí nhắc tên không hợp lệ",400,"INVALID_MENTIONS");
    return {userId:id(userId),start,end};
  }).sort((a,b)=>a.start-b.start);
  check(input.mentions.every((m,i,list)=>!i || m.start>=list[i-1].end) &&
    new Set(input.mentions.map(m=>String(m.userId))).size<=5,
    "Tối đa 5 thành viên, các vùng nhắc tên không được trùng",400,"INVALID_MENTIONS");
  return input;
}

export function sameSocialFields(prior,input) {
  const a=prior.moment, b=input.moment;
  const mentions=prior.mentions ?? [];
  return String(a?.queueItemId)===String(b?.queueItemId) && a?.positionMs===b?.positionMs &&
    mentions.length===input.mentions.length && mentions.every((m,i)=>{
      const other=input.mentions[i];
      return String(m.userId)===String(other.userId) && m.start===other.start && m.end===other.end;
    });
}

async function resolveNames(room, input) {
  if (!input.mentions.length) return [];
  const requested=new Set(input.mentions.map(m=>String(m.userId)));
  const ids=room.members.filter(uid=>requested.has(String(uid)));
  const users=await User.find({_id:{$in:ids},isActive:true}).select("username").lean();
  const names=new Map(users.map(u=>[String(u._id),u.username]));
  return input.mentions.map(({userId,start,end})=>{
    const username=names.get(String(userId));
    const value=input.text.slice(start,end);
    const left=input.text.slice(0,start), right=input.text.slice(end);
    const standalone=!/[\p{L}\p{N}\p{M}_@]$/u.test(left) && !/^[\p{L}\p{N}\p{M}_-]|^\.[\p{L}\p{N}]/u.test(right);
    check(username && standalone && (value==="@"+username || value==="@{"+username+"}"),
      "Tên nhắc phải khớp thành viên hiện tại",400,"INVALID_MENTIONS");
    return {userId,start,end,username};
  });
}

function publicCover(value) {
  if (typeof value!=="string") return null;
  if (/^\/uploads\/covers\/[\w-]+\.(png|webp|jpe?g|gif)$/i.test(value)) return value;
  const url=URL.parse(value);
  if (!url || url.protocol!=="https:" || url.username || url.password || url.search || url.hash ||
      !/\.(png|webp|jpe?g|gif)$/i.test(url.pathname)) return null;
  return url.href;
}

export async function resolveSocialFields(room,input,filter) {
  const result={};
  if (input.moment || input.mentions.length) filter.__v = room.__v ?? {$in:[null,0]};
  if (input.moment) {
    const {queueItemId,positionMs}=input.moment;
    const item=room.queue?.[0];
    check(item && queueItemId.equals(item._id),"Bài đang phát đã đổi",409,"MOMENT_TRACK_CHANGED");
    filter["queue.0._id"]=queueItemId;
    const track=await Song.findOne({_id:item.song,...playable})
      .select("title artist artistId albumId coverImage durationSeconds audioFile").lean();
    check(track && Number.isFinite(track.durationSeconds) && track.durationSeconds>0 &&
      (await availableTracks([track])).length,"Thiếu dữ liệu bài hát",409,"MOMENT_UNAVAILABLE");
    const [song]=await enrichTracks([track]);
    const durationMs=Math.floor(track.durationSeconds*1000);
    check(positionMs<=durationMs,"Mốc vượt thời lượng bài",400,"INVALID_MOMENT");
    const elapsed=room.playing ? Math.max(0,Date.now()-room.anchor.getTime()) : 0;
    const clock=Math.min(durationMs,room.position*1000+elapsed);
    check(Math.abs(clock-positionMs)<=momentToleranceMs,"Mốc lệch đồng hồ phòng",409,"MOMENT_OUT_OF_SYNC");
    result.moment={queueItemId,positionMs,songId:item.song,title:song.title,artist:song.artist,
      coverImage:publicCover(song.coverImage) ?? publicCover(song.albumDetails?.coverImage)};
  }
  if (input.mentions.length) result.mentions=await resolveNames(room,input);
  return result;
}
