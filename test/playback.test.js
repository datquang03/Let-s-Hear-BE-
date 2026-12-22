import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { MongoMemoryServer, MongoMemoryReplSet } from "mongodb-memory-server-core";
import songs from "../routes/song.route.js";
import social from "../routes/social.route.js";
import User from "../model/user.model.js";
import Song from "../model/song.model.js";
import Album from "../model/album.model.js";
import Artist from "../model/artist.model.js";
import Playlist from "../model/playlist.model.js";
import Favorite from "../model/favorite.model.js";
import History from "../model/listeningHistory.model.js";
import { Saved } from "../model/social.model.js";
import { Mix, Event, Hidden } from "../model/playback.model.js";

test("playback HTTP with isolated MongoDB", async t => {
  const db = process.env.TEST_REPLICA === "1" ? await MongoMemoryReplSet.create({ replSet:{count:1} }) : await MongoMemoryServer.create();
  const server = express().use(express.json()).use(social).use("/songs", songs).listen(0,"127.0.0.1");
  t.after(async () => { server.close(); await mongoose.disconnect(); await db.stop(); });
  await mongoose.connect(db.getUri());
  await Promise.all(Object.values(mongoose.models).map(m => m.init()));
  process.env.JWT_SECRET = "only-tests";
  const oid = () => new mongoose.Types.ObjectId();
  const owner = oid(), other = oid();
  await User.collection.insertMany([owner,other].map((_id,i) => ({
    _id, username: "account"+i, email: i+"@example.org", role: i ? "user":"admin", isActive:true,
  })));
  async function call(path, body, status = 200, method = "POST", user = owner) {
    const cookie = user ? "token=" + jwt.sign({ id:String(user) },process.env.JWT_SECRET) : "";
    const r = await fetch("http://127.0.0.1:"+server.address().port+path, {
      headers: { cookie, "Content-Type":"application/json" }, method, body: JSON.stringify(body),
    });
    const result = r.status === 204 ? {} : await r.json();
    if (status === null) return r.status;
    assert.equal(r.status,status,path+" "+JSON.stringify(result));
    return result;
  }
  const albumId = (await Album.create({ name:"Test" }))._id;
  const artistId = (await Artist.create({ name:"Artist" }))._id;
  const audioFile = "https://test.public.blob.vercel-storage.com/songs/test/sample.mp3";
  const insert = async fields => String((await Song.collection.insertOne({ audioFile, owner, title:"Song", ...fields })).insertedId);
  const a = await insert({ genre:"Jazz", moods:["chill"], albumId, artistId });
  const url = "/songs/me/recommendations/context";
  let seq = 0;
  const request = (extra = {}) => ({ sessionId:"s"+(++seq), context:{type:"SINGLE"}, currentSongId:a, ...extra });
  const keys = r => r.data.map(s => s._id);
  const mix = async extra => keys(await call(url,request(extra)));
  await t.test("anonymous and invalid input", async () => {
    await call(url,request(),401,"POST",null);
    for (const extra of [{limit:31},{seedSongIds:[{}]},{excludeSongIds:Array(501).fill(a)}])
      await call(url,request(extra),400);
  });
  await t.test("single track, deleted and missing audio", async () => {
    assert.deepEqual(await mix(),[]);
    await insert({ genre:"Jazz", isDeleted:true });
    await insert({ genre:"Jazz", audioFile:"" });
    await insert({ genre:"Jazz", audioFile:"/uploads/songs/nonexistent-fixture.mp3" });
    assert.deepEqual(await mix(),[]);
  });
  const b = await insert({ genre:"Jazz" }), c = await insert({ moods:["chill"] });
  await t.test("three tracks, cold start, genre and mood, exclusions", async () => {
    assert.deepEqual(await mix(),[b,c]);
    assert.deepEqual(await mix({excludeSongIds:[b],recentlyPlayedIds:[c]}),[]);
  });
  await t.test("cursor ownership, context, race, exhaustion, expiry", async () => {
    const first = request({limit:1});
    const page = await call(url,first);
    const next = {...first,cursor:page.pagination.nextCursor};
    await call(url,next,409,"POST",other);
    await call(url,{...next,context:{type:"SEARCH"}},409);
    await call(url,{...next,cursor:"invalid"},409);
    const last = await call(url,next);
    assert.deepEqual([...keys(page),...keys(last)],[b,c]);
    assert.equal(last.pagination.hasMore,false);
    await call(url,next,409);
    const exp = request({limit:1});
    exp.cursor = (await call(url,exp)).pagination.nextCursor;
    await Mix.updateOne({sessionId:exp.sessionId},{expires:new Date(0)});
    await call(url,exp,409);
    const race = request({limit:1});
    race.cursor = (await call(url,race)).pagination.nextCursor;
    assert.deepEqual((await Promise.all([call(url,race,null),call(url,race,null)])).sort(),[200,409]);
  });
  const d = await insert({ genre:"Pop", albumId, artistId });
  const e = await insert({ genre:"Pop" });
  const playlist = await Playlist.create({ owner, name:"Mix", songs:[{song:a},{song:d}] });
  const ctx = (type,id) => ({context:{type,id}});
  await t.test("album, artist, playlist and saved access", async () => {
    for (const input of [ctx("ALBUM",albumId),ctx("PLAYLIST",playlist.id)]) {
      const result = await mix(input);
      assert.ok(result.includes(e) && result.includes(b) && !result.includes(d));
    }
    assert.ok((await mix(ctx("ARTIST",artistId))).includes(e));
    await call(url,request(ctx("PLAYLIST",playlist.id)),404,"POST",other);
    const saved = request(ctx("SAVED_PLAYLIST",playlist.id));
    await playlist.set({isPublic:true}).save();
    await call(url,saved,404,"POST",other);
    await Saved.create({user:other,playlist:playlist.id});
    assert.ok(keys(await call(url,saved,200,"POST",other)).includes(e));
  });
  await t.test("favorites and private undo",async () => {
    await Favorite.insertMany([a,d].map(song => ({user:owner,song})));
    assert.ok((await mix(ctx("FAVORITES"))).includes(e));
    const path = "/songs/"+b+"/not-interested";
    await call(path,{},204,"PUT");
    assert.deepEqual(await mix(),[c]);
    assert.equal((await call("/songs/me/not-interested",undefined,200,"GET",other)).data.length,0);
    await call(path,undefined,204,"DELETE");
    assert.deepEqual(await mix(),[b,c]);
  });
  await t.test("album fallback, admin order and duplicate positions",async () => {
    const path = "/songs/album/"+albumId;
    assert.deepEqual(keys(await call(path,undefined,200,"GET")),[a,d]);
    const tracks = [a,d].map(songId => ({songId,trackNumber:1}));
    await call(path+"/order",{tracks},400,"PUT");
    tracks[0].discNumber = 2;
    await call(path+"/order",{tracks},403,"PUT",other);
    await call(path+"/order",{tracks},204,"PUT");
    assert.deepEqual(keys(await call(path,undefined,200,"GET")),[d,a]);
  });
  await t.test("event replay, skip penalty, preload and official listens",async () => {
    const path = "/songs/me/playback-events";
    const event = {songId:b,eventId:"first",playbackId:"playback1",eventType:"START",playedSeconds:8};
    await call(path,event,204);
    await call("/songs/"+b,undefined,200,"GET");
    event.eventType = "SKIP";
    await call(path,event,204);
    await call(path,event,204);
    assert.equal(await Event.countDocuments(),1);
    assert.deepEqual(await mix(),[b,c]);
    for (const n of [2,3]) await call(path,{...event,eventId:"event"+n,playbackId:"playback"+n},204);
    assert.deepEqual(await mix(),[c,b]);
    assert.equal(await History.countDocuments(),0);
    const listens = "/songs/"+c+"/listens";
    await call(listens,{playbackId:"playback4",listenedDuration:29},400);
    for (const hasCounted of [false,true])
      assert.equal((await call(listens,{playbackId:"playback4",listenedDuration:30})).data.hasCounted,hasCounted);
    assert.deepEqual(await mix(),[b]);
  });
  await t.test("restore duplicates, deleted song, account isolation, stale version",async () => {
    const path = "/me/playback-session";
    const body = {deviceId:"phone",context:{type:"SINGLE"},currentQueueItemId:"q2",
      queue:[a,a,b].map((songId,i) => ({songId,queueItemId:"q"+i}))};
    const {version} = (await call(path,body,200,"PUT")).data;
    await call(path,body,409,"PUT");
    assert.equal((await call(path,undefined,200,"GET",other)).data,null);
    await Song.updateOne({_id:b},{isDeleted:true});
    const {snapshot} = (await call(path,undefined,200,"GET")).data;
    assert.deepEqual(snapshot.queue,body.queue.slice(0,2));
    assert.equal(snapshot.currentQueueItemId,null);
    const updated = await call(path,{...body,version,deviceId:"pc"},200,"PUT");
    await call(path,{version},409,"DELETE");
    await call(path,{version:updated.data.version},204,"DELETE");
  });
  await t.test("large favorite sample, completion, indexed album lookup",async () => {
    const favorites = Array.from({length:320}, () => ({_id:oid(),audioFile,genre:"Ambient",owner}));
    await Song.collection.insertMany(favorites);
    await Favorite.insertMany(favorites.map(s => ({user:other,song:s._id})));
    const related = await insert({genre:"Ambient"});
    const result = await call(url,request(ctx("FAVORITES")),200,"POST",other);
    assert.deepEqual(keys(result),[related]);
    await call("/songs/me/playback-events",{songId:related,eventType:"COMPLETE",
      eventId:"finished",playbackId:"finished1",playedSeconds:180},204);
    assert.equal(await Event.countDocuments({eventType:"COMPLETE"}),1);
    const plan = await Song.find({albumId}).sort({discNumber:1,trackNumber:1,_id:1}).explain("executionStats");
    assert.equal(plan.executionStats.nReturned,2);
    assert.ok(plan.executionStats.totalDocsExamined <= 2);
  });
  const anchor = await insert({ genre:"Fusion", artistId, albumId, artist:"Old", album:"Old" });
  const matches = [];
  for (let i = 0; i < 6; i++) matches.push(await insert({ genre:"Fusion", artistId, albumId,
    artist:"Old", album:"Old", moods:["chill"], releaseDate:new Date() }));
  await t.test("lost response, parallel retry, changed payload and account isolation", async () => {
    const body = request({currentSongId:anchor,requestId:"batch1",limit:1});
    const [first, retry] = await Promise.all([call(url,body),call(url,body)]);
    assert.deepEqual(first,retry);
    assert.equal(first.data[0].artist,"Artist");
    assert.equal(first.data[0].album,"Test");
    assert.equal(first.data[0].recommendation.reason,"SAME_GENRE");
    await call(url,{...body,limit:2},409);
    const next = {...body,requestId:"batch2",cursor:first.pagination.nextCursor};
    await call(url,next,409,"POST",other);
    const secondPage = await call(url,next);
    assert.deepEqual(await call(url,next),secondPage);
    assert.notEqual(keys(first)[0],keys(secondPage)[0]);
    await call(url,body,409);
    await Hidden.create({user:owner,song:keys(secondPage)[0]});
    assert.deepEqual(keys(await call(url,next)),[]);
    await Hidden.deleteOne({user:owner,song:keys(secondPage)[0]});
  });
  await t.test("adaptive rank demotes early skips before pending pool is exhausted", async () => {
    await Favorite.create({user:owner,song:anchor});
    await call("/songs/me/playback-events",{eventType:"REPLAY",eventId:"fusion-replay",
      playbackId:"fusion-listen",sessionId:"playerA",songId:anchor},204);
    const body = request({currentSongId:anchor,limit:1,playbackSessionId:"playerA"});
    const first = await call(url,body);
    const pending = (await Mix.findOne({sessionId:body.sessionId})).pending;
    assert.ok(pending.length >= 3);
    for (let i=0;i<3;i++) await call("/songs/me/playback-events",{
      eventId:"adaptive"+i,playbackId:"adaptive"+i,sessionId:"playerA",
      songId:pending[0],eventType:"SKIP",playedSeconds:3,
    },204);
    const next = await call(url,{...body,cursor:first.pagination.nextCursor});
    assert.equal(next.data.length,1);
    assert.ok(![...keys(first),pending[0]].includes(keys(next)[0]));
    const home = keys(await call("/songs/me/recommendations?limit=30",undefined,200,"GET"));
    assert.ok(home.includes(pending[1]));
    assert.ok(!home.includes(pending[0]) || home.indexOf(pending[0]) > home.indexOf(pending[1]));
  });
  await t.test("radio seed remains fixed and smart shuffle respects playlist visibility",async () => {
    const radio = "/songs/"+anchor+"/radio";
    const body = {sessionId:"radio",limit:2};
    const page = await call(radio,body);
    assert.equal(page.meta.mode,"RADIO");
    assert.equal(page.data.length,2);
    const next = await call(radio,{...body,cursor:page.pagination.nextCursor,currentSongId:e});
    assert.ok(next.data.length && next.data.every(s => s.genre === "Fusion"));
    await call("/songs/"+oid()+"/radio",body,404);
    const smart = "/songs/me/smart-shuffle";
    const input = request(ctx("PLAYLIST",playlist.id));
    const before = await Playlist.findById(playlist.id).lean();
    const r = await call(smart,input);
    assert.equal(r.meta.mode,"SMART_SHUFFLE");
    assert.ok(!keys(r).some(k => [a,d].includes(k)));
    assert.deepEqual((await Playlist.findById(playlist.id).lean()).songs,before.songs);
    await playlist.set({isPublic:false}).save();
    await call(smart,input,404,"POST",other);
    await call(smart,request(),400);
  });
  await t.test("personal mixes, event types and no implicit listens",async () => {
    const count = await History.countDocuments();
    for (const eventType of ["PLAY_NEXT","ADD_TO_PLAYLIST"])
      await call("/songs/me/playback-events",{eventType,eventId:eventType,playbackId:"test-actions",songId:anchor},204);
    for (const kind of ["DAILY","DISCOVER","CHILL","NEW","FAVORITE_ARTISTS","ON_REPEAT","REDISCOVER"]) {
      const r = await call("/songs/me/mixes/"+kind,{limit:3});
      assert.equal(r.meta.kind,kind);
      assert.ok(r.data.length <= 3);
      if (kind === "NEW") assert.ok(keys(r).length && keys(r).every(k => matches.includes(k)));
      if (kind === "CHILL") assert.ok(r.data.every(s => s.moods.includes("chill")));
      if (kind === "DISCOVER") assert.ok(!keys(r).some(k => [a,d,c].includes(k)));
    }
    await call("/songs/me/mixes/INVALID",{},400);
    assert.equal(await History.countDocuments(),count);
  });
  await t.test("restore filters hidden automatic items only and drops consumed cursor",async () => {
    const path = "/me/playback-session";
    const source = request({currentSongId:anchor,limit:1});
    const page = await call(url,source);
    const songId = keys(page)[0];
    const body = {deviceId:"mobile",context:source.context,recommendationSessionId:source.sessionId,
      nextCursor:page.pagination.nextCursor,historyIds:[a,b],originalOrderIds:[a,d,a],
      currentQueueItemId:"manual",queue:[
        {songId,queueItemId:"manual",lane:"playNextQueue",originalIndex:0,sourceType:"SINGLE"},
        {songId,queueItemId:"auto",lane:"autoplayQueue"},
        {songId,queueItemId:"autoplayQueue_legacy"}]};
    await call(path,{...body,queue:[{songId,queueItemId:"bad",lane:"unsafe"}]},400,"PUT");
    const saved = (await call(path,body,200,"PUT")).data;
    assert.equal(saved.snapshot.nextCursor,body.nextCursor);
    await call(url,{...source,cursor:body.nextCursor});
    await Hidden.create({user:owner,song:songId});
    const restored = (await call(path,undefined,200,"GET")).data.snapshot;
    assert.deepEqual(restored.queue,body.queue.slice(0,1));
    assert.deepEqual(restored.historyIds,[a]);
    assert.deepEqual(restored.originalOrderIds,[a,d,a]);
    assert.equal(restored.nextCursor,undefined);
    await call(path,{version:saved.version},204,"DELETE");
  });
  await t.test("database failures fail closed",async t => {
    t.mock.method(Hidden,"distinct",async () => { throw new Error("private details"); });
    const r = await call(url,request(),500);
    assert.ok(!JSON.stringify(r).includes("private details"));
  });
});
