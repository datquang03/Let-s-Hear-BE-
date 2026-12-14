import mongoose from "mongoose";

export const ARTIST_PROFILE_TEXT = { realName: 120, nationality: 100, hometown: 120, biography: 5000 };

const artistSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    avatar: { type: String, default: null },
    realName: { type: String, default: null, maxlength: ARTIST_PROFILE_TEXT.realName },
    nationality: { type: String, default: null, maxlength: ARTIST_PROFILE_TEXT.nationality },
    hometown: { type: String, default: null, maxlength: ARTIST_PROFILE_TEXT.hometown },
    birthDate: { type: String, default: null, match: /^\d{4}-\d{2}-\d{2}$/ },
    biography: { type: String, default: null, maxlength: ARTIST_PROFILE_TEXT.biography },
    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true },
);

export default mongoose.model("Artist", artistSchema);
