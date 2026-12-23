import {partitioned} from "../config/database-manager.js";
import {combinedStats} from "../service/history-store.js";
import Album, { ACTIVE_ALBUM_FILTER } from "../model/album.model.js";
import Artist from "../model/artist.model.js";
import ListeningHistory from "../model/listeningHistory.model.js";
import Song from "../model/song.model.js";
import User from "../model/user.model.js";

const TIME_ZONE = "Asia/Bangkok";
const DAY_MS = 86_400_000;
const dateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const listenTotals = {
  listens: { $sum: 1 },
  listenedSeconds: { $sum: "$listenedDuration" },
};

const groupBySong = { $group: { _id: "$song", ...listenTotals } };
const rankByListens = { $sort: { listens: -1, _id: 1 } };

const songLookup = {
  $lookup: {
    from: Song.collection.name,
    localField: "_id",
    foreignField: "_id",
    pipeline: [
      { $project: { title: 1, artist: 1, coverImage: 1, genre: 1 } },
    ],
    as: "song",
  },
};

const getListeningStats = (from, to, limit) =>
  partitioned() ? combinedStats(from,to,limit,TIME_ZONE) : ListeningHistory.aggregate([
    { $match: { listenedAt: { $gte: from, $lt: to } } },
    {
      $facet: {
        summary: [
          { $group: { _id: "$user", ...listenTotals } },
          {
            $group: {
              _id: null,
              listens: { $sum: "$listens" },
              listenedSeconds: { $sum: "$listenedSeconds" },
              uniqueListeners: { $sum: 1 },
              repeatListeners: { $sum: { $cond: [{ $gte: ["$listens", 2] }, 1, 0] } },
            },
          },
          { $unset: "_id" },
        ],
        daily: [
          {
            $group: {
              _id: {
                date: {
                  $dateToString: { format: "%Y-%m-%d", date: "$listenedAt", timezone: TIME_ZONE },
                },
                user: "$user",
              },
              ...listenTotals,
            },
          },
          {
            $group: {
              _id: "$_id.date",
              listens: { $sum: "$listens" },
              listenedSeconds: { $sum: "$listenedSeconds" },
              uniqueListeners: { $sum: 1 },
            },
          },
          { $project: { _id: 0, date: "$_id", listens: 1, listenedSeconds: 1, uniqueListeners: 1 } },
        ],
        hourly: [
          {
            $group: {
              _id: { $hour: { date: "$listenedAt", timezone: TIME_ZONE } },
              ...listenTotals,
            },
          },
          { $project: { _id: 0, hour: "$_id", listens: 1, listenedSeconds: 1 } },
        ],
        topSongs: [
          groupBySong,
          rankByListens,
          { $limit: limit },
          songLookup,
          {
            $project: {
              _id: 0,
              songId: "$_id",
              song: { $ifNull: [{ $arrayElemAt: ["$song", 0] }, null] },
              listens: 1,
              listenedSeconds: 1,
            },
          },
        ],
        topGenres: [
          groupBySong,
          songLookup,
          { $unwind: "$song" },
          { $match: { "song.genre": { $type: "string", $ne: "" } } },
          {
            $group: {
              _id: "$song.genre",
              listens: { $sum: "$listens" },
              listenedSeconds: { $sum: "$listenedSeconds" },
            },
          },
          rankByListens,
          { $limit: limit },
          { $project: { _id: 0, genre: "$_id", listens: 1, listenedSeconds: 1 } },
        ],
      },
    },
  ]);

const parsePositiveInteger = (value, max) => {
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) return null;
  const number = Number(value);
  return number <= max ? number : null;
};

const emptyTotals = { listens: 0, listenedSeconds: 0 };

export const getDashboard = async (req, res) => {
  const days = parsePositiveInteger(req.query.days ?? "30", 90);
  const limit = parsePositiveInteger(req.query.limit ?? "10", 25);
  if (days === null || limit === null) {
    return res.status(400).json({ message: "days phải từ 1 đến 90 và limit phải từ 1 đến 25" });
  }

  const to = new Date();
  const today = new Date(`${dateFormatter.format(to)}T00:00:00+07:00`);
  const from = new Date(today.getTime() - (days - 1) * DAY_MS);
  const activeContent = { isDeleted: { $ne: true } };

  try {
    const [[stats], users, songs, albums, artists] = await Promise.all([
      getListeningStats(from, to, limit),
      User.countDocuments({}),
      Song.countDocuments(activeContent),
      Album.countDocuments(ACTIVE_ALBUM_FILTER),
      Artist.countDocuments(activeContent),
    ]);

    const dailyByDate = new Map(stats.daily.map((entry) => [entry.date, entry]));
    const hourlyByHour = new Map(stats.hourly.map((entry) => [entry.hour, entry]));

    res.set("Cache-Control", "private, no-store");
    return res.json({
      data: {
        period: { from, to, days, timeZone: TIME_ZONE },
        overview: { users, songs, albums, artists },
        listening: stats.summary[0] ?? { ...emptyTotals, uniqueListeners: 0, repeatListeners: 0 },
        daily: Array.from({ length: days }, (_, index) => {
          const date = dateFormatter.format(new Date(from.getTime() + index * DAY_MS));
          return dailyByDate.get(date) ?? { date, ...emptyTotals, uniqueListeners: 0 };
        }),
        hourly: Array.from({ length: 24 }, (_, hour) =>
          hourlyByHour.get(hour) ?? { hour, ...emptyTotals },
        ),
        topSongs: stats.topSongs,
        topGenres: stats.topGenres,
      },
    });
  } catch (error) {
    console.error("Không thể lấy thống kê dashboard", error);
    return res.status(500).json({ message: "Không thể lấy thống kê dashboard" });
  }
};
