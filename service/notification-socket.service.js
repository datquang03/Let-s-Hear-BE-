import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import connectDB from "../config/db.js";
import User from "../model/user.model.js";
import { deliverChat } from "./room-chat.service.js";
import { readSession } from "./auth-session.service.js";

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

function deliver(room, listening, notificationId) {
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

async function publish(room, listening, notificationId) {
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

export function disconnectSession(key) {
  return publish("session:" + key);
}

export function chatChanged(signal) {
  return publish("chat", signal);
}

export function roomChanged(room, recipients, action, reaction) {
  return publish("listening", { recipients: [...new Set(recipients.map(String))],
    roomId: String(room._id), version: room.__v, action, reaction });
}
