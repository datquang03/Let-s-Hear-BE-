# RAY Local 2.0 · Báo cáo triển khai

## Kết quả rà soát

FE có bộ luật opinion, rayController, rayInbox và cảnh Three.js ở rayScene. Backend trước thay đổi gọi dịch vụ AI qua HTTPS. Không tìm thấy trọng số hoặc runtime LLM đang chạy ở các vị trí và cổng local đã kiểm tra. Cấu hình hiện tại bật RAY và dùng local-rules. Biến RAY_LOCAL_MODEL để trống. Những biến AI cloud cũ trong .env không còn được đọc bởi RAY.

MongoDB giữ Song, Artist, Album, Playlist, Favorite, Room. Kho lịch sử có thể chia nhiều cụm. Dùng recentHistory và songCounts thay vì giả định một collection. Không đọc playlist riêng, DM hay danh sách chat của thành viên. Sử dụng xác thực hiện tại, chỉ tìm một tin có consent theo phòng, tài khoản và tuổi tin. Khi phát, kiểm tra lại quyền, tin, tài khoản, thành viên và khử trùng eventId. Không có lệnh điều khiển phòng. Không thay đổi provider, dữ liệu cũ hay migration.

## File thay đổi

| File trong be | Nội dung |
|---|---|
| service/ray-intent.js (mới) | Nhận diện 25 ý định, từ đồng nghĩa, điều kiện, câu nối tiếp |
| service/ray-dialogue.js (mới) | 20 biến thể ghép cho mỗi ý định, 500 tổ hợp, 10 chế độ tính cách và dữ liệu có kiểm soát |
| model/album.model.js, routes/album.route.js | Mô tả album công khai, quản trị viên có thể tạo và sửa |
| service/ray-runtime.js (mới) | Hàng đợi loopback, xác thực lựa chọn, fallback |
| service/mascot.service.js | Điều phối, bộ nhớ giới hạn, kiểm tra trước và sau, payload |
| service/mascot-music.service.js | Tìm kiếm, ngữ cảnh phòng, xếp hạng, HEAD R2 và xác minh ID |
| service/recommendation.service.js | Xuất hàm tính trung bình trọng số hiện có |
| routes/live-social.route.js | Xóa bộ nhớ và giữ hợp đồng V4 |
| test/live-room.test.js, test/ray-local.test.js (mới) | HTTP, socket, MongoDB, runtime, phân loại và xếp hạng |
| .env.example, LIVE_ROOM_SOCIAL_API.md, RAY_V2_FE.md | Cấu hình và hợp đồng tích hợp |

Trong fe/src, thêm pages/RayCards.jsx. Chỉnh pages/RoomChat.jsx, pages/ChatTimeline.jsx, pages/RoomStudio.jsx, pages/useRoomChat.js, services/roomChatApi.js để xin phép, tách phòng và hiển thị thẻ. Chỉnh pages/RadioMascot.jsx, pages/rayEngine.js, pages/rayScene.js, components/studio/studioMeter.js cho cooldown, chuyển động và trạng thái chờ. Dùng lại tín hiệu RMS/bass của meter nếu có. Khi thiếu tín hiệu, dùng chuyển động nền. Liên kết mở chi tiết bài hát theo ID, không tự phát.

## Hợp đồng và giới hạn

Thêm DELETE /api/rooms/:roomId/mascot/context. Giữ POST /api/rooms/:roomId/mascot/ask và room:mascot:message. Không thêm sự kiện WebSocket. ray-thinking là sự kiện nội bộ FE. Xem [API](LIVE_ROOM_SOCIAL_API.md) và [FE](RAY_V2_FE.md). Tăng giới hạn câu hỏi mới mỗi tài khoản từ 3 lên 8 mỗi phút để hỗ trợ chuỗi câu nối tiếp. Giới hạn phòng vẫn là 10.

Tìm theo tên, nghệ sĩ, album, genre, mood và tag trong tập tối đa 80 ứng viên. Chuẩn hóa trọng số, ưu tiên khớp đủ, giảm lặp nghệ sĩ và bài trong queue, loại ID vừa đề xuất khi hỏi bài khác. Dữ liệu cá nhân chỉ tham gia khi được phép. Không có semantic search, không nhận biết mọi lỗi chính tả. Phòng đông dùng tín hiệu tổng hợp từ hàng đợi, phiếu và phản ứng, không phân tích tự động các tin chat khác. Chưa tổng hợp sở thích từ nhiều lời nhắn hay khởi tạo poll. Bộ nhớ ngắn hạn chưa chia sẻ giữa tiến trình.

Không thêm phân tích audio nền hay ghi đè tag. Chỉ dùng thuộc tính có sẵn. Một số trường như BPM, năng lượng, ngôn ngữ và loại giọng chưa có cột riêng trong schema hiện tại, chủ yếu phụ thuộc tag. Xếp hạng thịnh hành chỉ trong tập ứng viên. HEAD kiểm tra R2 công khai, không tải file. Các URL Blob dùng bộ kiểm tra hiện có.

Lời thoại là tổ hợp các đoạn viết sẵn. Model tùy chọn chọn lời dẫn và lý do bằng chỉ số JSON, không sinh câu tự do. Các kết quả giới hạn trong nhãn công khai và mẫu được kiểm soát. Lọc văn bản theo mẫu không đảm bảo nhận diện mọi nội dung nhạy cảm.

## Kiểm thử

- Backend node --test đạt 57/57. Live Room với VERCEL=1 và MongoMemoryReplSet đạt 18/18 riêng.
- FE node --test đạt 87/87. ESLint các file chỉnh sửa không báo lỗi. Vite build thành công với cảnh báo chunk trên 500 kB.
- Một lượt đo 8 POST ask qua HTTP loopback với MongoDB thử nghiệm, 3 bài và không dùng LLM, lần lượt 15,8 / 15,3 / 15,4 / 14,1 / 13,9 / 12,3 / 12,5 / 13,2 ms. Không bao gồm POST chat. Không đại diện cho production.
- Model, timeout và lỗi R2 được mô phỏng. Chưa đo inference LLM thật, chưa kiểm tra R2 thật cho luồng này, chưa xác minh bằng trình duyệt với âm thanh thực hoặc chạy tải production.
