import express from "express";
import {
  createArtist,
  deleteArtist,
  getArtist,
  handleArtistError,
  listArtists,
  updateArtist,
  validateArtistId,
} from "../controller/artist.controller.js";
import authenticate, { isAdmin } from "../middlewares/auth.middleware.js";
import { uploadArtistAvatar } from "../middlewares/avatar-upload.middleware.js";

const router = express.Router();

router.param("id", validateArtistId);
router.get("/", listArtists);
router.post("/", authenticate, isAdmin, uploadArtistAvatar, createArtist);
router.get("/:id", getArtist);
router.put("/:id", authenticate, isAdmin, uploadArtistAvatar, updateArtist);
router.delete("/:id", authenticate, isAdmin, deleteArtist);
router.use(handleArtistError);

export default router;
