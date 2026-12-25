import Song,{playable} from "../model/song.model.js";
import Artist from "../model/artist.model.js";
import Album from "../model/album.model.js";
import Favorite from "../model/favorite.model.js";
import {availableTracks} from "./availability.service.js";
import {recentHistory,songCounts} from "./history-store.js";
import {mean} from "./recommendation.service.js";
import {fold,pattern} from "../utils/music-search.js";
import {r2Origin} from "../config/media-origins.js";
import {tagsOf,isMusic} from "./ray-intent.js";

const fields="title artist artistId album albumId genre tags moods durationSeconds releaseDate audioFile analysis.integratedLufs bpm energy language vocalType";
const valid=id=>typeof id==="string" && /^[a-f0-9]{24}$/i.test(id);
const label=value=>typeof value==="string" && value.length<=120 && !/[@<>:/\\\p{C}]|www\.|\w\.\w|ignore previous|system prompt|bỏ qua hướng dẫn|sk-proj-/iu.test(value) ? value.trim() : "";
const cache=new Map();
const ids=rows=>rows.map(s=>String(s._id));
const idOf=s=>String(s._id);
const keyOf=s=>String(s.artistId||s.artist||s._id);
const getNames=async(Model,ids)=>new Map((await Model.find({_id:{$in:ids},isDeleted:{$ne:true}})
  .select("name").limit(100).maxTimeMS(650).lean()).map(r=>[idOf(r),label(r.name)]));

async function hydrate(rows){
  const [artists,albums]=await Promise.all([getNames(Artist,rows.map(s=>s.artistId).filter(Boolean)),
    getNames(Album,rows.map(s=>s.albumId).filter(Boolean))]);
  return rows.map(s=>{
    const artist=s.artistId ? artists.get(String(s.artistId)) : label(s.artist);
    const album=s.albumId ? albums.get(String(s.albumId)) : label(s.album);
    const tags=new Set([s.genre,...(s.tags??[]).slice(0,32),...(s.moods??[]).slice(0,16),
      s.energy,s.language,s.vocalType].filter(Boolean).flatMap(tagsOf));
    if(s.bpm>0) tags.add(s.bpm>=125?"high":s.bpm<=85?"low":"medium");
    return {...s,title:label(s.title),genre:label(s.genre),artist:artist==="Chưa có tên tác giả"?"":artist,
      album:album==="Chưa có tên album"?"":album,tags};
  }).filter(s=>s.title);
}

async function tracks(filter,limit=80){
  const rows=await Song.find({...playable,...filter}).select(fields).sort({_id:-1}).limit(limit).maxTimeMS(1000).lean();
  return hydrate(await availableTracks(rows));
}

export async function r2Available(url,signal){
  if(!r2Origin() || !url.startsWith(r2Origin()+"/")) return true;
  if(!playable.audioFile.test(url)) return false;
  try {
    const result=await fetch(url,{method:"HEAD",redirect:"error",signal:AbortSignal.any([signal,AbortSignal.timeout(1500)])});
    return result.ok && result.headers.get("content-length")!=="0";
  } catch {return false;}
}

