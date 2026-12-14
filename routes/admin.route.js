import express from "express";
import { getDashboard } from "../controller/admin.controller.js";
import authenticate, { isAdmin } from "../middlewares/auth.middleware.js";

const router = express.Router();

router.get("/dashboard", authenticate, isAdmin, getDashboard);

export default router;
