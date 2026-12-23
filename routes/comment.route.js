import express from "express";
import mongoose from "mongoose";
import Comment, { icons } from "../model/comment.model.js";
import Song from "../model/song.model.js";
import { privateApi } from "../middlewares/playback.middleware.js";
import User, { publicUser } from "../model/user.model.js";
import authenticate, { isAdmin } from "../middlewares/auth.middleware.js";
import { removeNotifications, Report, notify } from "../model/social.model.js";
import { check, errors } from "./social-utils.js";
import { readSession } from "../service/auth-session.service.js";

const router = express.Router({ mergeParams: true });
const author = { path: "author", select: "username avatar role isActive +presence" };
const valid = mongoose.isObjectIdOrHexString;
const missing = res => res.status(404).json({ message: "Bình luận không tồn tại" });

function present(comment, viewer, replyCount = 0) {
  const { reactions = {}, author, __v, ...fields } = comment;
  const counts = {};
  for (const icon of Object.values(reactions)) counts[icon] = (counts[icon] || 0) + 1;
  return { pinned: false, ...fields, author: publicUser(author), replyCount,
    reactions: counts, myReaction: reactions[viewer] ?? null };
}

router.use(async (req, res, next) => {
  if (!valid(req.params.id)) return res.status(400).json({ message: "ID bài hát không hợp lệ" });
  const song = await Song.exists({ _id: req.params.id, isDeleted: { $ne: true } });
  if (!song) return res.status(404).json({ message: "Bài hát không tồn tại" });
  req.songId = song._id;
  res.set("Cache-Control", "private, no-store");
  next();
});

router.param("commentId", (req, res, next, id) => {
  if (!valid(id)) return res.status(400).json({ message: "ID bình luận không hợp lệ" });
  next();
});

async function checkParent(req, res, next) {
  const parent = await Comment.findOne({ _id: req.params.commentId, song: req.songId, parent: null }).select("author");
  if (!parent) return missing(res);
  req.parentAuthor = parent.author;
  next();
}

// Match the newest-first root order and oldest-first reply order used below.
async function locate(song, value, limit) {
  if (typeof value !== "string" || !valid(value)) return null;
  const target = await Comment.findOne({song, _id:value}).select("parent pinned").lean();
  if (!target) return null;
  const root = target.parent
    ? await Comment.findOne({song, _id:target.parent, parent:null}).select("pinned").lean()
    : target;
  if (!root) return null;
  const newer = { _id: { $gt:root._id } };
  const ahead = root.pinned ? { pinned:true, ...newer }
    : { $or:[{pinned:true}, {pinned:false,...newer}, ...(root.pinned == null ? [{pinned:null,...newer}] : [])] };
  const [roots, replies] = await Promise.all([
    Comment.countDocuments({song,parent:null,...ahead}),
    target.parent ? Comment.countDocuments({song,parent:root._id,_id:{$lt:target._id}}) : 0,
  ]);
  return {rootId:root._id, page:1+Math.floor(roots/limit),
    replyPage:target.parent ? 1+Math.floor(replies/limit) : null};
}

