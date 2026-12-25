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