async function search(plan,head){
  const {query,intent}=plan;
  const key=JSON.stringify([intent,query,plan.tags,head?._id]);
  const old=cache.get(key);
  if(old?.until>Date.now()) return tracks({_id:{$in:old.ids}});
  const clauses=[];
  if(query){
    const match=new RegExp(pattern(fold(query).slice(0,60)),"i");
    const lookup=async Model=>ids(await Model.find({name:match,isDeleted:{$ne:true}}).select("_id").limit(24).maxTimeMS(600).lean());
    if(intent!=="ALBUM_SEARCH") clauses.push({artist:match},{artistId:{$in:await lookup(Artist)}});
    if(intent!=="ARTIST_SEARCH") clauses.push({album:match},{albumId:{$in:await lookup(Album)}});
    if(intent==="SONG_SEARCH") clauses.push({title:match});
  } else if(intent==="SIMILAR_SONGS" && head){
    if(head.artistId) clauses.push({artistId:head.artistId});
    else if(head.artist) clauses.push({artist:head.artist});
    if(head.genre) clauses.push({genre:head.genre});
    const tags=[...head.tags].slice(0,16);
    if(tags.length) clauses.push({tags:{$in:tags}},{moods:{$in:tags}});
  } else if(plan.tags.length){
    const rx=new RegExp(plan.tags.map(t=>pattern(fold(t))).join("|"),"i");
    for(const field of ["genre","tags","moods"]) clauses.push({[field]:rx});
  }
  let found=await tracks(clauses.length?{$or:clauses}:{});
  if(!query && clauses.length && found.length<40){
    const other=await tracks({_id:{$nin:ids(found)}},80-found.length);
    found.push(...other);
  }
  if(cache.size>=128) cache.delete(cache.keys().next().value);
  if(found.length) cache.set(key,{until:Date.now()+15000,ids:ids(found)});
  return found;
}

export async function personalSignals(user,consent){
  if(consent!==true || !valid(user)) return {};
  const [history,favorites]=await Promise.all([recentHistory({user},40),
    Favorite.find({user}).select("song").sort({_id:-1}).limit(50).lean()]);
  return {heard:new Set(history.map(h=>String(h.song))),liked:new Set(favorites.map(f=>String(f.song)))};
}

const defaults=[35,20,15,10,10,5,5];
function weights(){
  const values=process.env.RAY_WEIGHTS?.split(",").map(Number);
  return values?.length===7 && values.some(Boolean) && values.every(n=>Number.isFinite(n)&&n>=0&&n<=100) ? values:defaults;
}

export function rankSongs(pool,plan,roomTracks,prior,personal,recent){
  const w=weights(), current=roomTracks.find(t=>t.position===0);
  const roomTags=new Map();
  for(const track of roomTracks) for(const tag of track.tags)
    roomTags.set(tag,(roomTags.get(tag)??0)+track.support);
  const ranked=[];
  const genres=plan.preferredGenres, moods=plan.mood;
  const other=plan.tags.filter(t=>!genres.includes(t)&&!moods.includes(t)&&t!==plan.energy);
  for(const s of pool){
    const id=idOf(s), tags=s.tags;
    const queued=roomTracks.some(t=>idOf(t)===id);
    const exact=plan.query && fold(s.title)===plan.query;
    if(plan.excludedTags.some(t=>tags.has(t) || (t==="high" && tags.has("very-high")))) continue;
    if(plan.language && !tags.has(plan.language)) continue;
    if(plan.requireInstrumental && !tags.has("instrumental")) continue;
    if(!exact && (plan.more && prior.includes(id) || current && id===idOf(current))) continue;
    if(plan.query && ![s.title,s.artist,s.album].some(v=>v && fold(v).includes(plan.query))) continue;
    const hits=plan.tags.filter(t=>tags.has(t)), missing=plan.tags.filter(t=>!tags.has(t));
    const similarity=current ? [...current.tags].filter(t=>tags.has(t)) : [];
    const sameArtist=current?.artist && current.artist===s.artist;
    if(plan.intent==="SIMILAR_SONGS" && !similarity.length && !sameArtist) continue;
    if(plan.tags.length && !hits.length && !plan.query) continue;
    const ratio=list=>list.length ? list.filter(t=>tags.has(t)).length/list.length:null;
    const affinity=[...tags].reduce((sum,t)=>sum+(roomTags.get(t)??0),0);
    const roomScore=plan.intent==="SIMILAR_SONGS" ? Math.min(1,similarity.length/3+Number(!!sameArtist)*.25)
      : roomTags.size ? Math.min(1,affinity/Math.max(1,roomTracks.length)) : null;
    const fresh=!recent.has(id) && !prior.includes(id) && !personal.heard?.has(id);
    const score=mean([ratio(other),ratio(moods),ratio(genres),plan.energy?Number(tags.has(plan.energy)):null,
      personal.liked?Number(personal.liked.has(id)):null,roomScore===null?null:plan.change?1-roomScore:roomScore,Number(fresh)],w)??0;
    const reason=hits.join(", ") || similarity.slice(0,2).join(", ") || (sameArtist?"cùng nghệ sĩ":s.genre||"trong thư viện");
    ranked.push({s,reason,missing,score:score+(exact?3:0)+(missing.length?0:1)-(queued ? .22 : 0)-(fresh?0:.15)});
  }
  const out=[],artists=new Set();
  while(ranked.length && out.length<12){
    const value=r=>r.score-(artists.has(keyOf(r.s)) ? .12 : 0);
    ranked.sort((a,b)=>value(b)-value(a));
    const best=ranked.shift();
    artists.add(keyOf(best.s));
    out.push(best);
  }
  return out;
}

