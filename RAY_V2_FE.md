# Tích hợp RAY Local 2.0 vào Live Room V4

Giữ component mascot và lời bình cục bộ hiện có. FE chỉ cần thêm bước xin phép, gọi API sau khi gửi chat thành công và đưa phản hồi HTTP hoặc Socket.IO vào cùng một hàm hiển thị. Mỗi câu trả lời xuất hiện một lần cho mỗi client trong phòng.

## Kiểm tra bản deploy Vercel

1. Deploy BE trước với `RAY_ENABLED=1` ở môi trường Production. Để trống `RAY_LOCAL_MODEL` trên Vercel. Bộ luật và tìm kiếm MongoDB chạy ngay trong backend, không cần máy cá nhân trực tuyến.
2. Kiểm tra `GET https://letshearbe.vercel.app/` có `mascotEngine: "ray-local-v2"`. Trường này xác nhận phiên bản code. Kiểm tra cờ bật theo phòng ở bước tiếp theo.
3. Deploy FE. REST dùng `/api` cùng origin qua rewrite của FE. Socket mặc định dùng `https://letshearbe.vercel.app`, không đặt `VITE_SOCKET_URL` trỏ localhost trong Production.
4. Đăng nhập và vào phòng trên web. Trong Network, GET features phải trả cả `data.mascotAI === true` và `data.mascotEngine === "ray-local-v2"`. Khi thiếu một trong hai, FE dùng bot tại thiết bị để tránh gửi câu hỏi đến backend cloud cũ.
5. Gửi `@RAY ê` và xác nhận. Kiểm tra POST ask trả 200 với `data.source === "local-rules"`, kiểm tra một thành viên khác thấy cùng câu trả lời. Không chia sẻ cookie hoặc ticket khi báo lỗi.

## 1. Khi vào phòng

1. Dùng lại socket đã xác thực của ứng dụng. Đăng ký `room:mascot:message` ngay khi vào phòng. Nếu cần ticket, dùng `POST /api/notifications/socket-ticket` như [Live Room V4](LIVE_ROOM_SOCIAL_API.md).
2. Gọi `GET /api/rooms/:roomId/features` với cookie. Đọc **`data.mascotAI === true`** từ JSON. Với Axios, đọc `response.data.data.mascotAI`. Nếu baseURL đã có `/api`, chỉ nối `/rooms/…`.
3. Khi cờ thiếu, tắt hoặc GET lỗi, giữ chế độ cục bộ. Không gọi AI. Cờ bật chỉ cho biết backend có cấu hình, dịch vụ vẫn có thể trả 503.

## 2. Khi người dùng bấm gửi

Nhận diện bằng `/^@RAY\s+\S/i.test(text.trim())`. Ví dụ hợp lệ gồm `@RAY Bài này của ai?`, `@ray tìm nhạc Pop` và `@RAY Suggest a similar song`. Tin chỉ có `@RAY`, tin chứa mention ở giữa hoặc `@RAY: hello` đi theo luồng chat thường. Không gắn ID người dùng cho tiền tố RAY.

Nếu cờ bật và tin hợp lệ, hiển thị nguyên văn bản nháp cùng hộp thoại sau trước khi gửi.

> **Gửi câu hỏi này cho RAY?**
>
> Tin nhắn và câu trả lời của RAY hiển thị cho cả phòng. AI sẽ nhận câu hỏi đã lọc và có thể nhận tên bài, nghệ sĩ, thể loại, trạng thái phát cùng thông tin tối đa 5 bài gợi ý. Đừng nhập thông tin riêng tư.
>
> **Gửi và hỏi RAY** · **Chỉ gửi chat** · **Hủy**

Không chọn sẵn đồng ý. Hủy giữ nguyên bản nháp. Chỉ gửi chat vẫn đăng tin công khai. Đồng ý chỉ áp dụng cho đúng nội dung, tài khoản và phòng đang xác nhận. Nếu sửa nội dung, xin phép lại. Khóa nút gửi trong lúc lưu để tránh tạo hai tin.

| Bước | Request | Xử lý |
|---|---|---|
| Lưu chat | `POST /api/rooms/:roomId/chat` với `{"clientId":"ray-demo-001","text":"@RAY Bài này của ai?"}` | 201 cho tin mới, 200 khi retry. Hiển thị chat ngay. Lấy `data._id` do server trả về. |
| Hỏi RAY khi đã đồng ý | `POST /api/rooms/:roomId/mascot/ask` với `{"messageId":"<data._id>","consent":true}` | 200 trả `{"data":payload}`. Không gửi lại nội dung, lịch sử, sender, metadata nhạc hay khóa AI. |
| Nhận câu trả lời | Socket.IO `room:mascot:message` | Socket trả trực tiếp `payload`, kể cả cho người hỏi. Không có lớp `data`. |

