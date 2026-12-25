# RAY Local 4.0 — Tích hợp Frontend

## API

- `POST /api/rooms/:roomId/mascot/ask`
- `DELETE /api/rooms/:roomId/mascot/context`
- Socket: `room:mascot:message`

Request ask:

```json
{"messageId":"<chat-message-id>","consent":true,"useContext":true,"personalize":false}
```

Chỉ tạo `messageId` bằng tin chat đã lưu và bắt đầu bằng `@RAY`. Không gửi nội dung chat riêng trong request.

Payload gồm các trường cũ và trường V4:

```json
{
  "eventId":"uuid",
  "roomId":"room-id",
  "messageId":"chat-message-id",
  "serverTime":"2026-01-01T00:00:00.000Z",
  "startedAt":"2026-01-01T00:00:00.000Z",
  "message":"Đưa micro đây, tới công chuyện rồi!",
  "emotion":"HAPPY",
  "animation":"celebrate",
  "displayDurationMs":4500,
  "performance":{
    "type":"sing",
    "emotion":"SINGING",
    "durationMs":10000,
    "prop":"microphone",
    "intensity":0.85,
    "syncToBeat":true
  },
  "engine":{"version":4,"intent":"ask_sing","confidence":0.98,"personality":"GEN_Z"}
}
```

Các payload cũ vẫn giữ `emotion`, `animation`, `cards`, `reaction`, `recommendedSongIds` và `suggestedActions`. FE cũ chỉ xử lý khi `emotion`, `animation` thuộc danh sách đã cho phép. `animation` cấp gốc luôn nằm trong `talk/wave/nod/celebrate`; chuyển động nâng cao nằm trong `performance.type`.

## Emotion

`IDLE`, `HAPPY`, `EXCITED`, `SURPRISED`, `THINKING`, `TALKING`, `ANNOYED`, `SLEEPY`, `SLEEPING`, `CHILL`, `CELEBRATING`, `SINGING`, `DANCING`, `PLAYFUL`, `EMBARRASSED`, `LAUGHING`, `CONFUSED`, `DIZZY`, `MUSIC_REQUEST`, `PROUD`.

## Animation và đạo cụ

| Performance | Animation | Đạo cụ | Thời lượng |
|---|---|---|---|
| sing | sing | microphone | 10000 ms |
| dance | dance | none | 8000 ms |
| rap | rap | microphone | 10000 ms |
| jump | jump | none | 1800 ms |
| spin | spin | none | 2500 ms |
| laugh | laugh | none | 3200 ms |
| wave | wave | none | 2500 ms |
| blush | blush | none | 3500 ms |
| dizzy | dizzy | none | 3000 ms |
| heart | heart | none | 4000 ms |
| sleep | sleep | none | 8000 ms |
| celebrate | celebrate | none | 4500 ms |

Đạo cụ hợp lệ: `microphone`, `null`.

## Đồng bộ phòng

Backend chọn một câu và phát một `room:mascot:message` duy nhất cho toàn phòng. FE dùng `serverTime` và `startedAt` để ước lượng bù trễ; không phát lại nếu `startedAt + durationMs` đã hết. Vẫn giữ HTTP response để kết thúc trạng thái chờ. Socket có thể tới trước hoặc sau HTTP.

Khử trùng bằng `eventId`, trước tiên kiểm tra `roomId`, sau đó lưu `eventId` tối thiểu 5 phút. Một thẻ/animation không được phát lại nhờ reconnect.

## React và Three.js

```jsx
function MascotEvent({ payload }) {
  if (payload.performance) {
    // Three.js: chạy action performance.type trong durationMs.
  }
  return <span>{payload.message}</span>;
}
```

```js
socket.on("room:mascot:message", payload => {
  if (payload.roomId !== roomId) return;
  const seenKey = payload.eventId;
  if (!seenKey || seenEvents.has(seenKey)) return;
  if (Date.now() >= new Date(payload.startedAt).getTime() + payload.displayDurationMs) return;
  seenEvents.set(seenKey, true);
  enqueue(payload);
});
```