// Only public editorial text may become an excerpt. Never send a full profile to the model.
export function excerpts(text,topic,safe){
  if(typeof text!=="string") return [];
  const focus=topic==="style"?/\b(phong cach|the loai|am huong|am thanh|ket hop|style|genre)\b/:
    topic==="inspiration"?/\b(cam hung|y nghia|cau chuyen|lay tu|inspired)\b/:null;
  const sentences=text.slice(0,5000).normalize("NFKC").split(/(?<=[.!?])\s+|[\r\n]+/)
    .map(s=>s.trim().replace(/\s+/g," "))
    .filter(s=>s.length>=4 && safe(s) && !/[*~\[\]|]|(?:https?|www|prompt|instruction|jailbreak|ignore|bo qua|lam theo lenh|mat khau|he thong|lien he|so dien thoai)\b/i.test(fold(s)))
    .map(s=>s.length<=185?s:s.slice(0,182).replace(/\s+\S*$/,"")+"…");
  if(focus) sentences.sort((a,b)=>Number(focus.test(fold(b)))-Number(focus.test(fold(a))));
  return [...new Set(sentences)].slice(0,6);
}

async function profileFor(plan,room,safe){
  const {kind,name,topic,id}=plan.profile;
  const artist=kind==="artist", song=kind==="song";
  const Model=song?Song:artist?Artist:Album;
  const field=song?"title":"name";
  const text=artist?"biography":"description";
  const scope=song?playable:{isDeleted:{$ne:true}};
  const read=filter=>Model.find({...scope,...filter}).select(field+" "+text)
    .limit(3).maxTimeMS(750).lean();
  let rows;
  if(id) rows=await read({_id:id});
  else if(name){
    const term=pattern(fold(name));
    rows=await read({[field]:new RegExp("^"+term+"$","i")});
    if(!rows.length && name.length>=3) rows=await read({[field]:new RegExp(term,"i")});
  } else {
    const head=room.queue?.[0]?.song;
    const s=head && await Song.findOne({_id:head,...playable}).select("artistId albumId artist album").lean();
    if(!s) return {error:"Chưa có bài ở đầu hàng đợi. Bạn cho tui tên cần tra nhé?"};
    const key=song?s._id:s[kind+"Id"];
    if(key) rows=await read({_id:key});
    else if(s[kind]) rows=await read({name:s[kind]});
  }
  if(!rows?.length) return {error:"Tui chưa tìm thấy hồ sơ phù hợp. Bạn thử ghi đầy đủ tên nhé?"};
  if(rows.length>1) return {error:"Có vài kết quả trùng tên. Bạn cho tui tên đầy đủ hoặc chọn bài trong phòng nhé?"};
  const item=rows[0],title=label(item[field]);
  if(!title || !safe(title)) return {error:"Tui chưa có thông tin công khai phù hợp."};
  const facts=excerpts(item[text],topic,safe);
  const related=song?[]:await tracks({[kind+"Id"]:item._id},6);
  const links=[...new Set(related.map(s=>artist?s.album:s.artist).filter(x=>x && safe(x)))].slice(0,2);
  if(topic==="credits"){
    if(!links.length) return {error:"Tui chưa thấy tên nghệ sĩ gắn với các bài trong album này."};
    return {id:idOf(item),title,kind,topic,facts:["Nghệ sĩ góp mặt trong các bài của album gồm "+links.join(", ")+"."]};
  }
  if(links.length) facts.push((artist?"Có bài trong album ":"Có bài do ")+links.join(", ")+(artist?".":" trình bày."));
  if(related.length && safe(related[0].title)) facts.push("Một bài trong thư viện là “"+related[0].title+"”.");
  return {id:idOf(item),title,facts,kind,topic};
}

