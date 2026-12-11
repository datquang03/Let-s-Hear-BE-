import "dotenv/config";
import mongoose from "mongoose";
import connectDB from "../config/db.js";
import Song from "../model/song.model.js";
import { analyzeStoredSongAudio } from "../service/song-blob.service.js";
import { PEAK_COUNT } from "../service/song-waveform.service.js";

const missingWaveform = {
  isDeleted: { $ne: true },
  $or: [{ durationSeconds: null }, { peaks: { $not: { $size: PEAK_COUNT } } }],
};

try {
  await connectDB();
  let updated = 0;
  let failed = 0;
  let skipped = 0;
  const songs = Song.find(missingWaveform).select("audioFile owner").lean().cursor();
  for await (const song of songs) {
    try {
      const waveform = await analyzeStoredSongAudio(song.audioFile, song.owner);
      const result = await Song.updateOne(
        { ...missingWaveform, _id: song._id, audioFile: song.audioFile },
        { $set: waveform },
        { runValidators: true, timestamps: false },
      );
      if (result.modifiedCount) updated++;
      else skipped++;
    } catch (error) {
      failed++;
      console.error(`${song._id}: ${error.message}`);
    }
  }
  console.log(`Đã cập nhật ${updated}, bỏ qua ${skipped}, lỗi ${failed}.`);
  if (failed) process.exitCode = 1;
} catch (error) {
  console.error("Không thể chạy backfill waveform:", error.name, error.code ?? "");
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
