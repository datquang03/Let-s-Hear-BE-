import { Router } from "express";
import { privateApi } from "../middlewares/playback.middleware.js";
import Song, { playable } from "../model/song.model.js";
import { check, errors, id } from "./social-utils.js";
import { normalization, rates, sources, transition } from "../service/audio-quality.service.js";
import { availableTracks } from "../service/availability.service.js";

const router = Router();
const missing = "Không có nguồn phát hợp lệ";
router.get("/:id/playback-source",privateApi,async(req,res)=>{
  const {quality="ORIGINAL",normalization:mode="TRACK"} = req.query;
  check(Object.keys(req.query).every(k=>["quality","normalization"].includes(k)));
  check(["ORIGINAL",...Object.keys(rates)].includes(quality) && ["TRACK","ALBUM","OFF"].includes(mode));
  const song = await Song.findOne({_id:id(req.params.id),...playable})
    .select("audioFile format durationSeconds analysis albumId +variants").lean();
  check(song,missing,404);
  const options = await sources(song);
  check(options.length,missing,404);
  const selected = options.find(s=>s.quality===quality) ?? options[0];
  res.json({data:{songId:song._id,...selected,durationSeconds:song.durationSeconds,
    availableQualities:options.map(s=>s.quality),normalization:await normalization(song,selected,mode)}});
});
router.post("/me/transition",privateApi,async(req,res)=>{
  const {fromSongId,toSongId,maxSeconds=6} = req.body;
  check(!Object.keys(req.query).length && Number.isFinite(maxSeconds) && maxSeconds>=0 && maxSeconds<=12);
  const ids = [id(fromSongId),id(toSongId)];
  const tracks = await availableTracks(await Song.find({...playable,_id:{$in:ids}})
    .select("audioFile durationSeconds analysis albumId discNumber trackNumber").lean());
  const [a,b] = ids.map(k=>tracks.find(s=>s._id.equals(k)));
  check(a && b,missing,404);
  res.json({data:transition(a,b,a._id.equals(b._id)?0:maxSeconds)});
});
router.use(errors);
export default router;
