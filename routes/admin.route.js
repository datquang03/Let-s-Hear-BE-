import {storageStatus} from "../service/storage-manager.js";
import {databaseStatus} from "../config/database-manager.js";
import express from "express";
import { getDashboard } from "../controller/admin.controller.js";
import authenticate, { isAdmin } from "../middlewares/auth.middleware.js";

const router = express.Router();

router.get("/dashboard", authenticate, isAdmin, getDashboard);

router.get("/databases",authenticate,isAdmin,async (_req,res)=>{
  res.set("Cache-Control","private, no-store");
  res.json({data:await databaseStatus()});
});

router.get("/storage",authenticate,isAdmin,async (_req,res)=>{
  res.set("Cache-Control","private, no-store");
  res.json({data:await storageStatus()});
});

export default router;
