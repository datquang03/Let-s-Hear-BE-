import express from "express";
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

const router = express.Router();

router.get("/", getAllSongs);
router.get("/upload-mode", authenticate, isAdmin, (_req, res) =>
  res.json({ data: { blob: songBlobEnabled(), vercel: process.env.VERCEL === "1" } }),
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
router.get("/:id", getSongById);
router.put("/:id", authenticate, isAdmin, uploadSongAudio, updateSong);
router.delete("/:id", authenticate, isAdmin, deleteSong);

export default router;
