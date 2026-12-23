import test from "node:test";
import { io } from "socket.io-client";
import { attachNotifications } from "../service/notification-socket.service.js";
import assert from "node:assert/strict";
import { MongoMemoryServer, MongoMemoryReplSet } from "mongodb-memory-server-core";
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
import { recommend } from "../service/discovery.service.js";
import User, { online } from "../model/user.model.js";
import Song from "../model/song.model.js";
import Comment from "../model/comment.model.js";

test("presence expires and disabled accounts stay offline", () => {
  assert.equal(online({ presence: [{ until: new Date(0) }] }), false);
  assert.equal(online({ isActive: false, presence: [{ until: new Date(Date.now() + 60000) }] }), false);
  assert.equal(online({}), false);
});

test("sessions, comments, replies and reactions", async t => {
  const db = process.env.VERCEL === "1"
    ? await MongoMemoryReplSet.create({ replSet: { count: 1 } })
    : await MongoMemoryServer.create();
  let sockets;
  t.after(async () => {
    await sockets?.close();
    await mongoose.disconnect();
    await db.stop();
  });
  await mongoose.connect(db.getUri());
  process.env.JWT_SECRET = "test-only";
  const app = express().use(express.json()).use("/auth", auth)
    .use("/playlists", playlists).use(social).use("/songs", songs);
  app.use("/users", users);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  sockets = attachNotifications(server, "http://localhost:5173");
  function client(cookie, ticket) {
    const socket = io("http://127.0.0.1:" + server.address().port, {
      extraHeaders: { cookie }, auth: { ticket }, transports: ["websocket"], reconnection: false,
    });
    t.after(() => socket.disconnect());
    return socket;
  }
  const waitFor = (socket, event) => once(socket, event, { signal: AbortSignal.timeout(5000) });
  const [error] = await waitFor(client(""), "connect_error");
  assert.equal(error.message, "Unauthorized");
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
  const audioFile = "https://test.public.blob.vercel-storage.com/songs/test/sample.mp3";
  const { insertedId } = await Song.collection.insertOne({ owner: insertedIds[0], audioFile });
  const second = await Song.collection.insertOne({ owner: insertedIds[1], audioFile });
  const song = "/songs/" + insertedId;
  await t.test("new listeners get a genre or album mix, even with incomplete metadata", async () => {
    const path = "/songs/me/recommendations";
    const ids = [insertedId, second.insertedId];
    const albumId = new mongoose.Types.ObjectId();
    const unclassified = await Song.collection.insertOne({ title: "Unknown", audioFile });
    const deleted = await Song.collection.insertOne({ isDeleted: true, genre: "Hidden" });
    const all = (await call(path, "GET", b)).data;
    assert.equal(new Set(all.map(s => s._id)).size, 3);
    assert.ok(!all.some(s => s._id === String(deleted.insertedId)));
    for (const fields of [{ genre: "Jazz" }, { albumId }, { album: "Night" }]) {
      await Song.collection.updateMany({ _id: { $in: ids } }, { $set: fields });
      const mix = (await call(path + "?limit=2", "GET", b)).data;
      assert.deepEqual(mix.map(s => s._id).sort(), ids.map(String).sort());
      await Song.collection.updateMany({ _id: { $in: ids } }, { $unset: { genre: "", album: "", albumId: "" } });
    }
    await Song.deleteMany({ _id: { $in: [unclassified.insertedId, deleted.insertedId] } });
    assert.equal(await History.countDocuments(), 0);
  });
  const profilePath = "/users/" + insertedIds[0] + "/now-playing";
  const favoritesPath = "/users/" + insertedIds[0] + "/favorites";
  await t.test("favorites require consent and can be hidden without losing likes", async () => {
    const privacy = "/me/favorites-privacy";
    await call(favoritesPath, "GET", b, undefined, 404);
    await call(privacy, "PATCH", "", { shareFavorites: true }, 401);
    await call(privacy, "PATCH", a, { shareFavorites: "true" }, 400);
    await call(privacy, "PATCH", a, { shareFavorites: true });
    assert.equal((await call("/auth/me", "GET", a)).data.shareFavorites, true);
    await call(favoritesPath, "GET", "", undefined, 401);
    assert.equal((await call(favoritesPath, "GET", b)).pagination.total, 0);
    await Favorite.create({ user: insertedIds[0], song: insertedId });
    const hidden = await Song.collection.insertOne({ isDeleted: true });
    await Favorite.create({ user: insertedIds[0], song: hidden.insertedId });
    const shared = await call(favoritesPath + "?limit=1", "GET", b);
    assert.equal(shared.pagination.total, 1);
    assert.equal(shared.data[0]._id, String(insertedId));
    assert.equal((await call("/songs/me/favorites", "GET", b)).pagination.total, 0);
    await call(privacy, "PATCH", a, { shareFavorites: false });
    await call(favoritesPath, "GET", b, undefined, 404);
    assert.equal((await call("/songs/me/favorites", "GET", a)).pagination.total, 1);
    await call(privacy, "PATCH", a, { shareFavorites: true });
  });
  const playing = { songId: insertedId, position: 12 };
  await call("/me/now-playing", "PUT", a, playing, 403);
  await call("/me/listening-privacy", "PATCH", a, { shareListening: true });
  await call("/me/now-playing", "PUT", a, playing, 204);
  assert.equal((await call(profilePath, "GET", b)).data.position, 12);
  assert.equal((await call(song + "/listeners", "GET", b)).pagination.total, 1);
  await call("/me/listening-privacy", "PATCH", a, { shareListening: false });
  assert.equal((await call(profilePath, "GET", b)).data, null);
  const tokenPath = "/playlists/cover-upload-token";
  await call(tokenPath, "POST", "", { extension: "jpg" }, 401);
  process.env.SONG_BLOB_ORIGIN = "https://test.public.blob.vercel-storage.com";
  process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_test_dummy";
  await call(tokenPath, "POST", a, { extension: "mp3", kind: "audio" }, 400);
  const cover = (await call(tokenPath, "POST", a, { extension: "PNG" })).data;
  assert.equal(cover.contentType, "image/png");
  assert.ok(cover.pathname.startsWith("playlist-covers/" + insertedIds[0] + "/"));
  assert.ok(cover.token.startsWith("vercel_blob_client_"));
  const blobCoverUrl = process.env.SONG_BLOB_ORIGIN + "/" + cover.pathname;
  const request = globalThis.fetch;
  let length = 128;
  const blob = t.mock.method(globalThis, "fetch", async (url, options) => {
    if (typeof url === "string" && url.startsWith("http://127.0.0.1:")) return request(url, options);
    assert.equal(String(url), blobCoverUrl);
    assert.equal(options.method, "HEAD");
    return new Response(null, { headers: { "content-type": "image/png", "content-length": String(length) } });
  });
  await call("/playlists", "POST", b, { name: "Other", blobCoverUrl }, 400);
  const created = (await call("/playlists", "POST", a, { name: "Lo-fi", blobCoverUrl }, 201)).data;
  assert.equal(created.coverImage, blobCoverUrl);
  const playlist = "/playlists/" + created._id;
  assert.equal((await call(playlist, "PATCH", a, { coverImage: null })).data.coverImage, null);
  await call(playlist, "PATCH", b, { blobCoverUrl }, 404);
  await call(playlist, "PATCH", a, { blobCoverUrl, coverImage: null }, 400);
  await call(playlist, "PATCH", a, { blobCoverUrl: "https://example.org/image.png" }, 400);
  length = 5 * 1024 ** 2 + 1;
  await call(playlist, "PATCH", a, { blobCoverUrl }, 400);
  length = 128;
  assert.equal((await call(playlist, "PATCH", a, { blobCoverUrl })).data.coverImage, blobCoverUrl);
  blob.mock.restore();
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
  const privateItem = await call(playlist, "GET", a);
  assert.equal(privateItem.data.isPublic, false);
  await call(playlist, "GET", "", undefined, 404);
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
  const { ticket } = await call("/notifications/socket-ticket", "POST", a);
  assert.ok(ticket);
  await call("/notifications/unread-count", "GET", "token=" + ticket, undefined, 401);
  const alice = client("", ticket), bob = client(b);
  await Promise.all([alice, bob].map(socket => waitFor(socket, "connect")));
  let bobEvents = 0;
  bob.on("notifications:changed", () => bobEvents++);
  const changed = waitFor(alice, "notifications:changed");
  const reply = (await call(path + "/replies", "POST", b, { content: "hi @alice" }, 201)).data;
  assert.equal(reply.mentions[0].user, String(insertedIds[0]));
  await changed;
  await t.test("notification opens the tagged reply across both pagination levels", async () => {
    const notice=(await call("/notifications","GET",a)).data.find(n=>n.type==="reply");
    assert.equal(notice.comment,reply._id);
    const rootId=new mongoose.Types.ObjectId(root._id);
    const extra=Array.from({length:40},(_,index)=>({
      song:new mongoose.Types.ObjectId(notice.song), author:insertedIds[0],
      parent:index<20 ? null : rootId, content:"extra", pinned:index===0,
      ...(index>=20 && {_id:mongoose.Types.ObjectId.createFromTime(index)}),
    }));
    const {insertedIds:added}=await Comment.collection.insertMany(extra);
    try {
      const result=await call(base+"?focus="+notice.comment);
      assert.deepEqual(result.focus,{rootId:root._id,page:2,replyPage:2});
      assert.equal(result.pagination.page,2);
      assert.equal(result.data[0]._id,root._id);
      const replies=await call(path+"/replies?page="+result.focus.replyPage);
      assert.equal(replies.data[0]._id,notice.comment);
      assert.equal((await call(base+"?focus="+root._id)).focus.replyPage,null);
      assert.equal((await call("/songs/"+second.insertedId+"/comments?focus="+reply._id)).focus,null);
    } finally {
      await Comment.deleteMany({_id:{$in:Object.values(added)}});
    }
  });
  await call(base + "/" + reply._id + "/replies", "POST", a, { content: "nested" }, 404);
  await call("/songs/" + second.insertedId + "/comments/" + root._id + "/replies", "GET", a, undefined, 404);
  assert.equal((await call(path + "/replies")).data[0].author.username, "bob");
  assert.equal(bobEvents, 0);
  const reaction = waitFor(bob, "notifications:changed");
  await call(base + "/" + reply._id + "/reaction", "PUT", a, { icon: "😂" });
  await reaction;
  assert.equal(bobEvents, 1);
  await t.test("mentions are resolved server-side and only new notifications chime",async () => {
    const lookup = base + "/mentions?q=bo";
    await call(lookup,"GET","",undefined,401);
    const users = (await call(lookup,"GET",a)).data;
    assert.equal(users[0].username,"bob");
    assert.ok(!users[0].email);
    assert.deepEqual((await call(base+"/mentions?q=.","GET",a)).data,[]);
    await call(base,"POST",a,{content:"@one @two @three @four @five @six"},400);
    const sounds = [];
    bob.on("notifications:new", event=>sounds.push(event.id));
    const sound = waitFor(bob,"notifications:new");
    const content = "🎵 @bob ơi, @bob! @alice mail@bob.com @unknown";
    const item = (await call(base,"POST",a,{content},201)).data;
    const [event] = await sound;
    assert.equal(item.mentions.length,2);
    for (const m of item.mentions) assert.equal(content.slice(m.start,m.end),"@bob");
    const notice = (await call("/notifications","GET",b)).data.find(n=>n.type==="mention");
    assert.equal(notice._id,event.id);
    assert.equal(notice.comment,item._id);
    const edit = base+"/"+item._id;
    await call("/notifications/"+notice._id+"/read","PATCH",b);
    await call(edit,"PATCH",a,{content:"@bob!"});
    await call(edit,"PATCH",a,{content:"no tags"});
    assert.ok(!(await call("/notifications","GET",b)).data.some(n=>n.type==="mention"));
    const again = waitFor(bob,"notifications:new");
    await call(edit,"PATCH",a,{content:"@{bob}"});
    const [newEvent] = await again;
    assert.deepEqual(sounds,[event.id,newEvent.id]);
    await call(edit,"DELETE",a,undefined,204);
    assert.ok(!(await call("/notifications","GET",b)).data.some(n=>n.type==="mention"));
  });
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
  const disconnected = waitFor(alice, "disconnect");
  await call("/auth/logout", "POST", a);
  assert.equal((await disconnected)[0], "io server disconnect");
  assert.equal((await call(base)).data[0].author.isOnline, true);
  await call("/auth/logout", "POST", other);
  assert.equal((await call(base)).data[0].author.isOnline, false);
  await User.updateOne({ _id: insertedIds[0] }, { isActive: false });
  await call(favoritesPath, "GET", b, undefined, 404);
  await call(profile, "GET", b, undefined, 404);
  await User.updateOne({ _id: insertedIds[1] }, { role: "admin" });
  assert.equal((await call(profile, "GET", b)).data.isActive, false);
  const report = (await call("/admin/comment-reports", "GET", b)).data[0];
  await call("/admin/comment-reports/" + report._id, "PATCH", b, { resolved: true });
  await call(path + "/pin", "PUT", b, { pinned: true });
  await call(path, "DELETE", b, undefined, 204);
  assert.equal((await call(base+"?focus="+reply._id)).focus,null);
  assert.equal((await call(song)).data.commentCount, 0);
  const third = await Song.collection.insertOne({ title: "Different", genre: "Pop", owner: insertedIds[1], audioFile });
  const updateLabels = "/songs/" + third.insertedId;
  const tags = Array.from({ length: 100 }, (_, i) => "tag-" + i);
  assert.deepEqual((await call(updateLabels, "PUT", b, { tags })).data.tags, tags);
  await call(updateLabels, "PUT", b, { tags: [...tags, "extra"] }, 400);
  await call(updateLabels, "PUT", b, { moods: ["unknown"] }, 400);
  const tagged = await call(updateLabels, "PUT", b, { moods: '["happy"]', tags: "Pop, pop, new" });
  assert.deepEqual(tagged.data.tags, ["pop", "new"]);
  assert.deepEqual(tagged.data.moods, ["happy"]);
  assert.ok((await call("/songs/labels")).data.tags.includes("new"));
  await call("/songs/trending?period=invalid", "GET", "", undefined, 400);
  const seed = { genre: "Jazz", moods: ["chill"], tags: ["coffee"] };
  await Song.updateMany({ _id: { $in: [insertedId, second.insertedId] } }, seed);
  await Favorite.create({ user: insertedIds[1], song: insertedId });
  await History.create({ user: insertedIds[1], song: insertedId, playbackId: "history01", listenedDuration: 31 });
  await History.create({ user: insertedIds[1], song: third.insertedId, playbackId: "history02",
    listenedAt: new Date(Date.now() - 36 * 3600000), listenedDuration: 31 });
  assert.equal((await call("/songs/trending?period=24h")).data[0].listeners, 1);
  assert.equal((await call("/songs?mood=chill&tag=Coffee")).data.length, 2);
  assert.equal((await call("/songs/me/recommendations", "GET", b)).data[0]._id, String(second.insertedId));
  const insights = (await call("/songs/me/listening-insights", "GET", b)).data;
  assert.equal(insights.recommendedSongs.length, 1);
  assert.ok(insights.topGenres.some(row => row.genre === "Jazz" && row.userListens === 1));
  await Favorite.create({ user: insertedIds[1], song: second.insertedId });
  const repeats = (await call("/songs/me/recommendations", "GET", b)).data;
  assert.equal(repeats.length, 3);
  assert.equal(repeats[0].genre, "Jazz");
  await Song.updateOne({ _id: insertedId }, { isDeleted: true });
  await call(base, "GET", "", undefined, 404);
  await Song.updateMany({}, { isDeleted: true });
  assert.deepEqual(await recommend(insertedIds[1], 10), []);
});
