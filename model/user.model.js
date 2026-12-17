import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: [true, "Vui lòng nhập tên người dùng!"],
      trim: true,
      minlength: [3, "Tên người dùng phải có ít nhất 3 ký tự!"],
      maxlength: [30, "Tên người dùng không được vượt quá 30 ký tự!"],
      unique: [true, "Đã tồn tại tên người dùng này, vui lòng chọn tên khác!"],
    },
    email: {
      type: String,
      required: [true, "Vui lòng nhập email!"],
      match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
      unique: [true, "Đã tồn tại email này, vui lòng chọn email khác!"],
      lowercase: true,
      trim: true,
    },
    pendingEmail: {
      type: String,
      match: /^[\w-\.]+@([\w-]+\.)+[\w-]{2,4}$/,
      lowercase: true,
      trim: true,
      select: false,
    },
    password: {
      type: String,
      required: [function () { return !this.googleSubject; }, "Vui lòng nhập mật khẩu!"],
      match: [
        /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/,
        "Mật khẩu cần ít nhất 8 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt (@$!%*?&).",
      ],
      select: false,
    },
    isEmailVerified: { type: Boolean, default: true },
    googleSubject: { type: String, select: false },
    emailVerificationTokenHash: { type: String, select: false },
    emailVerificationExpiresAt: { type: Date, select: false },
    emailVerificationSentAt: { type: Date, select: false },
    passwordResetOtpHash: { type: String, select: false },
    passwordResetOtpExpiresAt: { type: Date, select: false },
    passwordResetOtpSentAt: { type: Date, select: false },
    passwordResetOtpAttempts: { type: Number, default: 0, select: false },
    passwordResetTokenHash: { type: String, select: false },
    passwordResetTokenExpiresAt: { type: Date, select: false },
    avatar: {
      type: String,
      default: null,
    },
    role: { type: String, enum: ["user", "admin"], default: "user" },
    isActive: { type: Boolean, default: true },
    shareListening: { type: Boolean, default: false },
    shareFavorites: { type: Boolean, default: false },
    presence: {
      type: [new mongoose.Schema({ key: String, until: Date }, { _id: false })],
      select: false,
      default: undefined,
    },
  },
  { timestamps: true },
);

export function online(user) {
  return user?.isActive !== false && !!user?.presence?.some(({ until }) => until > Date.now());
}

userSchema.virtual("isOnline").get(function () { return online(this); });
userSchema.set("toJSON", {
  transform(doc, result) {
    result.isOnline = doc.isOnline;
    delete result.presence;
    return result;
  },
});

export function publicUser(user) {
  if (!user) return null;
  const { _id, username, avatar, role } = user;
  return { _id, username, avatar, role, isOnline: online(user) };
}

userSchema.index({ googleSubject: 1 }, { unique: true, sparse: true });

const User = mongoose.model("User", userSchema);

export default User;
