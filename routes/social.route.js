import { Router } from "express";
import { notificationsChanged, issueSocketTicket } from "../service/notification-socket.service.js";
import authenticate, { isAdmin } from "../middlewares/auth.middleware.js";
import { Notification, Report, Playing } from "../model/social.model.js";
import User from "../model/user.model.js";
import Song from "../model/song.model.js";
import { listFavorites } from "../controller/song.controller.js";
import { check, id, list, errors } from "./social-utils.js";

import { sessions } from "./playback.route.js";
const router = Router();
router.use(sessions);
const active = { isDeleted: { $ne: true } };
const fresh = () => ({ expires: { $gt: new Date() } });
const noCache = (_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); };

router.use("/notifications", noCache, authenticate);
router.post("/notifications/socket-ticket", issueSocketTicket);
router.get("/notifications", async (req, res) => {
  const filter = { recipient: req.user.id };
  if (req.query.unread === "true") filter.readAt = null;
  await list(req, res, Notification.find(filter).populate("actor", "username avatar"));
});
router.get("/notifications/unread-count", async (req, res) => {
  const count = await Notification.countDocuments({ recipient: req.user.id, readAt: null });
  res.json({ data: { count } });
});
router.patch("/notifications/read-all", async (req, res) => {
  await Notification.updateMany({ recipient: req.user.id, readAt: null }, { readAt: new Date() });
  await notificationsChanged(req.user.id);
  res.sendStatus(204);
});
router.patch("/notifications/:nid/read", async (req, res) => {
  const data = await Notification.findOneAndUpdate({ _id: id(req.params.nid), recipient: req.user.id },
    { readAt: new Date() }, { returnDocument: "after" });
  check(data, "Không tìm thấy thông báo", 404);
  await notificationsChanged(req.user.id);
  res.json({ data });
});
router.delete("/notifications/:nid", async (req, res) => {
  await Notification.deleteOne({ _id: id(req.params.nid), recipient: req.user.id });
  await notificationsChanged(req.user.id);
  res.sendStatus(204);
});

router.get("/admin/comment-reports", authenticate, isAdmin, (req, res) =>
  list(req, res, Report.find({ resolved: req.query.resolved === "true" })
    .populate("reporter", "username avatar").populate("comment", "author content parent")));
router.patch("/admin/comment-reports/:rid", authenticate, isAdmin, async (req, res) => {
  check(typeof req.body?.resolved === "boolean");
  const data = await Report.findByIdAndUpdate(id(req.params.rid), { resolved: req.body.resolved },
    { returnDocument: "after" });
  check(data, "Không tìm thấy báo cáo", 404);
  res.json({ data });
});

router.patch("/me/favorites-privacy", noCache, authenticate, async (req, res) => {
  const shareFavorites = req.body?.shareFavorites;
  check(typeof shareFavorites === "boolean", "shareFavorites phải là true hoặc false");
  await User.updateOne({ _id: req.user.id }, { $set: { shareFavorites } });
  res.json({ data: { shareFavorites } });
});

router.get("/users/:uid/favorites", noCache, authenticate, async (req, res) => {
  const userId = id(req.params.uid);
  if (!userId.equals(req.user.id)) {
    const shared = await User.exists({ _id: userId, isActive: true, shareFavorites: true });
    check(shared, "Danh sách yêu thích không được chia sẻ", 404);
  }
  return listFavorites(req, res, userId);
});

router.patch("/me/listening-privacy", authenticate, async (req, res) => {
  const shareListening = req.body?.shareListening;
  check(typeof shareListening === "boolean");
  await User.updateOne({ _id: req.user.id }, { shareListening });
  if (!shareListening) await Playing.deleteMany({ user: req.user.id });
  res.json({ data: { shareListening } });
});
router.put("/me/now-playing", authenticate, async (req, res) => {
  const song = id(req.body?.songId);
  const position = req.body?.position ?? 0;
  check(Number.isFinite(position) && position >= 0 && position <= 86400);
  check(await User.exists({ _id: req.user.id, shareListening: true }), "Chưa bật chia sẻ", 403);
  const track = await Song.findOne({ _id: song, ...active }).select("durationSeconds");
  check(track, "Không tìm thấy bài hát", 404);
  check(!track.durationSeconds || position <= track.durationSeconds + 2);
  await Playing.updateOne({ user: req.user.id }, { $set: {
    song, position, session: req.sessionKey, expires: new Date(Date.now() + 75000),
  } }, { upsert: true });
  res.sendStatus(204);
});
router.delete("/me/now-playing", authenticate, async (req, res) => {
  await Playing.deleteOne({ user: req.user.id, session: req.sessionKey });
  res.sendStatus(204);
});
const visible = { isActive: true, shareListening: true };
router.get("/users/:uid/now-playing", noCache, authenticate, async (req, res) => {
  const user = id(req.params.uid);
  const playing = await Playing.findOne({ user, ...fresh() }).select("song position updatedAt")
    .populate({ path: "song", match: active }).lean();
  const allowed = playing?.song && await User.exists({ _id: user, ...visible });
  res.json({ data: allowed ? playing : null });
});
router.get("/songs/:sid/listeners", noCache, authenticate, async (req, res) => {
  const song = id(req.params.sid);
  check(await Song.exists({ _id: song, ...active }), "Không tìm thấy bài hát", 404);
  const listeners = await Playing.distinct("user", { song, ...fresh() });
  await list(req, res, User.find({ _id: { $in: listeners }, ...visible }).select("username avatar"));
});
router.use(errors);
export default router;