async function list(req, res) {
  let page = Number(req.query.page ?? 1);
  const limit = Number(req.query.limit ?? 20);
  if (!Number.isSafeInteger(page) || page < 1 || page > 1000000 ||
      !Number.isInteger(limit) || limit < 1 || limit > 50) {
    return res.status(400).json({ message: "Trang hoặc số lượng bình luận không hợp lệ" });
  }
  const filter = { song: req.songId, parent: req.params.commentId ?? null };
  const popular = !filter.parent && req.query.sort === "popular";
  const focus = !filter.parent && !popular && req.query.focus !== undefined
    ? await locate(req.songId,req.query.focus,limit) : undefined;
  if (focus) page = focus.page;
  const offset = (page - 1) * limit;
  const [items, total] = await Promise.all([
    popular ? Comment.aggregate([
      { $match: filter },
      { $set: { pinned: { $ifNull: ["$pinned", false] },
        score: { $size: { $objectToArray: { $ifNull: ["$reactions", {}] } } } } },
      { $sort: { pinned: -1, score: -1, _id: -1 } },
      { $skip: offset }, { $limit: limit }, { $unset: "score" },
    ]) : Comment.find(filter).sort(filter.parent ? { _id: 1 } : { pinned: -1, _id: -1 })
      .skip(offset).limit(limit).lean(),
    Comment.countDocuments(filter),
  ]);
  await Comment.populate(items, author);
  const replies = filter.parent || !items.length ? [] : await Comment.aggregate([
    { $match: { song: req.songId, parent: { $in: items.map(c => c._id) } } },
    { $group: { _id: "$parent", count: { $sum: 1 } } },
  ]);
  const counts = new Map(replies.map(r => [String(r._id), r.count]));
  const viewer = readSession(req)?.id;
  res.json({ data: items.map(c => present(c, viewer, counts.get(String(c._id)))),
    pagination: { page, limit, total }, icons, focus });
}

router.get("/mentions", privateApi, async (req,res) => {
  const q = req.query.q;
  check(typeof q === "string" && q.trim().length && q.length <= 30);
  const prefix = q.trim().replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, c => "\\" + c);
  const data = await User.find({ isActive:true, _id:{ $ne:req.user.id },
    username:new RegExp("^" + prefix, "i") }).select("username avatar").sort({username:1}).limit(6).lean();
  res.json({data});
});

async function resolveMentions(content, actor) {
  const pattern = /(?<![\p{L}\p{N}_@])@(?:\{([^{}\r\n]{1,30})\}|([\p{L}\p{M}\p{N}_-]+(?:\.[\p{L}\p{M}\p{N}_-]+)*))/gu;
  const matches = [...content.matchAll(pattern)];
  const names = [...new Set(matches.map(m => m[1] ?? m[2]))];
  check(names.length <= 5, "Mỗi bình luận chỉ được nhắc tối đa 5 tài khoản");
  if (!names.length) return [];
  const users = await User.find({username:{$in:names},isActive:true,_id:{$ne:actor}}).select("username").lean();
  const ids = new Map(users.map(u=>[u.username,u._id]));
  return matches.flatMap(m=>{
    const username = m[1] ?? m[2];
    const user = ids.get(username);
    return user ? [{user,username,start:m.index,end:m.index+m[0].length}] : [];
  });
}

async function syncMentions(comment, previous, parentAuthor) {
  const recipients = entries => new Set(entries.map(m => String(m.user)));
  const before = recipients(previous);
  const after = recipients(comment.mentions);
  const event = { actor:comment.author, type:"mention", song:comment.song, comment:comment._id };
  const removed = [...before].filter(uid=>!after.has(uid));
  if (removed.length) await removeNotifications({...event,recipient:{$in:removed}});
  await Promise.all([...after].filter(uid=>!before.has(uid) && uid!==String(parentAuthor))
    .map(recipient=>notify({...event,recipient})));
}

async function create(req, res) {
  const content = req.body?.content;
  if (typeof content !== "string" || !content.trim() || content.trim().length > 2000) {
    return res.status(400).json({ message: "Bình luận phải có từ 1 đến 2000 ký tự" });
  }
  const recent = await Comment.countDocuments({ author: req.user.id,
    createdAt: { $gte: new Date(Date.now() - 60000) } });
  check(recent < 10, "Bạn bình luận quá nhanh, vui lòng thử lại sau", 429);
  const mentions = await resolveMentions(content.trim(),req.user.id);
  const comment = await Comment.create({ content, mentions, author: req.user.id,
    song: req.songId, parent: req.params.commentId ?? null });
  if (req.parentAuthor) await notify({ actor: req.user.id, recipient: req.parentAuthor,
    type: "reply", song: req.songId, comment: comment._id });
  await syncMentions(comment, [], req.parentAuthor);
  await comment.populate(author);
  res.status(201).json({ data: present(comment.toObject({ flattenMaps: true }), req.user.id) });
}

