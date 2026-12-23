import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import connectDB from "../config/db.js";
import User from "../model/user.model.js";
import { deliverChat } from "./room-chat.service.js";
import { deliverMascot } from "./mascot.service.js";
import { Room } from "../model/v3.model.js";
import { Presence } from "../model/live-room.model.js";
import { clearSessionPresence, presenceSnapshot, sweepPresence } from "./live-presence.service.js";
import { readSession } from "./auth-session.service.js";

import {Recap,sweepRecaps} from "./party-recap.service.js";
import {sweepPolls} from "./room-poll.service.js";

let io;
const distributed = process.env.VERCEL === "1";
const Signal = mongoose.model("NotificationSignal", new mongoose.Schema({
  room: String, listening: Object, notificationId: String,
  createdAt: { type: Date, default: Date.now, expires: 300 },
}));

export function issueSocketTicket(req, res) {
  const { id, key, exp } = readSession(req);
  // Use sub instead of id so this credential cannot authenticate REST requests.
  const ticket = jwt.sign({ sub: id, key, sessionExpiry: exp }, process.env.JWT_SECRET,
    { audience: "notification-socket", expiresIn: "30s" });
  res.json({ ticket });
}

function socketSession(socket) {
  const ticket = socket.handshake.auth?.ticket;
  if (!ticket) return readSession(socket.request);
  const claims = jwt.verify(ticket, process.env.JWT_SECRET, { audience: "notification-socket" });
  return { id: claims.sub, key: claims.key, exp: claims.sessionExpiry };
}

async function deliverSocial(kind, signal) {
  const { recipients, ...payload } = signal;
  const room=kind==="recap"
    ? await Recap.findOne({_id:payload.roomId,expires:{$gt:new Date()}}).select("members").lean()
    : await Room.findOne({_id:payload.roomId,closing:null,expires:{$gt:new Date()}}).select("members").lean();
  if (!room) return;
  const members=new Set(room.members.map(String));
  if (payload.reaction && !members.has(String(payload.reaction.user))) return;
  const targets=(recipients??[...members]).filter(uid=>members.has(uid));
  const active=await User.distinct("_id",{_id:{$in:targets},isActive:true});
  if (!active.length) return;
  if (kind==="presence") payload.members=payload.members.filter(m=>members.has(m.userId));
  io.to(active.map(user=>"user:"+user)).emit(kind==="listening"?"room:changed":"room:"+kind,payload);
}

export async function publishMascot(signal) {
  if (distributed) await Signal.create({room:"mascot",listening:signal});
  if (io) await deliverMascot(io,signal);
}

function deliver(room, listening, notificationId) {
  if (room==="mascot") return deliverMascot(io,listening).catch(error=>{
    if (error.httpStatus!==404) console.error("Mascot signal",error.name);
  });
  if (room==="poll" || room==="recap" || room==="presence" || (room==="listening" && listening?.action==="REACTION")) {
    return deliverSocial(room,listening).catch(error=>console.error("Live signal",error.name));
  }
  if (room === "chat") {
    return deliverChat(io, listening).catch(error => console.error("Chat signal", error.name));
  }
  if (listening) {
    const { recipients, ...payload } = listening;
    return io.to(recipients.map(user => "user:" + user)).emit("room:changed", payload);
  }
  if (room.startsWith("session:")) io.in(room).disconnectSockets(true);
  else {
    io.to(room).emit("notifications:changed");
    if (notificationId) io.to(room).emit("notifications:new", { id: notificationId });
  }
}

let stream;
function watchSignals() {
  if (stream) return;
  const watcher = Signal.collection.watch([{ $match: { operationType: "insert" } }]);
  stream = watcher;
  watcher.on("change", ({ fullDocument }) => deliver(fullDocument.room, fullDocument.listening, fullDocument.notificationId));
  watcher.on("error", error => {
    console.error("Notification stream", error.name);
    if (stream === watcher) {
      stream = undefined;
      io.disconnectSockets(false);
    }
  });
}

export async function publish(room, listening, notificationId) {
  if (!distributed) return io && deliver(room, listening, notificationId);
  try {
    await Signal.create({ room, listening, notificationId });
  } catch (error) {
    console.error("Notification signal", error.name);
    if (io) deliver(room, listening, notificationId);
  }
}

export function attachNotifications(server, origin) {
  io = new Server(server, {
    cors: { origin, credentials: true },
    allowRequest: ({ headers }, done) => done(null, !headers.origin || headers.origin === origin),
  });
  let working=false;
  const worker=setInterval(async()=>{
    if (working || mongoose.connection.readyState!==1) return;
    working=true;
    try { await sweepPolls(publish); await sweepRecaps(publish); }
    catch(error) { console.error("Party cleanup",error.name); }
    finally { working=false; }
  },1000);
  worker.unref();
  server.once("close",()=>clearInterval(worker));
  let sweeping=false;
  const timer=setInterval(async()=>{
    if (sweeping || mongoose.connection.readyState!==1 || !io.of("/").sockets.size) return;
    sweeping=true;
    try { await sweepPresence(presenceChanged); }
    catch (error) { console.error("Presence cleanup",error.name); }
    finally { sweeping=false; }
  },5000);
  timer.unref();
  server.once("close",()=>clearInterval(timer));
  io.use(async (socket, next) => {
    try {
      const session = socketSession(socket);
      if (!session || !Number.isFinite(session.exp) || session.exp * 1000 <= Date.now()) {
        return next(new Error("Unauthorized"));
      }
      await connectDB();
      const user = await User.exists({ _id: session.id, isActive: true });
      if (!user) return next(new Error("Unauthorized"));
      socket.data.session = session;
      next();
    } catch {
      next(new Error("Authentication unavailable"));
    }
  });
  io.on("connection", socket => {
    if (distributed) {
      watchSignals();
      socket.once("disconnect", () => {
        if (io.of("/").sockets.size) return;
        const current = stream;
        stream = undefined;
        current?.close().catch(error => console.error("Stream close", error.name));
      });
    }
    const { id, key, exp } = socket.data.session;
    socket.join(["user:" + id, "session:" + key]);
    // Remembered sessions can outlast Node's maximum timeout.
    let timer;
    function checkExpiry() {
      const remaining = exp * 1000 - Date.now();
      if (remaining <= 0) return socket.disconnect(true);
      timer = setTimeout(checkExpiry, Math.min(remaining, 2_147_483_647));
    }
    socket.once("disconnect", () => clearTimeout(timer));
    checkExpiry();
  });
  return io;
}

export function notificationsChanged(recipient, notificationId) {
  return publish("user:" + recipient, undefined, notificationId?.toString());
}

export async function disconnectSession(key) {
  await publish("session:" + key);
  await clearSessionPresence(key,presenceChanged);
}

export function chatChanged(signal) {
  return publish("chat", signal);
}

export function presenceChanged(snapshot) {
  return publish("presence",{...snapshot,recipients:snapshot.members.map(m=>m.userId)});
}

export async function roomChanged(room, recipients, action, reaction) {
  if (action==="CLOSE") await Presence.deleteOne({_id:room._id});
  if (["KICK","LEAVE","JOIN"].includes(action)) {
    await presenceSnapshot(room._id,null,presenceChanged);
  }
  return publish("listening", { recipients: [...new Set(recipients.map(String))],
    roomId: String(room._id), version: room.__v, action, reaction });
}
