import rooms from "./routes/rooms.route.js";
import search from "./routes/search.route.js";
import express from "express";
import { createServer } from "node:http";
import { attachNotifications } from "./service/notification-socket.service.js";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import helmet from "helmet";
import cors from "cors";
import morgan from "morgan";
import connectDB from "./config/db.js";
import authRoutes from "./routes/auth.route.js";
import albumRoutes from "./routes/album.route.js";
import artistRoutes from "./routes/artist.route.js";
import songRoutes from "./routes/song.route.js";
import userRoutes from "./routes/user.route.js";
import playlists from "./routes/playlist.route.js";
import social from "./routes/social.route.js";
import adminRoutes from "./routes/admin.route.js";
dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;
const CLIENT_URL = new URL(process.env.CLIENT_URL || (process.env.VERCEL === "1"
  ? "https://letshearfe.vercel.app" : "http://localhost:5173")).origin;

app.use(helmet());
app.use(cors({ origin: CLIENT_URL, credentials: true,
  exposedHeaders: ["Accept-Ranges", "Content-Range", "Content-Length"] }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use((err, req, res, next) => {
  if (![400, 413].includes(err.status)) return next(err);
  res.status(err.status).json({ message: "Dữ liệu không hợp lệ hoặc quá lớn" });
});
app.use(morgan("dev", {
  skip: (req) => req.path.startsWith("/api/search") || /^\/api\/auth\/google\/callback\/?(?:\?|$)/i.test(req.originalUrl),
}));
app.use("/api", async (_req, res, next) => {
  try {
    await connectDB();
  } catch (error) {
    console.error("Không thể kết nối MongoDB", { name: error.name });
    return res.status(503).json({ message: "Cơ sở dữ liệu tạm thời không khả dụng" });
  }
  return next();
});
app.use(
  "/uploads",
  (_req, res, next) => {
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    next();
  },
  express.static(fileURLToPath(new URL("./uploads/", import.meta.url))),
);
app.use("/api/rooms", rooms);
app.use("/api/search", search);
app.use("/api/auth", authRoutes);
app.use("/api/albums", albumRoutes);
app.use("/api/artists", artistRoutes);
app.use("/api/playlists", playlists);
app.use("/api", social);
app.use("/api/songs", songRoutes);
app.use("/api/users", userRoutes);
app.use("/api/admin", adminRoutes);
app.get("/", (req, res) => {
  res.json({
    message: "Music Platform API is running!",
    mascotEngine: "ray-local-v4",
  });
});

const server = createServer(app);
attachNotifications(server, CLIENT_URL);
if (process.env.VERCEL !== "1") {
  server.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
  });
}

export default server;
