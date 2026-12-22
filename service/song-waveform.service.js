import { promisify } from "node:util";
import { execFile, spawn } from "node:child_process";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseFile } from "music-metadata";
import bundledFFmpeg from "ffmpeg-static";

export const PEAK_COUNT = 250;
const SAMPLE_RATE = 44_100;
const MAX_SECONDS = 24 * 60 * 60;

const readPCM = async (path, inputFormat, channels, onChunk) => {
  const child = spawn(process.env.FFMPEG_PATH || bundledFFmpeg || "ffmpeg", [
    "-nostdin", "-loglevel", "error", "-xerror", "-protocol_whitelist", "file",
    "-f", inputFormat, "-i", path, "-map", "0:a:0", "-vn", "-ac", String(channels),
    "-ar", String(SAMPLE_RATE), "-t", String(MAX_SECONDS + 1),
    "-f", "s16le", "pipe:1",
  ], { stdio: ["ignore", "pipe", "ignore"], signal: AbortSignal.timeout(60_000) });

  const exit = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`FFmpeg kết thúc với mã ${code}`));
    });
  });
  const consume = async () => {
    for await (const chunk of child.stdout) onChunk(chunk);
  };
  try {
    await Promise.all([exit, consume()]);
  } finally {
    if (child.exitCode === null) child.kill();
  }
};

const run = promisify(execFile);
export const ffmpegPath = () => process.env.FFMPEG_PATH || bundledFFmpeg || "ffmpeg";
async function loudness(path, format) {
  const { stderr } = await run(ffmpegPath(), ["-nostdin","-nostats","-hide_banner","-protocol_whitelist","file",
    "-f",format,"-i",path,"-map","0:a:0","-vn","-af","loudnorm=I=-14:TP=-1:LRA=11:print_format=json",
    "-f","null","-"], { timeout:90000, windowsHide:true });
  const report = JSON.parse(stderr.slice(stderr.lastIndexOf("{"),stderr.lastIndexOf("}")+1));
  const integratedLufs = Number(report.input_i), truePeakDbtp = Number(report.input_tp);
  return Number.isFinite(integratedLufs) && Number.isFinite(truePeakDbtp) ? { integratedLufs, truePeakDbtp } : {};
}

export const analyzeSongAudio = async (path) => {
  if (path instanceof URL) path = fileURLToPath(path);
  const extension = extname(path).toLowerCase();
  const inputFormat = { ".mp3": "mp3", ".aac": "aac", ".m4a": "mov", ".mp4": "mov" }[extension];
  if (!inputFormat) throw new Error("Định dạng âm thanh không được hỗ trợ");
  const { format } = await parseFile(path);
  const channels = format.numberOfChannels;
  if (!Number.isSafeInteger(channels) || channels < 1 || channels > 64) {
    throw new Error("Tệp thiếu luồng âm thanh hợp lệ");
  }

  const frameSize = channels * 2;
  let bytes = 0;
  await readPCM(path, inputFormat, channels, (chunk) => { bytes += chunk.length; });
  const frames = bytes / frameSize;
  const durationSeconds = frames / SAMPLE_RATE;
  if (!Number.isSafeInteger(frames) || frames < 1 || durationSeconds > MAX_SECONDS) {
    throw new Error("Thời lượng âm thanh không được hỗ trợ");
  }

  const peaks = Array(PEAK_COUNT).fill(0);
  let frame = 0, first = -1, last = -1;
  let remainder = Buffer.alloc(0);
  await readPCM(path, inputFormat, channels, (chunk) => {
    const pcm = remainder.length ? Buffer.concat([remainder, chunk]) : chunk;
    const end = pcm.length - pcm.length % frameSize;
    for (let offset = 0; offset < end; offset += frameSize) {
      const index = Math.min(PEAK_COUNT - 1, Math.floor(frame * PEAK_COUNT / frames));
      for (let channel = 0; channel < channels; channel++) {
        const amplitude = Math.abs(pcm.readInt16LE(offset + channel * 2));
        if (amplitude >= 104) { // -50 dBFS at 16 bit
          if (first < 0) first = frame;
          last = frame;
        }
        peaks[index] = Math.max(peaks[index], amplitude);
      }
      frame++;
    }
    remainder = pcm.subarray(end);
  });
  if (frame !== frames || remainder.length) throw new Error("Dữ liệu âm thanh đã thay đổi");

  const seconds = Math.round(durationSeconds);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const pad = (value) => String(value).padStart(2, "0");
  const duration = `${hours ? `${hours}:${pad(minutes)}` : minutes}:${pad(seconds % 60)}`;

  const measurement = await loudness(path, inputFormat).catch(() => ({}));
  return {
    analysis: { ...measurement, version:1, sampleRate:format.sampleRate, channels,
      bitrateKbps: format.bitrate ? Math.round(format.bitrate/1000) : undefined,
      ...(first >= 0 && { leadingSilence:first/SAMPLE_RATE, trailingSilence:(frames-last-1)/SAMPLE_RATE }) },
    duration,
    durationSeconds,
    peaks: peaks.map((peak) => Number((peak / 32768).toFixed(4))),
  };
};
