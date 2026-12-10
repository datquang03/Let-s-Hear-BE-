import User from "../model/user.model.js";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "crypto";
import {
  sendEmailVerificationLink,
  sendPasswordResetOtp,
} from "../service/email.service.js";

const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
const EMAIL_VERIFICATION_RESEND_COOLDOWN_MS = 60 * 1000;
const RESET_OTP_TTL_MS = 10 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 10 * 60 * 1000;
const RESET_OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_RESET_OTP_ATTEMPTS = 5;

const hashResetValue = (purpose, email, value) => {
  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET chưa được cấu hình");
  }
  return createHmac("sha256", process.env.JWT_SECRET)
    .update(`${purpose}:${email}:${value}`)
    .digest("hex");
};

const isMatchingHash = (storedHash, candidateHash) => {
  if (
    typeof storedHash !== "string" ||
    !/^[a-f0-9]{64}$/i.test(storedHash) ||
    !/^[a-f0-9]{64}$/i.test(candidateHash)
  ) {
    return false;
  }
  return timingSafeEqual(
    Buffer.from(storedHash, "hex"),
    Buffer.from(candidateHash, "hex"),
  );
};

const normalizeEmail = (email) =>
  typeof email === "string" ? email.trim().toLowerCase() : "";

const hashEmailVerificationToken = (token) =>
  createHash("sha256").update(token).digest("hex");

const createEmailVerificationToken = (user) => {
  const token = randomBytes(32).toString("hex");
  user.emailVerificationTokenHash = hashEmailVerificationToken(token);
  user.emailVerificationExpiresAt = new Date(
    Date.now() + EMAIL_VERIFICATION_TTL_MS,
  );
  user.emailVerificationSentAt = new Date();
  return token;
};

const escapeHtml = (value) =>
  value.replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });

