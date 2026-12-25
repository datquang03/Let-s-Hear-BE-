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

## Fallback

- Không nhận đúng intent: trả fallback với confidence thấp.
- `503`: giữ mascot cục bộ và không tạo tin chat công khai mới.
- MongoDB không khả dụng: dùng bộ nhớ fallback ngắn hạn trong process.
- Vercel serverless không xem Map như nơi lưu lâu dài; MongoDB là nơi lưu chính và TTL tự xóa sau 10 phút.
