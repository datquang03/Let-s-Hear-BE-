const sendMail = async (mail) => {
  const provider = process.env.EMAIL_PROVIDER || "resend";
  if (provider !== "resend") {
    throw new Error("EMAIL_PROVIDER phải được đặt là resend");
  }

  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  if (!apiKey || !from) {
    throw new Error("Cần cấu hình RESEND_API_KEY và RESEND_FROM_EMAIL");
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [mail.to],
      subject: mail.subject,
      ...(mail.text ? { text: mail.text } : {}),
      ...(mail.html ? { html: mail.html } : {}),
    }),
    signal: AbortSignal.timeout(10000),
  });
  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    const detail =
      typeof result.message === "string"
        ? result.message
        : typeof result.name === "string"
          ? result.name
          : "Resend rejected the email request";
    throw new Error(`Resend API error (${response.status}): ${detail}`);
  }

  return result;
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
