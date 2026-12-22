import { stat } from "node:fs/promises";
import { playable } from "../model/song.model.js";

// Candidate retrieval may reuse recent stat results. Always recheck before delivery.
const verified = new Map();
export async function availableTracks(tracks, { candidates = false } = {}) {
  const result = [];
  for (let i = 0; i < tracks.length; i += 20) {
    const chunk = tracks.slice(i, i + 20);
    const flags = await Promise.all(chunk.map(async ({audioFile}) => {
      if (!playable.audioFile.test(audioFile)) return false;
      if (/^https:/i.test(audioFile)) return true;
      if (candidates && verified.get(audioFile) > Date.now()) return true;
      verified.delete(audioFile);
      try {
        const file = await stat(new URL(".." + audioFile, import.meta.url));
        if (!file.isFile() || !file.size) return false;
        if (verified.size >= 1024) verified.delete(verified.keys().next().value);
        verified.set(audioFile, Date.now() + 30000);
        return true;
      } catch (error) {
        if (["ENOENT","ENOTDIR","EACCES"].includes(error.code)) return false;
        throw error;
      }
    }));
    result.push(...chunk.filter((_,j) => flags[j]));
  }
  return result;
}
