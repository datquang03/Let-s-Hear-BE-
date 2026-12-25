# RAY Local 4.0 — Báo cáo triển khai

## Phạm vi đã hoàn thành

RAY vẫn chạy hoàn toàn tại backend bằng luật, chuẩn hóa văn bản, lịch sử ngắn hạn và dữ liệu catalog. Không gọi OpenAI hay dịch vụ AI trả phí. Playback, queue và Live Room action không thay đổi.

## File chính

- `service/ray-normalizer.js`: chuẩn hóa Unicode, teencode, ký tự kéo dài, emoji, phủ định.
- `service/ray-intent.js`: nhận diện ý định music/conversation, follow-up và điểm tin cậy.
- `service/ray-conversation.js`: hội thoại Gen Z, identity, joke, teasing, flirting, performance và emotional support cơ bản.
- `service/ray-dialogue.js`: ngân hàng câu trả lời hiện có và render dữ liệu bài hát.
- `service/ray-personality.js`: 10 preset.
- `service/ray-emotion.js`: emotion, animation nâng cao, duration và compatibility.
- `service/ray-memory.js`: MongoDB TTL 10 phút kèm fallback ngắn hạn.
- `service/mascot.service.js`: payload V4, eventId, broadcast và khử trùng.
- `routes/live-social.route.js`, `server.js`: engine version V4.
- `RAY_LOCAL_V4_FE.md`: hợp đồng bàn giao FE.

## Lên nhạc Live Room

RAY có thể thêm một bài đã xác minh vào queue khi ý định yêu cầu thêm nhạc và người gọi là chủ phòng. Kết quả có `queueAction`; thay đổi queue phát `room:changed` action `ADD`. Thành viên thường không có quyền thêm. Queue tối đa 100, trùng bài và bài không khả dụng bị từ chối. RAY không phát playback hoặc gọi action `PLAY`.

## Số liệu hiện tại

- Intent trong dialogue bank: 25.
- Hội thoại riêng: nhiều mẫu intent gồm greeting, identity, funny, roasting, flirting, performance và sadness.
- Cụm response dialogue bank: 500 tổ hợp.
- Personality preset: 10.
- Animation nâng cao: 21 ánh xạ/duration.
- Không báo 150–200 intent hoặc 3.000–5.000 câu nếu chưa có dữ liệu thực tế.

## Tương thích

Endpoint và socket giữ nguyên. Root payload giữ `emotion` và `animation` hợp lệ cho FE V2. Trường `performance` và `engine` là bổ sung. Animation performance nâng cao không thay playback.

## Kiểm thử

Chạy:

```powershell
node --test test/ray-local.test.js test/ray-conversation.test.js test/live-room.test.js
```

24/24 test trong bộ RAY/Live Room đã đạt sau lần chạy xác minh cuối.

## Giới hạn Local Rules

- Không thay thế hiểu ngữ nghĩa phức tạp bằng LLM tự do.
- Fuzzy matching giới hạn; không nhận mọi lỗi chính tả.
- Không suy đoán metadata, tên bài hoặc ID không có trong dữ liệu công khai.
- MongoDB TTL và TTL index là nơi lưu memory chính; Map chỉ là fallback serverless.
- Model loopback tùy chọn vẫn chỉ được phép chọn lời dẫn, không sinh JSON ngoài mẫu.

## Prompt cho FE

Copy prompt sau để FE tải và triển khai tích hợp RAY:

```text
Bạn đang làm FE của ứng dụng Let's Hear. Backend đã triển khai RAY Local V4.
Đọc kỹ file RAY_LOCAL_V4_FE.md trong repository backend, sau đó cập nhật FE để:

1. Giữ socket chung hiện tại và đăng ký room:mascot:message.
2. Gọi POST /api/rooms/:roomId/mascot/ask bằng {messageId, consent:true, useContext:true, personalize:false} sau khi lưu thành công tin chat bắt đầu bằng @RAY.
3. Giữ các trường FE V2: emotion, animation, displayDurationMs, cards, reaction và message.
4. Hỗ trợ performance bổ sung: type, emotion, durationMs, prop, intensity và syncToBeat.
5. Whitelist hoạt ảnh cấp gốc không được giữ talk, wave, nod, celebrate ngoài danh sách hiện tại.
6. Nâng Three.js để xử lý performance.type: sing, dance, rap, jump, spin, laugh, wave, blush, dizzy, heart, sleep, celebrate; prop microphone chỉ hiện khi prop === "microphone".
7. Đồng bộ toàn phòng bằng eventId, serverTime và startedAt. Khử trùng eventId trong tối thiểu 5 phút. Không phát lại animation sau khi reconnect nếu đã hết durationMs.
8. Khi nhận queueAction.added === true, tin tưởng socket room:changed action ADD hiện có để làm mới hàng đợi. Không tự gọi playback hoặc thêm bài bằng API riêng.
9. Khi queueAction.added === false, hiển thị message riêng cho người dùng nếu cần; không retry. Các reason gồm host-only, no-card và full-or-duplicate.
10. Không tự phát bài, không đổi queue, không gọi PLAY/PAUSE/NEXT và không cấp quyền điều khiển phòng cho mascot.
11. Xử lý 403, 404, 429 và 503 theo trạng thái UI hiện có; giữ tin chat công khai nếu RAY thất bại.
12. Thêm tests cho dedup eventId, animation compatibility, reconnect, playback không bị thay đổi và queueAction.

Không thay backend. Chỉ báo thay đổi FE nếu cần.
Hợp đồng response mẫu, danh sách emotion/animation, reconnect và memory nằm trong RAY_LOCAL_V4_FE.md.
```
