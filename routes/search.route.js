import { Router } from "express";
import { privateApi } from "../middlewares/playback.middleware.js";
import { Search } from "../model/v3.model.js";
import Song, { playable } from "../model/song.model.js";
import Artist from "../model/artist.model.js";
import Album from "../model/album.model.js";
import Playlist from "../model/playlist.model.js";
import Favorite from "../model/favorite.model.js";
import History from "../model/listeningHistory.model.js";
import { enrichTracks } from "../service/playable-song.service.js";
import { availableTracks } from "../service/availability.service.js";
import { check, errors, id } from "./social-utils.js";

const router = Router();
router.use(privateApi);
const fold = s => s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replaceAll("đ","d")
  .replace(/[^\p{L}\p{N}]+/gu," ").trim();
const groups = ["aàáảãạăằắẳẵặâầấẩẫậ","eèéẻẽẹêềếểễệ","iìíỉĩị","oòóỏõọôồốổỗộơờớởỡợ",
  "uùúủũụưừứửữự","yỳýỷỹỵ","dđ"];
// Input has already been reduced to letters, numbers and spaces.
function pattern(text) {
  return [...text].map(c => {
    const variants = groups.find(g => g[0] === c);
    return variants ? "[" + variants + "]" : c === " " ? "[^\\p{L}\\p{N}]{1,8}" : c;
  }).join("");
}
function term(value) {
  check(typeof value === "string" && value.length <= 80 && fold(value));
  return fold(value);
}
function options(req, query = false) {
  const allowed = query ? ["q","limit"] : ["limit"];
  check(Object.keys(req.query).every(k => allowed.includes(k)));
  const raw = req.query.limit ?? "10";
  check(typeof raw === "string" && /^([1-9]|1[0-9]|20)$/.test(raw));
  return Number(raw);
}

function score(text, q) {
  if (!text) return 0;
  const key = fold(text);
  if (key === q) return 100;
  if (key.startsWith(q)) return 85;
  if (key.includes(q)) return 70;
  if (q.length < 4) return 0;
  // Single insertion, deletion, substitution or adjacent transposition.
  for (const word of [key, ...key.split(" ")]) {
    if (Math.abs(word.length - q.length) > 1) continue;
    let i = 0;
    while (i < q.length && word[i] === q[i]) i++;
    if (word.slice(i + Number(word.length >= q.length)) === q.slice(i + Number(q.length >= word.length))) return 45;
    if (word[i] === q[i+1] && word[i+1] === q[i] && word.slice(i+2) === q.slice(i+2)) return 45;
  }
  return 0;
}