const sendEmailVerificationResult = (res, status, title, message) => {
  const isSuccess = status >= 200 && status < 300;
  const icon = isSuccess
    ? `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="m13 25 7 7 16-17" /></svg>`
    : `<span aria-hidden="true">!</span>`;
  const homeUrl = escapeHtml(process.env.CLIENT_URL || "/");
  const safeTitle = escapeHtml(title);
  const safeMessage = escapeHtml(message);

  return res.status(status).type("html").send(`<!doctype html>
    <html lang="vi">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <meta name="theme-color" content="#111827">
        <title>${safeTitle} | Let's Hear</title>
        <style>
          * { box-sizing: border-box; }
          body {
            min-height: 100vh;
            margin: 0;
            display: grid;
            place-items: center;
            padding: 28px 18px;
            color: #172033;
            font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
            background: radial-gradient(ellipse at 18% 12%, #e4e3ff 0, transparent 38%),
                        radial-gradient(ellipse at 88% 90%, #d8f6f1 0, transparent 36%),
                        #f4f6fb;
          }
          .card {
            position: relative;
            width: min(100%, 480px);
            overflow: hidden;
            padding: 42px 38px 34px;
            text-align: center;
            background: rgba(255, 255, 255, .96);
            border: 1px solid rgba(226, 231, 241, .9);
            border-radius: 24px;
            box-shadow: 0 28px 80px rgba(31, 41, 74, .14);
            animation: card-enter .7s cubic-bezier(.2,.8,.2,1) both;
          }
          .card::before {
            position: absolute;
            top: 0;
            right: 0;
            left: 0;
            height: 5px;
            content: "";
            background: linear-gradient(90deg, #6d5dfc, #39c6b5);
          }
          .brand {
            margin: 0 0 30px;
            color: #5145cd;
            font-size: 13px;
            font-weight: 800;
            letter-spacing: 3px;
          }
          .status-icon {
            width: 82px;
            height: 82px;
            display: grid;
            place-items: center;
            margin: 0 auto 24px;
            color: ${isSuccess ? "#087f68" : "#b45309"};
            background: ${isSuccess ? "#dff8ef" : "#fff3d8"};
            border-radius: 50%;
            animation: icon-pop .65s .15s cubic-bezier(.2,1.4,.4,1) both;
          }
          .status-icon svg {
            width: 44px;
            height: 44px;
            fill: none;
            stroke: currentColor;
            stroke-width: 4;
            stroke-linecap: round;
            stroke-linejoin: round;
          }
          .status-icon svg path {
            stroke-dasharray: 40;
            stroke-dashoffset: 40;
            animation: draw-check .55s .65s ease-out forwards;
          }
          .status-icon span {
            font-size: 42px;
            font-weight: 700;
            line-height: 1;
          }
          .eyebrow {
            margin: 0 0 10px;
            color: ${isSuccess ? "#087f68" : "#b45309"};
            font-size: 11px;
            font-weight: 800;
            letter-spacing: 1.8px;
            text-transform: uppercase;
            animation: fade-up .55s .2s both;
          }
          h1 {
            margin: 0;
            color: #172033;
            font-size: clamp(25px, 6vw, 32px);
            line-height: 1.2;
            letter-spacing: -.7px;
            animation: fade-up .55s .3s both;
          }
          .message {
            margin: 15px 0 28px;
            color: #657187;
            font-size: 15px;
            line-height: 1.75;
            animation: fade-up .55s .4s both;
          }
          .button {
            display: inline-flex;
            min-height: 48px;
            align-items: center;
            justify-content: center;
            padding: 0 24px;
            color: #fff;
            font-size: 14px;
            font-weight: 700;
            text-decoration: none;
            background: linear-gradient(110deg, #5b50df, #7066ed);
            border-radius: 12px;
            box-shadow: 0 8px 20px rgba(91, 80, 223, .24);
            transition: transform .2s ease, box-shadow .2s ease;
            animation: fade-up .55s .5s both;
          }
          .button:hover {
            transform: translateY(-2px);
            box-shadow: 0 12px 25px rgba(91, 80, 223, .3);
          }
          .fine-print {
            margin: 28px 0 0;
            padding-top: 20px;
            color: #9aa3b2;
            font-size: 12px;
            line-height: 1.6;
            border-top: 1px solid #edf0f5;
          }
          @keyframes card-enter {
            from { opacity: 0; transform: translateY(18px) scale(.985); }
            to { opacity: 1; transform: translateY(0) scale(1); }
          }
          @keyframes icon-pop {
            from { opacity: 0; transform: scale(.55) rotate(-12deg); }
            to { opacity: 1; transform: scale(1) rotate(0); }
          }
          @keyframes draw-check { to { stroke-dashoffset: 0; } }
          @keyframes fade-up {
            from { opacity: 0; transform: translateY(10px); }
            to { opacity: 1; transform: translateY(0); }
          }
          @media (max-width: 520px) {
            .card { padding: 36px 24px 28px; border-radius: 20px; }
          }
          @media (prefers-reduced-motion: reduce) {
            *, *::before, *::after {
              animation-duration: .01ms !important;
              animation-iteration-count: 1 !important;
              scroll-behavior: auto !important;
              transition-duration: .01ms !important;
            }
          }
        </style>
      </head>
      <body>
        <main class="card" role="${isSuccess ? "status" : "alert"}">
          <p class="brand">LET'S HEAR</p>
          <div class="status-icon">${icon}</div>
          <p class="eyebrow">${isSuccess ? "TÀI KHOẢN ĐÃ SẴN SÀNG" : "CẦN THÊM THAO TÁC"}</p>
          <h1>${safeTitle}</h1>
          <p class="message">${safeMessage}</p>
          <a class="button" href="${homeUrl}">Quay lại Let's Hear</a>
          <p class="fine-print">Bạn có thể đóng trang này sau khi hoàn tất.</p>
        </main>
      </body>
    </html>`);
};

const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
};
const DEFAULT_COOKIE_AGE_MS = 24 * 60 * 60 * 1000;
const REMEMBER_COOKIE_AGE_MS = 30 * DEFAULT_COOKIE_AGE_MS;