FE cần nâng thêm whitelist cho `performance.animation` nếu muốn mô phỏng chuyển động nâng cao. Không gọi playback, thay đổi queue hoặc cấp quyền phòng.

## Memory và personality

Context tối đa 10 lượt tương tác trong 10 phút, riêng theo `roomId + userId`. Gửi `useContext:false` để tắt cho một lần hoặc gọi DELETE để xóa. `personalize:true` chỉ dùng lịch sử và yêu thích khi người dùng đồng ý.

Preset: `GEN_Z`, `CHAOTIC`, `SAVAGE`, `CHILL`, `DJ`, `SHY`, `COOL`, `DRAMATIC`, `NERD`, `WHOLESOME`. Có thể truyền tùy chọn `personality`, `slangEnabled`, `profanityEnabled`; backend vẫn ưu tiên cài đặt hiện có.

## Lên nhạc vào Live Room

Chỉ chủ phòng có thể yêu cầu RAY tự thêm bài vào queue. Câu hỏi phải thể hiện hành động thêm, ví dụ:

- `@RAY lên bài Đêm xanh`
- `@RAY thêm bài chill vào hàng đợi`
- `@RAY đưa bài này vào queue`

Backend chỉ thêm tối đa một bài đầu tiên trong kết quả đã xác minh. Nếu người hỏi không phải chủ phòng, queue không đổi. Nếu bài đã có hoặc queue đầy, queue không đổi. Không phát bài ngay và không gọi `PLAY`/thay playback.

Payload bổ sung `queueAction`:

```json
{
  "queueAction":{
    "added":true,
    "songId":"<24-char-song-id>",
    "title":"Đêm xanh",
    "artist":"Artist",
    "message":"Đã thêm Đêm xanh vào hàng đợi."
  }
}
```

Khi không thêm được, `added:false` kèm `reason`: `host-only`, `no-card` hoặc `full-or-duplicate`. FE có thể hiển thị thông báo, nhưng không cần retry tự động. Thay đổi queue được phát qua `room:changed` với action `ADD`, giữ cơ chế đồng bộ hàng đợi hiện có.

## Fallback

- Không nhận đúng intent: trả fallback với confidence thấp.
- `503`: giữ mascot cục bộ và không tạo tin chat công khai mới.
- MongoDB không khả dụng: dùng bộ nhớ fallback ngắn hạn trong process.
- Vercel serverless không xem Map như nơi lưu lâu dài; MongoDB là nơi lưu chính và TTL tự xóa sau 10 phút.

## Prompt triển khai cho FE

```text
Bạn đang làm FE của Let's Hear. Tải và đọc RAY_LOCAL_V4_FE.md cùng RAY_LOCAL_V4_REPORT.md trong repository backend.

Triển khai RAY Local V4 mà không sửa backend hoặc playback engine:
1. Giữ REST POST /api/rooms/:roomId/mascot/ask và socket room:mascot:message.
2. Sau khi gửi chat @RAY thành công, gọi ask với messageId, consent:true, useContext:true và personalize:false.
3. Giữ payload V2 gồm emotion, animation, message, displayDurationMs, cards và reaction.
4. Xử lý performance type/durationMs/prop/syncToBeat trong Three.js mà không phá whitelist animation V2.
5. Đồng bộ bằng eventId, serverTime và startedAt; dedup event trong 5 phút.
6. Không phát lại animation khi reconnect sau khi thời lượng đã hết.
7. Với queueAction.added=true, làm mới queue bằng room:changed/action ADD hiện có.
8. Với queueAction.added=false, hiển thị lỗi theo host-only, no-card hoặc full-or-duplicate. Không retry.
9. Không tự phát nhạc, đổi playback, sửa queue hoặc gọi PLAY/PAUSE/NEXT.
10. Thêm test dedup, reconnect, animation, FE compatibility và queueAction.
```
