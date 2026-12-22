import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, unlink } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import { MongoMemoryServer, MongoMemoryReplSet } from "mongodb-memory-server-core";
import jwt from "jsonwebtoken";
import { io } from "socket.io-client";
import rooms from "../routes/rooms.route.js";
import songs from "../routes/song.route.js";
import search from "../routes/search.route.js";
import { attachNotifications } from "../service/notification-socket.service.js";
import { analyzeSongAudio, ffmpegPath } from "../service/song-waveform.service.js";
import { encodeLocal } from "../service/audio-quality.service.js";
import { Room } from "../model/v3.model.js";
import User from "../model/user.model.js";
import Song from "../model/song.model.js";
import Artist from "../model/artist.model.js";
import Album from "../model/album.model.js";
import Playlist from "../model/playlist.model.js";
import History from "../model/listeningHistory.model.js";

test("V3 API and realtime",async t=>{
  const db = process.env.VERCEL==="1" ? await MongoMemoryReplSet.create({replSet:{count:1}}) : await MongoMemoryServer.create();
  const server = express().use(express.json()).use("/rooms",rooms).use("/songs",songs).use("/search",search)
    .listen(0,"127.0.0.1");
  const sockets = attachNotifications(server,"http://localhost:5173");
  t.after(async()=>{ await sockets.close(); await mongoose.disconnect(); await db.stop(); });
  await mongoose.connect(db.getUri());
  await Promise.all(Object.values(mongoose.models).map(m=>m.init()));
  process.env.JWT_SECRET="test-v3";
  const origin="http://127.0.0.1:"+server.address().port;
  const users = ["alpha","beta","gamma"].map(username=>({_id:new mongoose.Types.ObjectId(),
    email:username+"@example.org",username,isActive:true,role:"user"}));
  await User.collection.insertMany(users);
  const [a,b,c] = users.map(u=>String(u._id));
  const cookie = id=>"token="+jwt.sign({id},process.env.JWT_SECRET,{expiresIn:600});
  async function call(path,body,status=200,user=a,method=body?"POST":"GET") {
    const r = await fetch(origin+path,{method,headers:{cookie:user?cookie(user):"","Content-Type":"application/json"},
      body:JSON.stringify(body)});
    const value = r.status===204 ? {} : await r.json();
    if (!status) return r.status;
    assert.equal(r.status,status,path+" "+JSON.stringify(value));
    return value.data;
  }
  const artist = await Artist.create({name:"Đặng Minh"});
  const album = await Album.create({name:"Đêm mưa"});
  const song = await Song.create({owner:a,title:"Đường về",artistId:artist.id,albumId:album.id,trackNumber:1,
    lyrics:"Ánh nắng mùa hè",durationSeconds:50,audioFile:"https://test.public.blob.vercel-storage.com/songs/a/demo.mp3"});
  const second = await Song.create({owner:a,title:"Other",albumId:album.id,trackNumber:2,audioFile:song.audioFile});
  await Playlist.create({owner:a,name:"Đêm riêng",isPublic:false});
  await t.test("auth, validation and extended search",async()=>{
    for (const path of ["/search?q=abc","/rooms","/songs/"+song.id+"/playback-source"]) await call(path,undefined,401,null);
    await call("/search?q=..",undefined,400);
    await call("/search?q=ab&limit=21",undefined,400);
    for (const q of ["duong ve","duong ve!","dang minh","anh nang mua he","duong be"]) {
      const results = await call("/search?q="+encodeURIComponent(q));
      assert.equal(results.songs[0]?._id,song.id,q);
      assert.equal(results.songs[0].lyrics,undefined);
    }
    assert.equal((await call("/search?q=dem")).playlists.length,1);
    const data=await call("/search/suggestions?q=dem",undefined,200,b);
    assert.equal(data.playlists.length,0);
    assert.equal(data.albums[0]._id,album.id);
    assert.equal(data.songs[0].audioFile,undefined);
  });
  await t.test("search history is explicit, private and trends expose only catalog titles",async()=>{
    assert.equal((await call("/search/history")).length,0);
    for (const u of [a,b,c]) {
      await call("/search/history",{q:"duong ve"},204,u);
      await call("/search/history",{q:"private text"},204,u);
      if (u===a) assert.deepEqual(await call("/search/history",undefined,200,b),[]);
      if (u!==c) assert.deepEqual(await call("/search/trending"),[]);
    }
    await call("/search/history",{q:"Đường về"},204);
    assert.deepEqual(await call("/search/trending"),["Đường về"]);
    const h = await call("/search/history");
    assert.equal(h.length,2);
    await call("/search/history/"+h[0]._id,undefined,204,b,"DELETE");
    assert.equal((await call("/search/history")).length,2);
    await call("/search/history",undefined,204,a,"DELETE");
    assert.deepEqual(await call("/search/history"),[]);
  });
  await t.test("private room, simultaneous commands, votes, sync, transfer and expiry",async()=>{
    const client = async user=>{
      const socket=io(origin,{transports:["websocket"],extraHeaders:{cookie:cookie(user)},reconnection:false});
      t.after(()=>socket.disconnect());
      await once(socket,"connect",{signal:AbortSignal.timeout(4000)});
      return socket;
    };
    const host=await client(a), guest=await client(b);
    const changed = s=>once(s,"room:changed",{signal:AbortSignal.timeout(3000)}).then(([data])=>data);
    const created = await call("/rooms",{songId:song.id},201);
    const path = "/rooms/"+created._id;
    await call(path,undefined,404,b);
    await call(path+"/join",{invite:"x".repeat(32)},404,b);
    const joined=changed(host);
    let state = await call(path+"/join",{invite:created.invite},200,b);
    assert.equal(state.invite,undefined);
    assert.equal((await joined).action,"JOIN");
    const run=(action,params={},user=a,status=200)=>call(path+"/commands",{version:state.version,action,...params},status,user);
    await run("PLAY",{position:0},b,403);
    const play=changed(guest);
    state=await run("PLAY",{position:8});
    assert.equal((await play).version,state.version);
    assert.equal(state.playing,true);
    await run("SEEK",{position:51},a,400);
    state=await run("SEEK",{position:18});
    assert.equal(state.position,18);
    const codes=await Promise.all([run("ADD",{songId:song.id},b,0),run("ADD",{songId:song.id},b,0)]);
    assert.deepEqual(codes.sort(),[200,409]);
    state=await call(path);
    state=await run("ADD",{songId:second.id},b);
    state=await run("VOTE",{itemId:state.queue[2]._id},b);
    state=await run("NEXT");
    assert.equal(state.queue[0].song,second.id);
    state=await run("PAUSE",{position:0});
    assert.equal(state.playing,false);
    state=await run("TRANSFER",{userId:b});
    assert.equal(state.host,b);
    assert.equal(state.invite,undefined);
    await call(path+"/join",{invite:created.invite},404,c);
    const reaction=changed(guest);
    await call(path+"/reactions",{emoji:"🎵"},204);
    assert.equal((await reaction).reaction.emoji,"🎵");
    state=await run("KICK",{userId:a},b);
    await call(path,undefined,404,a);
    await run("CLOSE",{},b,204);
    await call(path,undefined,404,b);
    const stale=await call("/rooms",{},201);
    await Room.updateOne({_id:stale._id},{expires:new Date(0)});
    await call("/rooms/"+stale._id,undefined,404);
  });
  await t.test("measured audio, physical renditions, fallback and transitions",async()=>{
    const file="/uploads/songs/"+randomUUID()+".mp3";
    const local = url=>fileURLToPath(new URL(".."+url,import.meta.url));
    await mkdir(new URL("../uploads/songs/",import.meta.url),{recursive:true});
    execFileSync(ffmpegPath(),["-nostdin","-loglevel","error","-f","lavfi","-i","sine=duration=6",
      "-af","adelay=400:all=1,apad=pad_dur=0.6","-b:a","192k",local(file)]);
    t.after(()=>unlink(local(file)));
    const {analysis,durationSeconds}=await analyzeSongAudio(local(file));
    assert.ok(Number.isFinite(analysis.integratedLufs) && Number.isFinite(analysis.truePeakDbtp));
    assert.ok(Math.abs(analysis.leadingSilence-0.4)<0.05 && Math.abs(analysis.trailingSilence-0.6)<0.05);
    const variant=await encodeLocal(file,"DATA_SAVER");
    t.after(()=>unlink(local(variant.audioFile)));
    const track=await Song.create({owner:a,title:"Sound",audioFile:file,analysis,durationSeconds,variants:[variant]});
    const next=await Song.create({owner:a,title:"Sound 2",audioFile:file,analysis,durationSeconds});
    const path="/songs/"+track.id+"/playback-source";
    const result=await call(path+"?quality=DATA_SAVER");
    assert.equal(result.audioFile,variant.audioFile);
    assert.equal(result.normalization.mode,"TRACK");
    assert.ok(result.normalization.gainDb+result.analysis.truePeakDbtp<=-1);
    assert.equal((await call(path+"?quality=HIGH")).quality,"ORIGINAL");
    await call(path+"?quality=LOSSLESS",undefined,400);
    const plan=(fromSongId,toSongId)=>call("/songs/me/transition",{fromSongId,toSongId,maxSeconds:2});
    assert.equal((await plan(track.id,next.id)).mode,"CROSSFADE");
    assert.equal((await plan(track.id,track.id)).mode,"DIRECT");
    await Song.updateMany({_id:{$in:[song.id,second.id]}},{analysis,durationSeconds});
    assert.equal((await plan(song.id,second.id)).mode,"DIRECT");
    assert.equal((await call("/songs/"+song.id+"/playback-source?normalization=ALBUM")).normalization.mode,"ALBUM");
    const prepare = (...args)=>promisify(execFile)(process.execPath,["scripts/prepare-audio.js","--id="+next.id,...args],{
      env:{...process.env,MONGO_URI:db.getUri(),MONGODB_URI:db.getUri()},windowsHide:true,
    });
    await prepare();
    assert.equal((await Song.findById(next.id).select("+variants")).variants,undefined);
    await prepare("--apply");
    const generated=(await Song.findById(next.id).select("+variants")).variants;
    for (const v of generated) t.after(()=>unlink(local(v.audioFile)));
    assert.deepEqual(generated.map(v=>v.quality),["DATA_SAVER","STANDARD"]);
    const prepared=await call("/songs/"+next.id+"/playback-source?quality=STANDARD");
    assert.equal(prepared.quality,"STANDARD");
    assert.equal(await History.countDocuments(),0);
  });
});
