import Song, {playable} from "../model/song.model.js";
import Artist from "../model/artist.model.js";
import {availableTracks} from "./availability.service.js";
import {fold,pattern} from "../utils/music-search.js";

const recommend=/\b(goi y|de xuat|tim|tuong tu|nghe gi|nghe bai|bai tiep|recommend\w*|suggest\w*|find|similar|what to play|play next)\b/;
const current=/\b(bai nay|bai gi|bai nao|bai hat nay|dang (nghe|phat)|ai hat|cua ai|ca si nao|nhac nay|nhac gi|this (song|track)|playing|current (song|track)|who sings)\b/;
const filler=new Set("ray goi y de xuat tim cho minh toi mot vai bai hat ban nhac nao hay nghe gi tiep theo nhe di voi thu tuong tu nay cua the loai ca si duoc khong recommend recommendations suggest find me a some good song songs music track tracks by like this similar to what should we play next please".split(" "));

async function tracks(filter,limit) {
  const rows=await Song.find({...playable,...filter}).select("title artist artistId genre audioFile")
    .sort({_id:-1}).limit(limit).maxTimeMS(900).lean();
  const available=await availableTracks(rows);
  const ids=available.map(s=>s.artistId).filter(Boolean);
  const artists=ids.length ? await Artist.find({_id:{$in:ids},isDeleted:{$ne:true}})
    .select("name").maxTimeMS(500).lean() : [];
  const names=new Map(artists.map(a=>[String(a._id),a.name]));
  return available.map(s=>({...s,artist:s.artistId ? names.get(String(s.artistId)) : s.artist}));
}

export async function musicContext(question,room,safe) {
  const q=fold(question);
  const suggest=recommend.test(q);
  if (!suggest && !current.test(q)) return {};
  const clean=value=>value && value.length<=100 && safe(value) && !/[*~\[\]|"“”]/.test(value)
    && value!=="Chưa có tên tác giả" ? value : undefined;
  const metadata=s=>({title:clean(s.title),artist:clean(s.artist),genre:clean(s.genre)});
  const words=[...new Set(q.split(" ").filter(w=>w.length>=2 && !filler.has(w)))].slice(0,5);
  const useHead=!suggest || !words.length || current.test(q) || /\b(tuong tu|similar)\b/.test(q);
  const song=room.queue?.[0]?.song;
  const [head]=useHead && song ? await tracks({_id:song},1) : [];
  const context=useHead ? {current:head ? metadata(head) : null,playing:Boolean(head && room.playing)} : {};
  if (!suggest) return context;

  const conditions=[];
  if (words.length) {
    const match=new RegExp(words.map(pattern).join("|"),"i");
    const artists=await Artist.find({name:match,isDeleted:{$ne:true}}).select("_id").limit(30).maxTimeMS(500).lean();
    conditions.push({title:match},{genre:match},{artist:match},{artistId:{$in:artists.map(a=>a._id)}});
  } else if (head) {
    if (head.genre) conditions.push({genre:head.genre});
    if (head.artistId) conditions.push({artistId:head.artistId});
    else if (clean(head.artist)) conditions.push({artist:head.artist});
  }
  const pool=await tracks({...(useHead && song && {_id:{$ne:song}}),...(conditions.length && {$or:conditions})},40);
  const ranked=pool.map(metadata).filter(s=>s.title).map(item=>{
    const text=fold(Object.values(item).join(" "));
    const hits=words.filter(w=>text.includes(w)).length;
    const score=hits*10 + (item.genre && item.genre===context.current?.genre ? 2:0)
      + (item.artist && item.artist===context.current?.artist ? 1:0);
    return {item,score};
  }).filter(r=>!words.length || r.score>=10).sort((a,b)=>b.score-a.score);
  context.candidates=ranked.slice(0,5).map(r=>r.item);
  return context;
}

export function presentation(context) {
  if (context.candidates) return {emotion:"VIBING",animation:"nod"};
  if ("current" in context) return {emotion:"TALKING",animation:"talk"};
  return {emotion:"HAPPY",animation:"wave"};
}
