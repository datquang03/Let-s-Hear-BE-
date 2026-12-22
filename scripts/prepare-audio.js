import "dotenv/config";
import mongoose from "mongoose";
import Song, { playable } from "../model/song.model.js";
import { analyzeStoredSongAudio } from "../service/song-blob.service.js";
import { encodeLocal, rates } from "../service/audio-quality.service.js";
import { availableTracks } from "../service/availability.service.js";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const target = args.find(v=>v.startsWith("--id="))?.slice(5);
if (args.some(v=>v!=="--apply" && v!=="--id="+target) ||
    (target!==undefined && !mongoose.isObjectIdOrHexString(target))) throw new Error("Invalid arguments");
try {
  await mongoose.connect(process.env.MONGO_URI || process.env.MONGODB_URI,{autoIndex:false,autoCreate:false});
  const cursor = Song.find({...playable,...(target && {_id:target})}).select("audioFile owner analysis +variants").lean().cursor();
  for await (const song of cursor) {
    try {
      console.log(apply?"Prepare":"Dry run",String(song._id),song.audioFile.startsWith("/")?"local":"blob");
      if (!apply) continue;
      const analysis = song.analysis?.version && Number.isFinite(song.analysis.integratedLufs) ?
        song.analysis : (await analyzeStoredSongAudio(song.audioFile,song.owner)).analysis;
      const variants = await availableTracks((song.variants || []).filter(v=>v.original===song.audioFile));
      if (song.audioFile.startsWith("/")) {
        for (const [quality,rate] of Object.entries(rates)) {
          if (analysis.bitrateKbps>rate && !variants.some(v=>v.quality===quality))
            variants.push(await encodeLocal(song.audioFile,quality));
        }
      }
      const saved = await Song.updateOne({...playable,_id:song._id,audioFile:song.audioFile},
        {$set:{analysis,variants}},{runValidators:true,timestamps:false});
      if (!saved.matchedCount) throw new Error("Song changed");
    } catch (error) {
      console.error("Audio preparation failed", String(song._id),error.name);
      process.exitCode=1;
    }
  }
} finally {
  await mongoose.disconnect();
}