async function search(req,res,suggest) {
  const user = req.user.id;
  const limit = options(req,true);
  const q = term(req.query.q);
  const exact = new RegExp(pattern(q),"i");
  const fuzzy = !suggest && q.length >= 4;
  const length = Math.max(1,Math.floor(q.length / 3));
  const fragment = fuzzy && new RegExp([q.slice(0,length),q.slice(-length)].map(pattern).join("|"),"i");
  const active = { isDeleted: { $ne:true } };
  const byName = async (Model, filter, select) => {
    const get = name => Model.find({ ...filter,name }).select("name " + select).sort({_id:1}).limit(80).maxTimeMS(1500).lean();
    const rows = await get(exact);
    if (fuzzy && rows.length < limit) rows.push(...await get(fragment));
    return [...new Map(rows.map(r => [String(r._id),r])).values()]
      .filter(r => score(r.name,q)).sort((a,b) => score(b.name,q)-score(a.name,q)).slice(0,limit);
  };
  const [artists, albums, playlists] = await Promise.all([
    byName(Artist,active,"avatar"), byName(Album,active,"coverImage"),
    byName(Playlist,{ $or:[{owner:user},{isPublic:true}] },"coverImage isPublic"),
  ]);
  const get = conditions => Song.find({ ...playable, $or:conditions }).select(
    "title artist artistId album albumId genre moods tags audioFile duration durationSeconds coverImage")
    .sort({_id:1}).limit(120).maxTimeMS(2000).lean();
  const titles = await get([{title:exact}]);
  const songs = [...titles,...await get(["artist","album","genre","moods","tags"].map(k=>({[k]:exact})).concat(
    [{artistId:{$in:artists.map(r=>r._id)}},{albumId:{$in:albums.map(r=>r._id)}}]))];
  if (fuzzy && songs.length < limit) songs.push(...await get([{title:fragment}]));
  const lyrics = !suggest ? await get([{lyrics:exact}]) : [];
  const lyricIds = new Set(lyrics.map(r => String(r._id)));
  const pool = [...new Map([...songs,...lyrics].map(r=>[String(r._id),r])).values()];
  const ids = pool.map(r=>r._id);
  const [tracks, liked, recent] = await Promise.all([
    enrichTracks(await availableTracks(pool,{candidates:true})),
    Favorite.distinct("song",{user,song:{$in:ids}}),
    History.find({user}).sort({listenedAt:-1}).limit(100).select("song").lean(),
  ]);
  const favorites = new Set(liked.map(String)), heard = new Set(recent.map(h=>String(h.song)));
  const ranked = tracks.map(song=>{
    const k = String(song._id);
    const match = Math.max(score(song.title,q), ...[song.artist,song.album,song.genre,...(song.moods??[]),...(song.tags??[])]
      .map(text => score(text,q)*0.8), lyricIds.has(k) ? 30 : 0);
    return { song, match, points: match + 5*favorites.has(k) + 2*heard.has(k) };
  }).filter(r=>r.match).sort((a,b)=>b.points-a.points || String(a.song._id).localeCompare(String(b.song._id)));
  const top = await availableTracks(ranked.slice(0,limit).map(r=>r.song));
  res.json({ data: { songs: suggest ? top.map(({_id,title,artist,coverImage})=>({_id,title,artist,coverImage})) : top,
    artists, albums, playlists } });
}
router.get("/",(req,res)=>search(req,res,false));
router.get("/suggestions",(req,res)=>search(req,res,true));
router.get("/trending",async(req,res)=>{
  const limit = options(req);
  const popular = await Search.aggregate([
    { $match:{updatedAt:{$gte:new Date(Date.now()-7*86400000)}} },
    { $group:{_id:"$key", count:{$sum:1}} }, { $match:{count:{$gte:3}} },
    { $sort:{count:-1,_id:1} }, { $limit:40 },
  ]).option({maxTimeMS:2000});
  // Only return catalog titles, never another account's raw search.
  const terms = popular.map(r=>new RegExp("^"+pattern(r._id)+"$","i"));
  const matches = terms.length ? await Song.find({...playable,title:{$in:terms}}).select("title")
    .limit(200).maxTimeMS(1500).lean() : [];
  const titles = new Map(matches.map(s=>[fold(s.title),s.title]));
  res.json({ data:popular.map(r=>titles.get(r._id)).filter(Boolean).slice(0,limit) });
});
router.get("/history",async(req,res)=>{
  const data = await Search.find({user:req.user.id,expires:{$gt:new Date()}}).sort({updatedAt:-1})
    .limit(options(req)).select("text updatedAt").lean();
  res.json({data});
});
router.post("/history",async(req,res)=>{
  check(!Object.keys(req.query).length);
  const key = term(req.body.q);
  await Search.updateOne({user:req.user.id,key},{ $set:{text:req.body.q.trim(),expires:new Date(Date.now()+90*86400000)} },
    {upsert:true});
  res.sendStatus(204);
});
router.delete(["/history","/history/:entry"],async(req,res)=>{
  check(!Object.keys(req.query).length);
  await Search.deleteMany({user:req.user.id,...(req.params.entry && {_id:id(req.params.entry)})});
  res.sendStatus(204);
});
router.use(errors);
export default router;