export const register = async (req, res) => {
  try {
    const { username, email, password } = req.body;
    const existingUser = await User.findOne({
      $or: [
        { username },
        { email },
        {
          pendingEmail: email,
          emailVerificationExpiresAt: { $gt: new Date() },
        },
      ],
    });
    if (existingUser) {
      return res
        .status(400)
        .json({ message: "Tên đăng nhập hoặc email đã tồn tại" });
    }
    const newUser = new User({
      username,
      email,
      password,
      isEmailVerified: false,
    });
    const verificationToken = createEmailVerificationToken(newUser);
    await newUser.validate();
    newUser.password = await bcrypt.hash(password, 10);
    await newUser.save({ validateBeforeSave: false });

    try {
      await sendEmailVerificationLink(newUser.email, verificationToken);
    } catch (error) {
      console.error("Không thể gửi email xác minh:", error);
      await newUser.deleteOne();
      return res.status(503).json({
        message: "Không thể gửi email xác minh. Vui lòng thử đăng ký lại sau",
        error: error.message,
      });
    }

    return res.status(201).json({
      data: {
        _id: newUser._id,
        username: newUser.username,
        email: newUser.email,
        isEmailVerified: newUser.isEmailVerified,
      },
      message:
        "Đăng ký thành công. Vui lòng kiểm tra email để xác minh tài khoản",
    });
  } catch (error) {
    if (error.name === "ValidationError") {
      return res.status(400).json({
        message:
          Object.values(error.errors)[0]?.message ||
          "Thông tin đăng ký không hợp lệ",
      });
    }

    return res.status(500).json({
      message: "Đăng ký thất bại",
      error: error.message || "Đã xảy ra lỗi khi đăng ký",
    });
  }
};

export const verifyEmail = async (req, res) => {
  try {
    const { token } = req.query;
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/i.test(token)) {
      return sendEmailVerificationResult(
        res,
        400,
        "Liên kết không hợp lệ",
        "Vui lòng yêu cầu gửi lại email xác minh.",
      );
    }

    const user = await User.findOne({
      emailVerificationTokenHash: hashEmailVerificationToken(token),
    }).select(
      "+emailVerificationTokenHash +emailVerificationExpiresAt +pendingEmail",
    );

    if (
      !user ||
      !user.emailVerificationExpiresAt ||
      user.emailVerificationExpiresAt <= new Date()
    ) {
      return sendEmailVerificationResult(
        res,
        400,
        "Liên kết đã hết hạn",
        "Vui lòng yêu cầu gửi lại email xác minh.",
      );
    }

    if (user.pendingEmail) {
      const emailAlreadyUsed = await User.findOne({
        _id: { $ne: user._id },
        $or: [
          { email: user.pendingEmail },
          {
            pendingEmail: user.pendingEmail,
            emailVerificationExpiresAt: { $gt: new Date() },
          },
        ],
      });
      if (emailAlreadyUsed) {
        return sendEmailVerificationResult(
          res,
          409,
          "Email đã được sử dụng",
          "Email này không còn khả dụng. Hãy đăng nhập bằng email hiện tại và chọn email khác.",
        );
      }

      user.email = user.pendingEmail;
      user.pendingEmail = undefined;
    }

    user.isEmailVerified = true;
    user.emailVerificationTokenHash = undefined;
    user.emailVerificationExpiresAt = undefined;
    user.emailVerificationSentAt = undefined;
    await user.validate(["email"]);
    await user.save({ validateBeforeSave: false });

    return sendEmailVerificationResult(
      res,
      200,
      "Xác minh email thành công",
      "Tài khoản đã được xác minh. Bạn có thể quay lại đăng nhập.",
    );
  } catch (error) {
    if (error.code === 11000) {
      return sendEmailVerificationResult(
        res,
        409,
        "Email đã được sử dụng",
        "Email này không còn khả dụng. Hãy đăng nhập bằng email hiện tại và chọn email khác.",
      );
    }

    console.error("Không thể xác minh email:", error);
    return sendEmailVerificationResult(
      res,
      500,
      "Không thể xác minh email",
      "Đã xảy ra lỗi. Vui lòng thử lại sau.",
    );
  }
};

