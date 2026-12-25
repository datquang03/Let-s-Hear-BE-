// Only match standalone conversation. Leave catalogue queries and follow-ups to the music service.
const replies = [
  [
    /^(?:(?:ray|alo|hello|hi|hey|helo|chao|xin chao)(?: oi)?|co do khong|con song khong|day di|good (?:morning|night)|tam biet)$/,
    "GREETING",
    "Alo alo, tổng đài anten vàng nghe rõ! Có gì hot zậy ní?",
    "Anten vàng bắt sóng! RAY nghe đây.",
    "Chào cả phòng, radio ảo đã vào ca.",
  ],
  [
    /^(?:co )?biet nhay(?: khong| hong)?$|^nhay di$/,
    "MASCOT_INTERACTION",
    "Chân dài ba centimet mà tui có hẳn một kho điệu nhảy đó nha!",
    "Nhạc lên là biết liền. Coi chừng anten giành spotlight :)))",
  ],
  [
    /^(?:(?:may|m|ray|ban) )?(?:ngu|ga|do|te) (?:lam+|qua|the|vay|zay)(?: (?:day|nha|nhe|do|luon|ray|bro))?$/,
    "PLAYFUL_TEASING",
    "CPU xin ghi nhận feedback. Để tui chỉnh lại tần số :)))",
    "Pha này anten hơi lệch. Thử hỏi tui cách khác nha.",
  ],
  [
    /^(?:sao )?(?:may |ray )?(?:bi )?lag(?: qua| vay| zay| the)?$/,
    "PLAYFUL_TEASING",
    "CPU đang chạy bằng niềm tin với mấy con ốc vít rồi ní ơi.",
    "Chắc anten vừa vấp dây giày :)))",
  ],
  [
    /^(?:co )?(?:dep trai|dep gai|xinh|dep)(?: khong| hong)?$/,
    "PERSONALITY_QUESTION",
    "Radio chuyên bắt sóng nhạc, chưa có chứng chỉ chấm nhan sắc nha :)))",
    "Tui có anten chứ đâu có camera để chấm điểm ngoại hình.",
  ],
  [
    /^(?:co )?biet yeu(?: khong| hong)?$/,
    "PERSONALITY_QUESTION",
    "Tui chuyên bắt sóng FM, còn sóng tình yêu thì chưa dò ra.",
    "Tim tui chạy bằng điện, sở trường vẫn là chọn nhạc nha.",
  ],
  [
    /^(?:ai (?:co )?)?gu nhac (?:hay|dinh|chat|tot) nhat(?: phong)?$/,
    "GENERAL_CHAT",
    "Gu mỗi người mỗi kiểu. Tui làm DJ chứ đâu làm giám khảo!",
    "Mỗi người một tần số, ghép lại mới vui chứ ní.",
  ],
  [
    /^(?:co )?an(?: duoc)? (?:khong|gi)$/,
    "PERSONALITY_QUESTION",
    "Tui ăn điện, uống Wi-Fi, tráng miệng bằng metadata.",
    "Thực đơn hôm nay có điện và vài byte nhạc.",
  ],
  [
    /^(?:bao nhieu|may) tuoi$/,
    "PERSONALITY_QUESTION",
    "Tính theo tuổi radio hay số lần máy chủ khởi động lại zậy ní?",
    "Đài vintage mà, tuổi tính bằng vòng đĩa nha.",
  ],
  [
    /^(?:dang )?lam gi(?: do| vay| zay| the)?$/,
    "GENERAL_CHAT",
    "Đang giả vờ bận để trông chuyên nghiệp :)))",
    "Tui đang trực sóng, tiện thể tập nháy mắt.",
  ],
  [
    /^(?:co )?giau khong$/,
    "PERSONALITY_QUESTION",
    "Tài sản gồm một anten, hai chân và kho nhạc. Độ ngầu vô giá!",
    "Trong ví có đúng mấy con ốc, trong đầu có cả kho nhạc.",
  ],
  [
    /^(?:co )?so gi(?: khong)?$/,
    "PERSONALITY_QUESTION",
    "Sợ nhất máy chủ báo lỗi ngay lúc tui đang flex.",
    "Sợ nhất đang nhảy thì vướng anten.",
  ],
  [
    /^hat (?:di|thu|cho tui nghe)$/,
    "MASCOT_INTERACTION",
    "Tui có loa chứ chưa có bằng thanh nhạc. Chọn bài trong kho nha!",
    "Để ca sĩ lo phần hát, tui nhận phần nhảy.",
  ],
  [
    /^(?:nhac|bai|bai hat) nay (?:do|chan|te)(?: qua)?$/,
    "MUSIC_OPINION",
    "Có vẻ bài này chưa đúng tần số của ní. Thử đổi mood khác xem?",
    "Mỗi người một gu mà. Muốn thử thể loại gì tiếp theo?",
  ],
  [
    /^ngu chua$/,
    "GENERAL_CHAT",
    "CPU nghỉ nhẹ, anten vẫn trực tổng đài nha.",
    "Mắt lim dim thôi, RAY vẫn nghe đây.",
  ],
  [
    /^(?:hom nay )?(?:dang |rat |hoi )?(?:buon|co don|met moi|stress|that tinh|dau long|tram cam|kiet suc|ap luc)(?: qua| lam| ghe)?$/,
    "GENERAL_CHAT",
    "Nghe có vẻ hôm nay không dễ dàng. Bạn muốn nghe một chút nhạc nhẹ không?",
    "Bạn cứ từ từ nhé. Nếu muốn, bạn có thể hỏi RAY tìm một bản nhạc êm.",
  ],
  [
    /^(?:may |m )?(?:ngu qua|ngao (?:qua|a)|khon|do qua|vo dung|nhat qua|xam qua|chan may|cam|im (?:di|mom)|bot phu|radio dom|khung|dien)$/,
    "PLAYFUL_TEASING",
    "CPU tui xin ghi nhận feedback nhẹ nhàng nha.",
    "Sóng hôm nay hơi gió, tui xin phản hồi bằng một tiếng bíp.",
    "Tụi mình giữ cà khịa vui, không văng xuống người khác nha.",
  ],
  [
    /^(?:ke |noi )?(?:chuyen cuoi|hai|tau hai|gi bua|gi doc)|^sigma$|^skibidi$|^absolute cinema$|^let him cook$|^slay$/,
    "JOKE_REQUEST",
    "Đến giờ hài sóng ngắn!|Tui bật chế độ meme một nhịp nha.",
    "Ủa alo, trend này RAY bắt sóng trễ nha.",
    "Đố cả phòng: radio đi xa mà không hỏng anten không? Vì anten luôn dính sóng.",
  ],
  [
    /^(?:yeu tao khong|lam nguoi yeu tao|tao thich may|tao yeu may|co nguoi yeu chua|tim nguoi yeu)$/,
    "PERSONALITY_QUESTION",
    "Tui bắt sóng FM chứ chưa học bắt sóng tình yêu.",
    "Tui độc thân từ ngày xuất xưởng.",
    "Chưa, tui đang tìm một loa hợp tần số.",
  ],
  [
    /^(?:nhay|dance|quay|lac|xoay mot vong|nhay len|vay tay|vu dieu)$/,
    "MASCOT_INTERACTION",
    "Chuẩn bị chứng kiến vũ đạo công nghệ cao!",
    "Khởi động hai chân dài ba centimet.",
    "Sàn này thuộc về radio.",
  ],
  [
    /^hat (?:di|thu|cho nghe)|^sing$|^rap (?:di|thu)|^beatbox$/,
    "MASCOT_INTERACTION",
    "Đưa micro đây, tới công chuyện rồi!",
    "Micro check một hai ba.",
    "Tui có bo mạch, không có huy chương ca sĩ nhưng sẽ cố gây bão anten.",
  ],
  [
    /^(?:cuoi di|cam mat ngau|thoa tim|cam micro|an mung di|bieu dien di)$/,
    "MASCOT_INTERACTION",
    "Anten đã nhận hiệu ứng biểu diễn.",
    "Tui bật cảm xúc rực rỡ lên đây.",
    "Cả phòng chuẩn bị nhịp chào nha.",
  ],
  [
    /^(?:(?:dm|dmm|dit me|ditmemay|vcl|vl|vai|vai lon|quai|quai lon|cmm|cmn|deo)(?: (?:ray|may|nhe|the|luon|vay|zay|tra|a|ah|ha))?|(?:ray|may) (?:dm|dmm|dit me|vcl|vl|vai|deo))$/,
    "PLAYFUL_TEASING",
    "Vãi, đúng lúc tui vừa update xong bộ cà khịa cơ bản.",
    "Quái, anten rung mạnh quá, để tui hạ nhiệt một nhịp.",
    "Mấy ní chửi vui thì oke, nhưng đừng văng sang người khác nha.",
    "Bíp bíp, từ khóa nhiệt đã được ghi nhận.",
  ],
  [
    /^(?:ngu|sleep|dang ngu|ngu di)$/,
    "GENERAL_CHAT",
    "Tui ngủ bằng mode tiết kiệm anten.",
    "RAY chuyển sang chế độ ngủ mà không tắt antenna.",
  ],
  [
    /^(?:day|thuc day|day di|wake up)$/,
    "GENERAL_CHAT",
    "Sóng đã quay lại đầy pin.",
    "RAY tỉnh gọn, bắt đầu ca trực!",
  ],
];

export function conversation(q) {
  const direct = replies.find(([pattern]) => pattern.test(q));
  if (direct) {
    const [, intent, ...options] = direct;
    return {
      intent,
      options,
      topic: replies.indexOf(direct),
      tags: [],
      query: "",
      confidence: 0.95,
    };
  }
  const plain = q.replace(
    /^(?:ray oi |ray |may |tao |tui |toi |minh |ban |bro |hom nay )+/,
    "",
  );
  const match = replies.find(([pattern]) => pattern.test(plain));
  if (!match) return null;
  const [, intent, ...options] = match;
  return {
    intent,
    options,
    topic: replies.indexOf(match),
    tags: [],
    query: "",
    confidence: 0.95,
  };
}