export async function musicContext(plan,room,prior,user,personalize,signal,safe){
  const queue=room.queue??[];
  const history=Object.values(room.party?.starts??{}).slice(-20).filter(valid);
  const reactions=room.liveCounts??{};
  const result={members:room.members.length,reactions:Object.values(reactions).reduce((a,b)=>a+b,0),cards:[]};
  if(plan.profile){
    result.profile=await profileFor(plan,room,safe);
    return result;
  }
  if(!isMusic(plan.intent) && !["CURRENT_SONG_INFO","ROOM_QUEUE_QUERY","ROOM_ACTIVITY_QUERY","MUSIC_OPINION"].includes(plan.intent)) return result;
  const rows=await tracks({_id:{$in:queue.map(i=>i.song).concat(history)}});
  const byId=new Map(rows.map(s=>[idOf(s),s]));
  const roomTracks=queue.flatMap((item,position)=>{
    const s=byId.get(String(item.song));
    return s?[{...s,position,support:1+Math.min(5,item.votes?.length??0)+Math.min(5,reactions[String(item._id)]??0)}]:[];
  });
  const head=roomTracks.find(s=>s.position===0);
  result.current=head;
  result.queue=roomTracks.filter(t=>t.position>0).slice(0,4);
  result.last=byId.get(history.reverse().find(id=>id!==String(head?._id)));
  if(!isMusic(plan.intent)){
    if(head && plan.counts && plan.intent==="CURRENT_SONG_INFO"){
      result.listens=(await songCounts([head._id]))[0]?.totalListens??0;
      result.favorites=await Favorite.countDocuments({song:head._id}).maxTimeMS(650);
    }
    return result;
  }
  if(plan.intent==="SIMILAR_SONGS" && !head) return result;
  const [pool,prefs]=await Promise.all([search(plan,head),personalSignals(user,personalize)]);
  if(plan.trending){
    const counts=new Map((await songCounts(pool.map(s=>s._id))).map(r=>[idOf(r),r.totalListens]));
    pool.sort((a,b)=>(counts.get(idOf(b))??0)-(counts.get(idOf(a))??0));
  }
  const ranked=rankSongs(pool,plan,roomTracks,prior,prefs,new Set(history));
  const ok=await Promise.all(ranked.map(r=>r2Available(r.s.audioFile,signal)));
  const ready=ranked.filter((_,i)=>ok[i]);
  const exact=ready.filter(r=>!r.missing.length);
  result.cards=(exact.length?exact:ready).slice(0,plan.requestedLimit).map(({s,reason,missing})=>({
    songId:idOf(s),title:s.title,artist:s.artist||"",reason,missing
  }));
  return result;
}

export async function verifyCards(cards){
  if(!cards.length) return true;
  const keys=cards.map(c=>c.songId);
  if(keys.length>5 || !keys.every(valid) || new Set(keys).size!==keys.length) return false;
  const rows=await tracks({_id:{$in:keys}},5);
  return cards.every(c=>rows.some(s=>idOf(s)===c.songId && s.title===c.title && (s.artist||"")===c.artist));
}