export const resendEmailVerification = async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    if (!email) {
      return res.status(400).json({ message: "Vui lòng nhập email" });
    }

    const verificationFields =
      "+pendingEmail +emailVerificationTokenHash +emailVerificationExpiresAt +emailVerificationSentAt";
    let user = await User.findOne({
      email,
      isEmailVerified: false,
    }).select(verificationFields);
    let isPendingEmail = false;
    if (!user) {
      user = await User.findOne({ pendingEmail: email }).select(
        verificationFields,
      );
      isPendingEmail = Boolean(user);
    }

    if (!user) {
      return res.status(200).json({
        message:
          "Nếu tài khoản tồn tại và chưa xác minh, email xác minh sẽ được gửi",
      });
    }

    if (
      user.emailVerificationSentAt &&
      Date.now() - user.emailVerificationSentAt.getTime() <
        EMAIL_VERIFICATION_RESEND_COOLDOWN_MS
    ) {
      return res.status(429).json({
        message: "Vui lòng đợi 60 giây trước khi yêu cầu gửi lại email",
      });
    }

    const verificationToken = createEmailVerificationToken(user);
    await user.save({ validateBeforeSave: false });

    try {
      await sendEmailVerificationLink(
        isPendingEmail ? user.pendingEmail : user.email,
        verificationToken,
      );
    } catch (error) {
      console.error("Không thể gửi lại email xác minh:", error);
      user.emailVerificationTokenHash = undefined;
      user.emailVerificationExpiresAt = undefined;
      user.emailVerificationSentAt = undefined;
      await user.save({ validateBeforeSave: false });
      return res.status(503).json({
        message: "Không thể gửi email xác minh. Vui lòng thử lại sau",
        error: error.message,
      });
    }

    return res.status(200).json({
      message:
        "Nếu tài khoản tồn tại và chưa xác minh, email xác minh sẽ được gửi",
    });
  } catch (error) {
    console.error("Không thể gửi lại email xác minh:", error);
    return res.status(500).json({
      message: "Không thể gửi email xác minh",
      error: error.message,
    });
  }
};

export const changeEmail = async (req, res) => {
  try {
    const userId = req.user.id;
    const currentEmail = normalizeEmail(req.body.currentEmail);
    const newEmail = normalizeEmail(req.body.newEmail);
    if (!currentEmail || !newEmail) {
      return res.status(400).json({
        message: "Vui lòng nhập email hiện tại và email mới",
      });
    }

    if (currentEmail === newEmail) {
      return res.status(400).json({
        message: "Email mới phải khác email hiện tại",
      });
    }

    const user = await User.findById(userId).select(
      "+pendingEmail +emailVerificationTokenHash +emailVerificationExpiresAt +emailVerificationSentAt",
    );
    if (!user) {
      return res.status(404).json({ message: "Người dùng không tồn tại" });
    }
    if (normalizeEmail(user.email) !== currentEmail) {
      return res.status(400).json({
        message: "Email hiện tại không chính xác",
      });
    }
    if (!user.isEmailVerified) {
      return res.status(403).json({
        message: "Vui lòng xác minh email hiện tại trước khi đổi email",
      });
    }

    const existingUser = await User.findOne({
      _id: { $ne: user._id },
      $or: [
        { email: newEmail },
        {
          pendingEmail: newEmail,
          emailVerificationExpiresAt: { $gt: new Date() },
        },
      ],
    });
    if (existingUser) {
      return res.status(409).json({
        message: "Email mới đã được sử dụng",
      });
    }

    user.pendingEmail = newEmail;
    const verificationToken = createEmailVerificationToken(user);
    await user.validate(["pendingEmail"]);
    await user.save({ validateBeforeSave: false });

    try {
      await sendEmailVerificationLink(user.pendingEmail, verificationToken);
    } catch (error) {
      console.error("Không thể gửi email xác minh địa chỉ mới:", error);
      user.pendingEmail = undefined;
      user.emailVerificationTokenHash = undefined;
      user.emailVerificationExpiresAt = undefined;
      user.emailVerificationSentAt = undefined;
      await user.save({ validateBeforeSave: false });
      return res.status(503).json({
        message:
          "Không thể gửi email xác minh. Email hiện tại vẫn được giữ nguyên",
        error: error.message,
      });
    }

    return res.status(200).json({
      message:
        "Đã gửi yêu cầu xác minh đến email mới. Email tài khoản chỉ được cập nhật sau khi xác minh",
    });
  } catch (error) {
    if (error.name === "ValidationError") {
      return res.status(400).json({
        message:
          Object.values(error.errors)[0]?.message || "Email mới không hợp lệ",
      });
    }
    if (error.code === 11000) {
      return res.status(409).json({ message: "Email mới đã được sử dụng" });
    }

    console.error("Không thể thay đổi email:", error);
    return res.status(500).json({ message: "Không thể thay đổi email" });
  }
};

