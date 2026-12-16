import test from "node:test";
import assert from "node:assert/strict";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { once } from "node:events";
import express from "express";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import auth from "../routes/auth.route.js";
import songs from "../routes/song.route.js";
import users from "../routes/user.route.js";
import playlists from "../routes/playlist.route.js";
import social from "../routes/social.route.js";
import History from "../model/listeningHistory.model.js";
import Favorite from "../model/favorite.model.js";
import User, { online } from "../model/user.model.js";
import Song from "../model/song.model.js";

test("presence expires and disabled accounts stay offline", () => {
  assert.equal(online({ presence: [{ until: new Date(0) }] }), false);
  assert.equal(online({ isActive: false, presence: [{ until: new Date(Date.now() + 60000) }] }), false);
  assert.equal(online({}), false);
});

test("sessions, comments, replies and reactions", async t => {
  const db = await MongoMemoryServer.create();
  t.after(async () => { await mongoose.disconnect(); await db.stop(); });
  await mongoose.connect(db.getUri());
  process.env.JWT_SECRET = "test-only";
  const app = express().use(express.json()).use("/auth", auth)
    .use("/playlists", playlists).use(social).use("/songs", songs);
  app.use("/users", users);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  async function call(path, method = "GET", cookie = "", body, status = 200) {
    const response = await fetch("http://127.0.0.1:" + server.address().port + path, {
      method, headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const json = response.headers.get("content-type")?.includes("json") ? await response.json() : {};
    assert.equal(response.status, status, path + " " + json.message);
    return { ...json, cookie: response.headers.get("set-cookie")?.split(";")[0] };
  }
  const password = await bcrypt.hash("example", 4);
  const { insertedIds } = await User.collection.insertMany(["alice", "bob"].map(username => ({
    username, password, email: username + "@example.com", isActive: true, isEmailVerified: true, role: "user",
    createdAt: new Date(), avatar: null,
  })));
  const login = async username => (await call("/auth/login", "POST", "", { username, password: "example" })).cookie;
  const a = await login("alice"), b = await login("bob"), other = await login("alice");
  await User.updateOne({ _id: insertedIds[0] }, { $set: { "presence.$[].until": new Date(0) } });
  await call("/auth/heartbeat", "POST", other);
  await call("/auth/heartbeat", "POST", a);
  const me = (await call("/auth/me", "GET", a)).data;
  assert.equal(me.isOnline, true);
  assert.ok(!me.password && !me.presence);
  const { insertedId } = await Song.collection.insertOne({ owner: insertedIds[0] });
  const second = await Song.collection.insertOne({ owner: insertedIds[1] });
  const song = "/songs/" + insertedId;
  const profilePath = "/users/" + insertedIds[0] + "/now-playing";
  const playing = { songId: insertedId, position: 12 };
  await call("/me/now-playing", "PUT", a, playing, 403);
  await call("/me/listening-privacy", "PATCH", a, { shareListening: true });
  await call("/me/now-playing", "PUT", a, playing, 204);
  assert.equal((await call(profilePath, "GET", b)).data.position, 12);
  assert.equal((await call(song + "/listeners", "GET", b)).pagination.total, 1);
  await call("/me/listening-privacy", "PATCH", a, { shareListening: false });
  assert.equal((await call(profilePath, "GET", b)).data, null);
  const playlist = "/playlists/" + (await call("/playlists", "POST", a, { name: "Lo-fi" }, 201)).data._id;
  await call(playlist, "GET", b, undefined, 404);
  await call(playlist, "PATCH", b, { isPublic: true }, 404);
  await call(playlist, "PATCH", a, { isPublic: true });
  for (const key of [insertedId, second.insertedId, insertedId]) {
    await call(playlist + "/songs/" + key, "PUT", a);
  }
  await call(playlist + "/order", "PUT", a, { songIds: [insertedId, insertedId] }, 400);
  await call(playlist + "/order", "PUT", a, { songIds: [second.insertedId, insertedId] });
  assert.equal((await call(playlist)).data.songs[0].song._id, String(second.insertedId));
  await call(playlist + "/save", "PUT", b);
  await call(playlist + "/share", "POST", a, { userId: insertedIds[1] }, 204);
  assert.equal((await call("/playlists/saved", "GET", b)).pagination.total, 1);
  await call(playlist, "PATCH", a, { isPublic: false });
  assert.equal((await call("/playlists/saved", "GET", b)).pagination.total, 0);
  await call(playlist, "DELETE", a, undefined, 204);
  const base = song + "/comments";
  await call(base, "POST", "", { content: "x" }, 401);
  await call(base, "POST", a, { content: " " }, 400);
  const root = (await call(base, "POST", a, { content: "hello" }, 201)).data;
  const profile = "/users/" + root.author._id;
  await call(profile, "GET", "", undefined, 401);
  await call("/users/invalid", "GET", b, undefined, 400);
  const viewed = (await call(profile, "GET", b)).data;
  assert.deepEqual(Object.keys(viewed).sort(), ["_id", "avatar", "createdAt", "isOnline", "role", "username"]);
  assert.equal(viewed.isOnline, true);
  assert.equal((await call(profile, "GET", a)).data.email, "alice@example.com");
  await call(profile, "PUT", b, { username: "changed" }, 403);
  const path = base + "/" + root._id;
  const reply = (await call(path + "/replies", "POST", b, { content: "hi" }, 201)).data;
  await call(base + "/" + reply._id + "/replies", "POST", a, { content: "nested" }, 404);
  await call("/songs/" + second.insertedId + "/comments/" + root._id + "/replies", "GET", a, undefined, 404);
  assert.equal((await call(path + "/replies")).data[0].author.username, "bob");
  await call(base + "/" + reply._id + "/reaction", "PUT", a, { icon: "😂" });
  assert.equal((await call(path + "/replies", "GET", a)).data[0].myReaction, "😂");
  await call(base + "?limit=51", "GET", "", undefined, 400);
  const detail = (await call(song)).data;
  assert.equal(detail.commentCount, 2);
  assert.equal(detail.owner.isOnline, true);
  assert.ok(!detail.owner.presence);
  await Promise.all([a,b].map(token => call(path + "/reaction", "PUT", token, { icon: "👍" })));
  await call(path + "/reaction", "PUT", a, { icon: "❤️" });
  await call(path + "/reaction", "PUT", b, { icon: "x" }, 400);
  const item = (await call(base, "GET", a)).data[0];
  assert.equal(item.replyCount, 1);
  assert.equal(item.myReaction, "❤️");
  assert.deepEqual(item.reactions, { "👍": 1, "❤️": 1 });
  await call(path + "/reaction", "DELETE", a);
  assert.deepEqual((await call(base)).data[0].reactions, { "👍": 1 });
  await call(path, "PATCH", b, { content: "wrong" }, 404);
  await call(path, "PATCH", a, { content: "edited" });
  assert.equal((await call(base + "?sort=popular")).data[0].content, "edited");
  await call(path + "/report", "POST", b, { reason: "spam" }, 201);
  await call(path + "/pin", "PUT", b, { pinned: true }, 403);
  const notifications = await call("/notifications", "GET", a);
  assert.equal(notifications.pagination.total, 2);
  await call("/notifications/" + notifications.data[0]._id + "/read", "PATCH", b, undefined, 404);
  await call("/notifications/read-all", "PATCH", a, undefined, 204);
  assert.equal((await call("/notifications/unread-count", "GET", a)).data.count, 0);
  await call("/auth/logout", "POST", a);
  assert.equal((await call(base)).data[0].author.isOnline, true);
  await call("/auth/logout", "POST", other);
  assert.equal((await call(base)).data[0].author.isOnline, false);
  await User.updateOne({ _id: insertedIds[0] }, { isActive: false });
  await call(profile, "GET", b, undefined, 404);
  await User.updateOne({ _id: insertedIds[1] }, { role: "admin" });
  assert.equal((await call(profile, "GET", b)).data.isActive, false);
  const report = (await call("/admin/comment-reports", "GET", b)).data[0];
  await call("/admin/comment-reports/" + report._id, "PATCH", b, { resolved: true });
  await call(path + "/pin", "PUT", b, { pinned: true });
  await call(path, "DELETE", b, undefined, 204);
  assert.equal((await call(song)).data.commentCount, 0);
  const third = await Song.collection.insertOne({ title: "Different", genre: "Pop", owner: insertedIds[1] });
  const seed = { genre: "Jazz", moods: ["chill"], tags: ["coffee"] };
  await Song.updateMany({ _id: { $in: [insertedId, second.insertedId] } }, seed);
  await Favorite.create({ user: insertedIds[1], song: insertedId });
  await History.create({ user: insertedIds[1], song: insertedId, playbackId: "history01", listenedDuration: 31 });
  await History.create({ user: insertedIds[1], song: third.insertedId, playbackId: "history02",
    listenedAt: new Date(Date.now() - 36 * 3600000), listenedDuration: 31 });
  assert.equal((await call("/songs/trending?period=24h")).data[0].listeners, 1);
  assert.equal((await call("/songs?mood=chill&tag=Coffee")).data.length, 2);
  assert.equal((await call("/songs/me/recommendations", "GET", b)).data[0]._id, String(second.insertedId));
  assert.equal((await call("/songs/me/listening-insights", "GET", b)).data.recommendedSongs.length, 1);
  await Song.updateOne({ _id: insertedId }, { isDeleted: true });
  await call(base, "GET", "", undefined, 404);
});
