import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { unlink } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { analyzeSongAudio, ffmpegPath } from "./song-waveform.service.js";
import Song, { playable } from "../model/song.model.js";
import { availableTracks } from "./availability.service.js";

const run = promisify(execFile);
export const rates = { DATA_SAVER:64, STANDARD:128, HIGH:256 };
export async function encodeLocal(original,quality) {
  if (!Object.hasOwn(rates,quality) || !playable.audioFile.test(original) || !original.startsWith("/uploads/songs/"))
    throw new Error("Invalid input");
  const audioFile = "/uploads/songs/"+randomUUID()+".mp3";
  const local = url => fileURLToPath(new URL(".."+url,import.meta.url));
  const path = local(audioFile);
  const bitrateKbps = rates[quality];
  try {
    await run(ffmpegPath(),["-nostdin","-n","-loglevel","error","-protocol_whitelist","file",
      "-i",local(original),"-map","0:a:0","-map_metadata","-1","-vn","-ac","2","-ar","44100",
      "-c:a","libmp3lame","-b:a",bitrateKbps+"k",path],{timeout:180000,windowsHide:true});
    const {analysis} = await analyzeSongAudio(path);
    return {original,audioFile,quality,bitrateKbps,analysis};
  } catch (err) {
    await unlink(path).catch(()=>{});
    throw err;
  }
}

export async function sources(song) {
  const original = {quality:"ORIGINAL",audioFile:song.audioFile,analysis:song.analysis,
    bitrateKbps:song.analysis?.bitrateKbps,format:song.format};
  const variants = (song.variants || []).filter(v=>v.original===song.audioFile)
    .map(v=>({quality:v.quality,audioFile:v.audioFile,format:"mp3",bitrateKbps:v.bitrateKbps,analysis:v.analysis}));
  return availableTracks([original,...variants]);
}

function measured(a) {
  return Number.isFinite(a?.integratedLufs) && Number.isFinite(a?.truePeakDbtp);
}
export async function normalization(song, source, requested) {
  if (requested==="OFF" || !measured(source.analysis)) return {mode:"OFF",gainDb:0};
  let {integratedLufs,truePeakDbtp} = source.analysis;
  let mode = "TRACK";
  if (requested==="ALBUM" && song.albumId && source.quality==="ORIGINAL") {
    const rows = await Song.find({...playable,albumId:song.albumId})
      .select("durationSeconds analysis").limit(501).lean();
    if (rows.length && rows.length<=500 && rows.every(s=>measured(s.analysis) && s.durationSeconds>0)) {
      const total = rows.reduce((sum,s)=>sum+s.durationSeconds,0);
      const power = rows.reduce((sum,s)=>sum+s.durationSeconds*10**(s.analysis.integratedLufs/10),0);
      integratedLufs = 10*Math.log10(power/total);
      truePeakDbtp = Math.max(...rows.map(s=>s.analysis.truePeakDbtp));
      mode = "ALBUM";
    }
  }
  return {mode, targetLufs:-14,gainDb:Math.floor(100*Math.min(6,-14-integratedLufs,-1-truePeakDbtp))/100};
}

export function transition(a,b,maxSeconds) {
  const consecutive = a.albumId && String(a.albumId)===String(b.albumId) &&
    (a.discNumber??1)===(b.discNumber??1) && a.trackNumber>0 && b.trackNumber===a.trackNumber+1;
  if (consecutive || !maxSeconds) return {mode:"DIRECT",overlapSeconds:0};
  const end = a.analysis?.trailingSilence, start = b.analysis?.leadingSilence;
  if (![end,start,a.durationSeconds,b.durationSeconds].every(Number.isFinite) ||
      a.durationSeconds<5 || b.durationSeconds<5) return {mode:"DIRECT",overlapSeconds:0};
  const overlap = Math.min(maxSeconds,a.durationSeconds/4,b.durationSeconds/4,2+end+start);
  return {mode:"CROSSFADE",overlapSeconds:Math.floor(overlap*100)/100,curve:"EQUAL_POWER",
    outgoingSilence:end,incomingSilence:start};
}