export const login = async (req, res) => {
  try {
    const { username, password, remember } = req.body;
    const user = await User.findOne({ username }).select("+password");
    if (!user) {
      return res.status(404).json({ message: "Người dùng không tồn tại" });
    }
    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      return res.status(401).json({ message: "Mật khẩu không chính xác" });
    }
    if (!user.isEmailVerified) {
      return res.status(403).json({
        message: "Vui lòng xác minh email trước khi đăng nhập",
      });
    }
    const persistentSession = remember === true;
    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, {
      expiresIn: persistentSession
        ? REMEMBER_COOKIE_AGE_MS / 1000
        : process.env.JWT_EXPIRES_IN || "1d",
    });
    const sessionCookie = { ...cookieOptions };
    if (persistentSession) {
      sessionCookie.maxAge = REMEMBER_COOKIE_AGE_MS;
    } else if (remember === undefined) {
      sessionCookie.maxAge = DEFAULT_COOKIE_AGE_MS;
    }
    if (!user.isActive) {
      return res.status(403).json({ message: "Tài khoản của bạn đã bị khóa" });
    }
    res
      .cookie("token", token, sessionCookie)
      .status(200)
      .json({ message: "Đăng nhập thành công" });
    //check if the user is active
  } catch (error) {
    const message =
      error.name === "ValidationError"
        ? Object.values(error.errors)[0]?.message
        : error.message;
    res.status(500).json({
      message: "Đăng nhập thất bại",
      error: message || "Đã xảy ra lỗi khi đăng nhập",
    });
  }
};
export const logout = async (req, res) => {
  try {
    res.clearCookie("token", cookieOptions);
    res.status(200).json({ message: "Đăng xuất thành công" });
  } catch (error) {
    const message =
      error.name === "ValidationError"
        ? Object.values(error.errors)[0]?.message
        : error.message;
    res.status(500).json({
      message: "Đăng xuất thất bại",
      error: message || "Đã xảy ra lỗi khi đăng xuất",
    });
  }
};

export const forgotPassword = async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    if (!email) {
      return res.status(400).json({ message: "Vui lòng nhập email" });
    }

    const user = await User.findOne({ email }).select(
      "+passwordResetOtpHash +passwordResetOtpExpiresAt +passwordResetOtpSentAt +passwordResetOtpAttempts",
    );
    if (!user) {
      return res.status(404).json({ message: "Người dùng không tồn tại" });
    }
    if (
      user.passwordResetOtpSentAt &&
      Date.now() - user.passwordResetOtpSentAt.getTime() <
        RESET_OTP_RESEND_COOLDOWN_MS
    ) {
      return res.status(429).json({
        message: "Vui lòng đợi 60 giây trước khi yêu cầu mã OTP mới",
      });
    }

    const otp = randomInt(100000, 1000000).toString();
    user.passwordResetOtpHash = hashResetValue("otp", email, otp);
    user.passwordResetOtpExpiresAt = new Date(Date.now() + RESET_OTP_TTL_MS);
    user.passwordResetOtpSentAt = new Date();
    user.passwordResetOtpAttempts = 0;
    user.passwordResetTokenHash = undefined;
    user.passwordResetTokenExpiresAt = undefined;
    await user.save();

    try {
      await sendPasswordResetOtp(email, otp);
    } catch (error) {
      user.passwordResetOtpHash = undefined;
      user.passwordResetOtpExpiresAt = undefined;
      user.passwordResetOtpSentAt = undefined;
      user.passwordResetOtpAttempts = 0;
      await user.save();
      throw error;
    }

    res.status(200).json({
      message: "Mã OTP đặt lại mật khẩu đã được gửi đến email của bạn",
    });
  } catch (error) {
    console.error("Không thể gửi mã OTP đặt lại mật khẩu:", error);
    res.status(500).json({
      message: "Không thể gửi mã OTP đặt lại mật khẩu",
      error: error.message,
    });
  }
};

