import {storageMode} from "../service/storage-manager.js";
import audio from "./audio.route.js";
import express from "express";
import comments from "./comment.route.js";
import { chart, moods, recommend } from "../service/discovery.service.js";
import Song from "../model/song.model.js";
import { check, errors, paging } from "./social-utils.js";
import {
  addSongToFavorites,
  createSong,
  deleteAllSongs,
  deleteSong,
  getAllArtists,
  getAllSongs,
  getMyFavorites,
  getMyListeningHistory,
  getMyListeningInsights,
  getSongById,
  getSongListenStats,
  getSongsByAlbum,
  getSongsByArtist,
  getSongsByGenre,
  getSongsByReleaseDate,
  getSongsByTitle,
  recordSongListen,
  removeSongFromFavorites,
  searchSongs,
  updateSong,
} from "../controller/song.controller.js";
import authenticate, { isAdmin } from "../middlewares/auth.middleware.js";
import uploadSongAudio from "../middlewares/song-upload.middleware.js";
import { createSongUploadToken, songBlobEnabled } from "../service/song-blob.service.js";

import { music } from "./playback.route.js";
const router = express.Router();
router.use(audio);
router.use(music);

router.get("/", getAllSongs);
router.get("/labels", async (_req, res) => {
  const tags = await Song.distinct("tags", { isDeleted: { $ne: true } });
  res.json({ data: { moods, tags: tags.sort() } });
}, errors);
router.get("/trending", async (req, res) => {
  const { period = "7d", genre = "" } = req.query;
  check(["24h", "7d", "30d"].includes(period) && typeof genre === "string" && genre.length <= 50);
  const days = { "24h": 1, "7d": 7, "30d": 30 }[period];
  res.json({ period, data: await chart(days, genre.trim(), paging(req).limit) });
}, errors);
router.get("/me/recommendations", authenticate, async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  res.json({ data: await recommend(req.user.id, paging(req).limit) });
}, errors);
router.get("/upload-mode", authenticate, isAdmin, (_req, res) =>
  res.json({ data: { blob: songBlobEnabled(), storage:storageMode(), vercel: process.env.VERCEL === "1" } }),
);
router.post("/upload-token", authenticate, isAdmin, createSongUploadToken);
router.post("/", authenticate, isAdmin, uploadSongAudio, createSong);
router.delete("/", authenticate, isAdmin, deleteAllSongs);

router.get("/search", searchSongs);
router.get("/me/favorites", authenticate, getMyFavorites);
router.get("/me/listening-history", authenticate, getMyListeningHistory);
router.get("/me/listening-insights", authenticate, getMyListeningInsights);
router.get("/title/:title", getSongsByTitle);
router.get("/artists", getAllArtists);
router.get("/artist/:artistId", getSongsByArtist);
router.get("/album/:albumId", getSongsByAlbum);
router.get("/genre/:genre", getSongsByGenre);
router.get("/release-date/:releaseDate", getSongsByReleaseDate);
router.post("/:id/favorite", authenticate, addSongToFavorites);
router.delete("/:id/favorite", authenticate, removeSongFromFavorites);
router.post("/:id/listens", authenticate, recordSongListen);
router.get("/:id/listens", authenticate, getSongListenStats);
router.use("/:id/comments", comments);
router.get("/:id", getSongById);
router.put("/:id", authenticate, isAdmin, uploadSongAudio, updateSong);
router.delete("/:id", authenticate, isAdmin, deleteSong);

export default router;
