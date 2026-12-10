import mongoose from "mongoose";
const favoriteSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: [true, "Vui lòng nhập ID người dùng!"],
  },
  song: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Song",
    required: [true, "Vui lòng nhập ID bài hát!"],
  },
});
favoriteSchema.index({ user: 1, song: 1 }, { unique: true });
const Favorite = mongoose.model("Favorite", favoriteSchema);
export default Favorite;
