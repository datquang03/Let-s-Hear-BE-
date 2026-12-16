import nodemailer from "nodemailer";

let transporter;

const getTransporter = () => {
  if (transporter) {
    return transporter;
  }

  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const password = process.env.SMTP_PASS;
  const port = Number(process.env.SMTP_PORT || 587);

  if (!host || !user || !password) {
    throw new Error("Cần cấu hình SMTP_HOST, SMTP_USER và SMTP_PASS");
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("SMTP_PORT phải là một cổng hợp lệ");
  }

  const secureSetting = process.env.SMTP_SECURE;
  let secure = port === 465;
  if (secureSetting === "true") {
    secure = true;
  } else if (secureSetting === "false") {
    secure = false;
  } else if (secureSetting) {
    throw new Error("SMTP_SECURE phải là true hoặc false");
  }

  transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass: password },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 10000,
  });

  return transporter;
};

const sendMail = async (mail) => {
  const from = process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER;
  if (!from) {
    throw new Error("Cần cấu hình SMTP_FROM_EMAIL hoặc SMTP_USER");
  }

  return getTransporter().sendMail({
    from,
    to: mail.to,
    subject: mail.subject,
    ...(mail.text ? { text: mail.text } : {}),
    ...(mail.html ? { html: mail.html } : {}),
  });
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

const createEmailLayout = ({
  preheader,
  eyebrow,
  heading,
  introduction,
  content,
  footer,
}) => `
  <!doctype html>
  <html lang="vi">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>${escapeHtml(heading)}</title>
    </head>
    <body style="margin:0;padding:0;background:#f3f5fb;font-family:Arial,Helvetica,sans-serif;color:#172033">
      <div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preheader)}</div>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f3f5fb">
        <tr>
          <td align="center" style="padding:36px 16px">
            <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px">
              <tr>
                <td style="padding:0 0 16px 4px;color:#4338ca;font-size:15px;font-weight:700;letter-spacing:2px">LET'S HEAR</td>
              </tr>
              <tr>
                <td style="padding:40px 40px 36px;background:#ffffff;border:1px solid #e7eaf2;border-radius:16px">
                  <p style="margin:0 0 12px;color:#635bdb;font-size:12px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase">${escapeHtml(eyebrow)}</p>
                  <h1 style="margin:0 0 16px;color:#172033;font-size:28px;line-height:1.25;font-weight:700">${escapeHtml(heading)}</h1>
                  <p style="margin:0 0 28px;color:#596579;font-size:16px;line-height:1.65">${escapeHtml(introduction)}</p>
                  ${content}
                  <div style="height:1px;margin:28px 0 18px;background:#e9ecf3"></div>
                  <p style="margin:0;color:#7a8495;font-size:13px;line-height:1.6">${escapeHtml(footer)}</p>
                </td>
              </tr>
              <tr>
                <td align="center" style="padding:20px 12px 0;color:#98a1b1;font-size:12px;line-height:1.6">Email tự động từ Let's Hear. Vui lòng không trả lời email này.</td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </body>
  </html>
`;

export const sendPasswordResetOtp = async (email, otp) =>
  sendMail({
    to: email,
    subject: "Mã OTP đặt lại mật khẩu",
    text: `Mã OTP đặt lại mật khẩu của bạn là ${otp}. Mã có hiệu lực trong 10 phút.`,
    html: createEmailLayout({
      preheader: "Mã OTP đặt lại mật khẩu của bạn",
      eyebrow: "BẢO MẬT TÀI KHOẢN",
      heading: "Đặt lại mật khẩu",
      introduction: "Nhập mã OTP bên dưới để tiếp tục đặt lại mật khẩu.",
      content: `
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="width:100%;margin:0 0 20px">
          <tr>
            <td align="center" style="padding:22px 16px;background:#f5f4ff;border:1px solid #e5e2ff;border-radius:12px">
              <span style="color:#4338ca;font-size:34px;font-weight:700;letter-spacing:10px">${escapeHtml(otp)}</span>
            </td>
          </tr>
        </table>
        <p style="margin:0;color:#596579;font-size:14px;line-height:1.6">Mã có hiệu lực trong <strong>10 phút</strong>. Vì lý do bảo mật, không chia sẻ mã này với bất kỳ ai.</p>
      `,
      footer:
        "Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này. Mật khẩu hiện tại của bạn vẫn an toàn.",
    }),
  });

export const sendEmailVerificationLink = async (email, token) => {
  const apiUrl = (
    process.env.API_URL || `http://localhost:${process.env.PORT || 5000}`
  ).replace(/\/+$/, "");
  const verificationUrl = `${apiUrl}/api/auth/verify-email?token=${encodeURIComponent(token)}`;
  const safeVerificationUrl = escapeHtml(verificationUrl);

  await sendMail({
    to: email,
    subject: "Xác minh địa chỉ email",
    text: `Nhấn vào liên kết sau để xác minh email: ${verificationUrl}. Liên kết có hiệu lực trong 24 giờ.`,
    html: createEmailLayout({
      preheader: "Xác minh email để hoàn tất đăng ký Let's Hear",
      eyebrow: "CHÀO MỪNG BẠN",
      heading: "Xác minh email của bạn",
      introduction:
        "Cảm ơn bạn đã tham gia Let's Hear. Xác minh địa chỉ email để hoàn tất đăng ký và bắt đầu sử dụng tài khoản.",
      content: `
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 22px">
          <tr>
            <td align="center" bgcolor="#5145cd" style="border-radius:8px">
              <a href="${safeVerificationUrl}" style="display:inline-block;padding:15px 26px;color:#ffffff;font-size:15px;font-weight:700;text-decoration:none;border-radius:8px">Xác minh email</a>
            </td>
          </tr>
        </table>
        <p style="margin:0;color:#596579;font-size:14px;line-height:1.6">Liên kết có hiệu lực trong <strong>24 giờ</strong>.</p>
        <p style="margin:20px 0 0;color:#7a8495;font-size:12px;line-height:1.6;word-break:break-all">Nếu nút không hoạt động, sao chép liên kết này vào trình duyệt:<br><a href="${safeVerificationUrl}" style="color:#5145cd">${safeVerificationUrl}</a></p>
      `,
      footer:
        "Nếu bạn không tạo tài khoản Let's Hear, hãy bỏ qua email này.",
    }),
  });
};