async function react(req, res) {
  const icon = req.body?.icon;
  const remove = req.method === "DELETE";
  if (!remove && !icons.includes(icon)) {
    return res.status(400).json({ message: "Cảm xúc không hợp lệ", icons });
  }
  // Only change the current user's key, even when several users react concurrently.
  const key = "reactions." + req.user.id;
  const comment = await Comment.findOneAndUpdate(
    { _id: req.params.commentId, song: req.songId },
    remove ? { $unset: { [key]: 1 } } : { $set: { [key]: icon } },
    { returnDocument: "after", timestamps: false },
  ).lean();
  if (!comment) return missing(res);
  const event = { actor: req.user.id, recipient: comment.author, type: "reaction",
    song: req.songId, comment: comment._id };
  if (remove) await removeNotifications(event);
  else await notify({ ...event, icon });
  const { reactions, myReaction } = present(comment, req.user.id);
  res.json({ data: { _id: comment._id, reactions, myReaction } });
}

router.get("/", list);
router.post("/", authenticate, create);
router.get("/:commentId/replies", checkParent, list);
router.post("/:commentId/replies", authenticate, checkParent, create);
router.put("/:commentId/reaction", authenticate, react);
router.delete("/:commentId/reaction", authenticate, react);
const target = req => ({ _id: req.params.commentId, song: req.songId });
router.patch("/:commentId", privateApi, async (req, res) => {
  const content = req.body?.content;
  check(typeof content === "string" && content.trim() && content.trim().length <= 2000);
  const comment = await Comment.findOne({ ...target(req), author: req.user.id });
  if (!comment) return missing(res);
  const previous = [...comment.mentions];
  const parent = comment.parent && await Comment.findById(comment.parent).select("author").lean();
  comment.content = content.trim();
  comment.mentions = await resolveMentions(comment.content,req.user.id);
  comment.editedAt = new Date();
  await comment.save();
  await syncMentions(comment,previous,parent?.author);
  const { _id, editedAt, mentions } = comment;
  res.json({ data: { _id, content: comment.content, editedAt, mentions } });
});
router.delete("/:commentId", authenticate, async (req, res) => {
  const comment = await Comment.findOneAndDelete({ ...target(req),
    ...(req.user.role === "admin" ? {} : { author: req.user.id }) });
  if (!comment) return missing(res);
  const ids = [comment._id, ...await Comment.distinct("_id", { parent: comment._id })];
  await Promise.all([Comment.deleteMany({ parent: comment._id }),
    removeNotifications({ comment: { $in: ids } }),
    Report.updateMany({ comment: { $in: ids } }, { resolved: true })]);
  res.sendStatus(204);
});
router.put("/:commentId/pin", authenticate, isAdmin, async (req, res) => {
  const pinned = req.body?.pinned;
  check(typeof pinned === "boolean");
  const comment = await Comment.findOneAndUpdate({ ...target(req), parent: null },
    { pinned }, { returnDocument: "after" });
  if (!comment) return missing(res);
  const event = { recipient: comment.author, type: "pinned", song: req.songId, comment: comment._id };
  if (pinned) await notify({ ...event, actor: req.user.id });
  else await removeNotifications(event);
  res.json({ data: { _id: comment._id, pinned } });
});
router.post("/:commentId/report", authenticate, async (req, res) => {
  const reason = req.body?.reason;
  check(typeof reason === "string" && reason.trim() && reason.trim().length <= 500);
  const comment = await Comment.exists({ ...target(req), author: { $ne: req.user.id } });
  if (!comment) return missing(res);
  await Report.create({ song: req.songId, comment: comment._id, reporter: req.user.id, reason: reason.trim() });
  res.sendStatus(201);
});
router.use(errors);

export default router;