Giữ nguyên `clientId` khi retry cùng thao tác lưu chat. Chỉ gọi ask từ thao tác gửi của chính người dùng, tuyệt đối không gọi từ `room:chat`, lịch sử, reconnect hoặc effect theo dõi danh sách tin. Chat thất bại thì dừng. Ask thất bại vẫn giữ tin đã lưu. Xem [hợp đồng chat](ROOM_CHAT_API.md) nếu đã có xử lý reply và mention.

## 3. Dữ liệu hiển thị

```json
{
  "eventId": "c73396bd-0da9-4d5f-ac29-7df7e2647f66",
  "roomId": "650000000000000000000060",
  "message": "Thử nghe Đêm xanh — Artist nhé!",
  "emotion": "VIBING",
  "animation": "nod",
  "reaction": "🎵",
  "displayDurationMs": 4500
}
```

Hiển thị `message` dưới dạng text thuần bằng JSX hoặc `textContent`. Không dùng HTML, Markdown, tự mở link hay thực thi lệnh. `reaction` chỉ là hiệu ứng trên mascot. Không gọi API reaction, không chèn thêm tin chat, không đổi queue, playback hoặc thông báo. Gợi ý bài hát chỉ có văn bản, không có ID để phát tự động.

## 4. Mẫu JavaScript dùng với fetch và Socket.IO

Tạo một instance cho mỗi lần vào phòng. `api` là gốc API, ví dụ `/api`. `show` nhận payload đã kiểm tra để đưa vào hàng đợi bong bóng của mascot. Đoạn này dùng lại hàm gửi chat của FE.

```js
const emotions = new Set(["IDLE","VIBING","HAPPY","EXCITED","SURPRISED",
  "THINKING","TALKING","ANNOYED","SLEEPY","CELEBRATING"]);
const animations = new Set(["talk","wave","nod","celebrate"]);
const reactions = new Set([null,"❤️","🔥","👏","🎵","😂","👍"]);

export function connectRay({ api = "/api", roomId, socket, show }) {
  const base = api + "/rooms/" + encodeURIComponent(roomId);
  const life = new AbortController();
  const seen = new Map();
  const event = "room:mascot:message";
  let enabled = false;

  function receive(p) {
    if (life.signal.aborted || p?.roomId !== roomId ||
        typeof p.eventId !== "string" || !p.eventId.trim() || p.eventId.length > 100 ||
        typeof p.message !== "string" || !p.message.trim() || p.message.length > 350 ||
        !Number.isInteger(p.displayDurationMs) || p.displayDurationMs < 1500 ||
        p.displayDurationMs > 10000 || !emotions.has(p.emotion) ||
        !animations.has(p.animation) || !reactions.has(p.reaction)) return false;
    const now = Date.now();
    for (const [id, until] of seen) if (until <= now) seen.delete(id);
    if (seen.has(p.eventId)) return true;
    seen.set(p.eventId, now + 300000);
    show(p);
    return true;
  }
  socket.on(event, receive);

  return {
    async loadFeatures() {
      try {
        const r = await fetch(base + "/features", {
          credentials: "include", cache: "no-store", signal: life.signal
        });
        enabled = r.ok && (await r.json()).data?.mascotAI === true;
      } catch { enabled = false; }
      return enabled && !life.signal.aborted;
    },
    async ask(messageId, consent) {
      if (!enabled || consent !== true || !messageId || life.signal.aborted) return "skip";
      const timeout = new AbortController();
      const timer = setTimeout(() => timeout.abort(), 10000);
      try {
        const r = await fetch(base + "/mascot/ask", {
          method: "POST", credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messageId, consent: true }),
          signal: AbortSignal.any([life.signal, timeout.signal])
        });
        if (life.signal.aborted) return "skip";
        if (!r.ok) return r.status;
        return receive((await r.json()).data) ? "ok" : "invalid";
      } catch {
        return life.signal.aborted ? "skip" : "network";
      } finally { clearTimeout(timer); }
    },
    dispose() {
      life.abort();
      socket.off(event, receive);
      seen.clear();
    }
  };
}
```

Ví dụ nối vào handler gửi hiện có. `sendChat` trả phần JSON đã parse, `confirmRay` trả `"ask"`, `"chat"` hoặc `"cancel"`. Nếu FE đã tải features, có thể thay `loadFeatures()` bằng bước gán cờ từ kết quả đó để tránh GET hai lần.

```js
// Khi vào phòng
const ray = connectRay({ roomId, socket, show: enqueueMascotBubble });
const aiEnabled = await ray.loadFeatures();

// draft.clientId được tạo một lần bằng crypto.randomUUID() khi bấm gửi.
async function submit(draft) {
  const { clientId } = draft;
  const text = draft.text.trim();
  const wantsRay = /^@RAY\s+\S/i.test(text);
  const choice = aiEnabled && wantsRay ? await confirmRay(text) : "chat";
  if (!isCurrentRoomSession() || !["ask", "chat"].includes(choice)) return;
  const { data: saved } = await sendChat(roomId, { clientId, text });
  if (!isCurrentRoomSession()) return;
  mergeChat(saved);
  if (choice !== "ask") return;
  setRayPending(true);
  try {
    const result = await ray.ask(saved._id, true);
    if (isCurrentRoomSession() && result !== "ok" && result !== "skip") {
      handleRayFailure(result);
    }
  } finally {
    if (isCurrentRoomSession()) setRayPending(false);
  }
}
```

