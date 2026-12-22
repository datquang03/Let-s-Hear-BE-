import authenticate from "./auth.middleware.js";
import { Budget } from "../model/playback.model.js";
import { check } from "../routes/social-utils.js";

export const privateApi = [
  (req,res,next) => { res.set("Cache-Control", "private, no-store"); next(); },
  authenticate,
  async (req,res,next) => {
    const minute = Math.floor(Date.now() / 60000);
    const budget = await Budget.findOneAndUpdate({ user: req.user.id, minute },
      { $inc: { count: 1 }, $setOnInsert: { expires: new Date((minute + 2) * 60000) } },
      { upsert: true, returnDocument: "after" });
    check(budget.count <= 120, "Quá nhiều yêu cầu", 429);
    if (["PUT","POST"].includes(req.method)) {
      req.body ??= {};
      check(typeof req.body === "object" && !Array.isArray(req.body));
    }
    next();
  },
];
