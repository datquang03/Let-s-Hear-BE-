import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, unlink, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import express from "express";
import ffmpeg from "ffmpeg-static";
import upload from "../middlewares/song-upload.middleware.js";
import { analyzeStoredSongAudio, readSongBlob } from "../service/song-blob.service.js";
import { analyzeSongAudio } from "../service/song-waveform.service.js";

test("multipart and Blob audio decode for MP3, AAC, M4A and MP4", async t => {
  const dir = await mkdtemp(join(tmpdir(), "audio-test-"));
  t.after(() => rmdir(dir));
  const app = express().post("/", upload, async (req, res) => {
    const file = req.files.audioFile[0];
    try {
      res.json(await analyzeStoredSongAudio("/uploads/songs/" + file.filename));
    } finally {
      await unlink(file.path);
    }
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const origin = "https://test.public.blob.vercel-storage.com";
  process.env.SONG_BLOB_ORIGIN = origin;
  process.env.BLOB_READ_WRITE_TOKEN = "test-only";
  const request = globalThis.fetch;
  for (const [ext, type] of [["aac", "audio/aac"], ["mp4", "audio/mp4"],
    ["m4a", "audio/mp4"], ["m4a", "audio/x-m4a"], ["m4a", "audio/m4a"],
    ["mp4", "video/mp4"], ["mp3", "audio/mpeg"]]) {
    const file = join(dir, "tone." + ext);
    execFileSync(ffmpeg, ["-loglevel", "error", "-f", "lavfi", "-i", "sine=duration=1", file]);
    const bytes = await readFile(file);
    await unlink(file);
    const form = new FormData();
    form.append("audioFile", new Blob([bytes], { type }), "tone." + ext.toUpperCase());
    const response = await request("http://127.0.0.1:" + server.address().port, { method: "POST", body: form });
    assert.equal(response.status, 200, type);
    const local = await response.json();
    assert.ok(Math.abs(local.durationSeconds - 1) < 0.1);
    assert.ok(local.peaks.some(value => value > 0));
    const mock = t.mock.method(globalThis, "fetch", async () => new Response(bytes, {
      headers: { "content-type": type, "content-length": String(bytes.length) },
    }));
    const url = origin + "/songs/owner/12345678-1234-4123-8123-123456789abc." + ext;
    const blob = await readSongBlob(url, "audio", "owner");
    if (ext==="mp3") {
      process.env.R2_PUBLIC_ORIGIN="https://media.example.org";
      const r2=await readSongBlob(url.replace(origin,process.env.R2_PUBLIC_ORIGIN),"audio","owner");
      assert.deepEqual(r2.peaks,blob.peaks);
      assert.equal(r2.fileSize,bytes.length);
    }
    mock.mock.restore();
    assert.equal(blob.format, ext);
    assert.deepEqual(blob.peaks, local.peaks);
  }
  const silent = join(dir, "silent.mp4");
  execFileSync(ffmpeg, ["-loglevel", "error", "-f", "lavfi", "-i", "color=size=32x32:duration=1", "-an", silent]);
  await assert.rejects(analyzeSongAudio(silent));
  await unlink(silent);
});