`isCurrentRoomSession()` phải kiểm tra cả phiên vào phòng và tài khoản. Khi unmount, đổi phòng, logout, bị kick hoặc phòng đóng, gọi `ray.dispose()`, hủy hộp thoại, xóa hàng đợi, trạng thái chờ và timer của UI. Không ngắt socket chung. Không ghi nội dung vào log hoặc analytics.

## 5. Xử lý lỗi và giới hạn

| Kết quả ask | Hành vi đề xuất cho `handleRayFailure` |
|---|---|
| 401 | Dừng và xử lý phiên đăng nhập theo cơ chế chung. |
| 403 | Không gửi lại. Báo riêng cho người hỏi rằng RAY không thể trả lời câu này. |
| 404 | Tin đã cũ, bị xóa, sai phòng hoặc mất quyền. Kiểm tra lại trạng thái phòng trước khi tiếp tục hiển thị mascot. |
| 429 | Yêu cầu trùng hoặc hết hạn mức. Không tự retry. |
| 503, network, invalid | Kết thúc trạng thái chờ, giữ mascot cục bộ. Có thể báo riêng “RAY tạm thời chưa trả lời được”. |

Backend nhận tin tối đa 60 giây tuổi. Mỗi phút giới hạn 30 request ask/tài khoản, 8 câu mới/tài khoản, 10 câu/phòng và 100 câu toàn hệ thống. Lượt bị từ chối cũng có thể tính vào hạn mức. Backend dành 7 giây cho truy xuất ngữ cảnh và AI. Timeout FE 10 giây trong ví dụ là lựa chọn giao diện.

Nếu người dùng chủ động thử lại trong thời hạn tin, dùng đúng `messageId` đã lưu với đồng ý còn hiệu lực. Thành công trước đó trả cùng `eventId` qua HTTP và không phát lại socket. Yêu cầu đang chạy hoặc đã thất bại có thể trả 429. Không tạo tin mới để retry.

Socket có thể tới trước HTTP hoặc sau timeout. Dùng `messageId` để gắn thẻ đúng tin nguồn và `eventId` để khử trùng. Dùng HTTP để kết thúc trạng thái chờ. Khi lỗi, ưu tiên trạng thái cục bộ hoặc thông báo riêng, tránh tạo thêm một câu trả lời công khai.

### Thẻ nhạc và ngữ cảnh Local 2.0

Gửi thêm `useContext` (mặc định true, nhớ bộ lọc trong phòng tối đa 10 phút) và `personalize` (mặc định false, chỉ bật sau khi đồng ý dùng lịch sử và yêu thích cho một lượt). Mẫu tối giản ở trên giữ mặc định. Có thể xóa qua `DELETE /api/rooms/:roomId/mascot/context`.

Cùng sự kiện cũ có thêm `messageId`, `intent`, `source` (local-rules hoặc local-model), `confidence`, `personality`, `pose`, `cards`, `recommendedSongIds`, `recommendationReasons` và `suggestedActions`. Mỗi card gồm `songId,title,artist,reason,missing`. Dùng ID 24 ký tự hex để liên kết /songs/:songId. Không tự phát nhạc hay thêm hàng đợi. Emotion và animation cấp cao giữ tương thích. Pose chứa tên hiệu ứng bổ sung dạng chữ thường.

Với 503 kiểm tra `code` gồm RAY_NOT_CONFIGURED, RAY_INVALID_RESPONSE, RAY_TIMEOUT, RAY_TRACK_CHANGED hoặc RAY_INTERNAL. Lỗi model offline tự chuyển sang bộ luật local.

## 6. Checklist nghiệm thu với hai tài khoản

- [ ] Cờ tắt hoặc thiếu vẫn gửi chat bình thường, không có POST ask.
- [ ] Hủy không gửi gì. Chỉ gửi chat tạo một tin, không gọi ask. Sửa câu hỏi phải xác nhận lại.
- [ ] Đồng ý tạo một chat và một ask. Chỉ tab gửi thực hiện ask. Hai thành viên đều thấy đúng một bong bóng dù HTTP hay socket đến trước.
- [ ] Thử hỏi tên ca sĩ, tìm bài không dấu, gợi ý bài tương tự và câu hỏi tiếng Anh. Thử cả lúc hàng đợi trống.
- [ ] Mô phỏng timeout, 403, 404, 429, 503 và payload sai. Tin chat đã lưu vẫn còn, UI không kẹt ở trạng thái chờ.
- [ ] Đổi phòng hoặc bị kick trong lúc chờ không làm hiện bong bóng cũ. Reconnect không đăng ký trùng listener hay gửi lại câu hỏi.