export const verifyPasswordResetOtp = async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    const { otp } = req.body;
    if (!email || typeof otp !== "string" || !/^\d{6}$/.test(otp)) {
      return res
        .status(400)
        .json({ message: "Email hoặc mã OTP không hợp lệ" });
    }

    const user = await User.findOne({ email }).select(
      "+passwordResetOtpHash +passwordResetOtpExpiresAt +passwordResetOtpAttempts",
    );
    if (
      !user ||
      !user.passwordResetOtpHash ||
      !user.passwordResetOtpExpiresAt ||
      user.passwordResetOtpExpiresAt <= new Date()
    ) {
      return res
        .status(400)
        .json({ message: "Mã OTP không hợp lệ hoặc đã hết hạn" });
    }

    if (user.passwordResetOtpAttempts >= MAX_RESET_OTP_ATTEMPTS) {
      return res.status(429).json({
        message:
          "Bạn đã nhập sai mã OTP quá số lần cho phép. Vui lòng yêu cầu mã mới",
      });
    }

    const candidateHash = hashResetValue("otp", email, otp);
    if (!isMatchingHash(user.passwordResetOtpHash, candidateHash)) {
      user.passwordResetOtpAttempts += 1;
      await user.save();
      return res.status(400).json({ message: "Mã OTP không chính xác" });
    }

    const resetToken = randomBytes(32).toString("hex");
    user.passwordResetOtpHash = undefined;
    user.passwordResetOtpExpiresAt = undefined;
    user.passwordResetOtpAttempts = 0;
    user.passwordResetTokenHash = hashResetValue("token", email, resetToken);
    user.passwordResetTokenExpiresAt = new Date(
      Date.now() + RESET_TOKEN_TTL_MS,
    );
    await user.save();

    return res.status(200).json({
      message: "Xác minh OTP thành công",
      resetToken,
    });
  } catch (error) {
    console.error("Không thể xác minh mã OTP đặt lại mật khẩu:", error);
    return res.status(500).json({
      message: "Không thể xác minh mã OTP",
    });
  }
};

export const resetPassword = async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    const { resetToken, newPassword } = req.body;
    if (
      !email ||
      typeof resetToken !== "string" ||
      !resetToken ||
      typeof newPassword !== "string" ||
      !newPassword
    ) {
      return res
        .status(400)
        .json({ message: "Thông tin đặt lại mật khẩu không hợp lệ" });
    }

    const user = await User.findOne({ email }).select(
      "+password +passwordResetTokenHash +passwordResetTokenExpiresAt",
    );
    if (
      !user ||
      !user.passwordResetTokenHash ||
      !user.passwordResetTokenExpiresAt ||
      user.passwordResetTokenExpiresAt <= new Date() ||
      !isMatchingHash(
        user.passwordResetTokenHash,
        hashResetValue("token", email, resetToken),
      )
    ) {
      return res.status(400).json({
        message: "Yêu cầu đặt lại mật khẩu không hợp lệ hoặc đã hết hạn",
      });
    }

    user.password = newPassword;
    await user.validate();
    user.password = await bcrypt.hash(newPassword, 10);
    user.passwordResetTokenHash = undefined;
    user.passwordResetTokenExpiresAt = undefined;
    await user.save({ validateBeforeSave: false });

    return res.status(200).json({ message: "Đổi mật khẩu thành công" });
  } catch (error) {
    const isValidationError = error.name === "ValidationError";
    if (isValidationError) {
      return res.status(400).json({
        message:
          Object.values(error.errors)[0]?.message ||
          "Mật khẩu mới không hợp lệ",
      });
    }

    console.error("Không thể đặt lại mật khẩu:", error);
    return res.status(500).json({ message: "Không thể đặt lại mật khẩu" });
  }
};

export const changePassword = async (req, res) => {
  try {
    const userId = req.user.id;
    const { currentPassword, newPassword } = req.body;
    if (
      typeof currentPassword !== "string" ||
      !currentPassword ||
      typeof newPassword !== "string" ||
      !newPassword
    ) {
      return res.status(400).json({
        message: "Vui lòng nhập mật khẩu hiện tại và mật khẩu mới",
      });
    }

    const user = await User.findById(userId).select("+password");
    if (!user) {
      return res.status(404).json({ message: "Người dùng không tồn tại" });
    }

    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: "Mật khẩu hiện tại không đúng" });
    }

    user.password = newPassword;
    await user.validate();
    user.password = await bcrypt.hash(newPassword, 10);
    await user.save({ validateBeforeSave: false });

    return res.status(200).json({ message: "Đổi mật khẩu thành công" });
  } catch (error) {
    if (error.name === "ValidationError") {
      return res.status(400).json({
        message:
          Object.values(error.errors)[0]?.message ||
          "Mật khẩu mới không hợp lệ",
      });
    }

    console.error("Không thể thay đổi mật khẩu:", error);
    return res.status(500).json({ message: "Không thể thay đổi mật khẩu" });
  }
};

export const getCurrentUser = async (req, res) => {
  try {
    const userId = req.user.id;
    const user = await User.findById(userId).select("-password");
    if (!user) {
      return res.status(404).json({ message: "Người dùng không tồn tại" });
    }
    res.status(200).json({ data: user });
  } catch (error) {
    res.status(500).json({
      message: "Không thể lấy thông tin người dùng",
      error: error.message,
    });
  }
};
