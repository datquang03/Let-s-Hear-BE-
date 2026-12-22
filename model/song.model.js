import mongoose from "mongoose";

export const MAX_LYRICS_LENGTH = 20_000;
export const MAX_DESCRIPTION_LENGTH = 2_000;

const songSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, "Vui lòng nhập tên bài hát!"],
      trim: true,
      maxlength: [200, "Tên bài hát không được vượt quá 200 ký tự!"],
    },
    artist: {
      type: String,
      default: "Chưa có tên tác giả",
      trim: true,
      maxlength: 100,
    },
    artistId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Artist",
      index: true,
    },
    album: {
      type: String,
      default: "Chưa có tên album",
      trim: true,
      maxlength: 100,
    },
    albumId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Album",
      index: true,
    },
    discNumber: { type: Number, min: 1, validate: Number.isSafeInteger },
    trackNumber: { type: Number, min: 1, validate: Number.isSafeInteger },
    genre: {
      type: String,
      default: "",
      trim: true,
      maxlength: 50,
    },
    releaseDate: {
      type: Date,
      default: null,
    },
    coverImage: {
      type: String,
      default: null,
      maxlength: 2048,
    },
    audioFile: {
      type: String,
      required: [true, "Vui lòng tải lên tệp âm thanh!"],
      trim: true,
      maxlength: 2048,
    },
    duration: {
      type: String,
      default: "0:00",
      required: [true, "Vui lòng nhập thời lượng bài hát!"],
      validate: {
        validator: (value) =>
          /^\d{1,3}:[0-5]\d$/.test(value) ||
          /^\d{1,3}:[0-5]\d:[0-5]\d$/.test(value),
        message: "Thời lượng phải theo định dạng mm:ss hoặc hh:mm:ss",
      },
    },
    durationSeconds: { type: Number, min: 0, default: null },
    analysis: {
      version: Number, sampleRate:Number, channels:Number, bitrateKbps:Number,
      integratedLufs:Number, truePeakDbtp:Number, leadingSilence:Number, trailingSilence:Number,
    },
    variants: { type: [new mongoose.Schema({
      quality: { type:String, enum:["DATA_SAVER","STANDARD","HIGH"] },
      audioFile:String, bitrateKbps:Number, original:String, analysis: {
        integratedLufs:Number, truePeakDbtp:Number, sampleRate:Number, channels:Number,
        leadingSilence:Number, trailingSilence:Number,
      },
    },{_id:false})], default:undefined, select:false },
    peaks: { type: [Number], default: [] },
    moods: { type: [String], default: [], index: true },
    tags: { type: [String], default: [], index: true },
    lyrics: { type: String, default: null, maxlength: MAX_LYRICS_LENGTH },
    description: { type: String, default: null, maxlength: MAX_DESCRIPTION_LENGTH },
    format: {
      type: String,
      required: [true, "Vui lòng nhập định dạng tệp âm thanh!"],
      default: "mp3",
      lowercase: true,
      trim: true,
      match: /^[a-z0-9]{2,10}$/,
    },
    fileSize: {
      type: Number,
      default: 0,
      required: [true, "Vui lòng nhập dung lượng tệp âm thanh!"],
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "Dung lượng tệp phải là số nguyên byte",
      },
    },
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Vui lòng nhập ID người dùng sở hữu bài hát!"],
    },
    isDeleted: { type: Boolean, default: false },
    deleteAt: { type: Date, default: null },
  },
  { timestamps: true },
);

songSchema.index({ genre: 1 });
songSchema.index({ albumId: 1, discNumber: 1, trackNumber: 1, _id: 1 });
export const playable = {
  isDeleted: { $ne: true },
  audioFile: /^(?:\/uploads\/songs\/[\w-]+|https:\/\/[\w-]+\.public\.blob\.vercel-storage\.com\/songs\/[\w-]+\/[\w-]+)\.(?:mp3|aac|mp4|m4a)$/i,
};
const Song = mongoose.model("Song", songSchema);

export default Song;
