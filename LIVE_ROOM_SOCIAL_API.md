# Let's Hear · Live Room V4 cho FE

Phạm vi giai đoạn 1 là phòng riêng tối đa 20 thành viên. Dùng đường dẫn tương đối dưới `/api/rooms/:roomId`, cookie đăng nhập với `credentials: "include"` và body JSON. Không truyền userId của người gửi. Dùng lại Socket.IO V3 và ticket từ `POST /api/notifications/socket-ticket`. Chỉ xử lý sự kiện đúng roomId đang theo dõi.

## Nhận diện tính năng

Gọi `GET /features` khi vào phòng, sau khi đã xác nhận tư cách thành viên V3.

```json
{"data":{"version":4,"polls":true,"recap":true,"presence":true,"transport":"rest","heartbeatMs":20000,"leaseMs":65000,"states":["connected","muted","paused","playing"],"momentToleranceMs":5000,"mentions":true,"maxMentionUsers":5,"liveEmojis":["❤️","🔥","👏","🎵","😂","👍"],"chatEmojis":["❤️","🔥","👏","🎵","😂","👍","😍","🥹","✨","🎧"],"socketMode":"change-stream"}}
```

Nếu server cũ thiếu endpoint, giữ giao diện V3 cho phòng còn quyền truy cập. Nếu `presence=false` hoặc nhận `PRESENCE_DISABLED`, dừng heartbeat và hiển thị chưa rõ trạng thái. Các tính năng khác vẫn dùng được. `socketMode` cho biết cấu hình, không đảm bảo kết nối đang hoạt động.

## Trạng thái thiết bị

`PUT /presence` ngay khi bắt đầu nghe chung, mỗi 20 giây và ngay khi trạng thái đổi. Tạo tabId riêng cho mỗi tab, ví dụ crypto.randomUUID(), giữ nguyên khi socket kết nối lại. Dùng chữ và số ASCII, dấu gạch dưới hoặc gạch ngang, 1–100 ký tự. Tiếp tục gửi khi chuyển route nếu player vẫn nghe chung.

```json
{"tabId":"tab-02","state":"playing"}
```

`connected` là thiết bị đã vào phiên, `muted` là âm thanh chưa bật hoặc bị tắt, `paused` là tạm dừng, `playing` là thiết bị báo đang phát. Thành viên thiếu tín hiệu còn hạn có trạng thái `unknown` chỉ do server trả. Không suy ra khả năng nghe thực tế từ socket online, danh sách thành viên hay trạng thái phát của host.

`GET /presence`, PUT và DELETE cùng trả snapshot HTTP 200. Ví dụ cho phòng hai người

```json
{"data":{"roomId":"660000000000000000000001","revision":1800000000000,"serverTime":1800000000000,"members":[{"userId":"660000000000000000000002","state":"playing","expiresAt":"2027-01-15T08:01:05.000Z"},{"userId":"660000000000000000000003","state":"unknown","expiresAt":null}]}}
```

Socket `room:presence` gửi nguyên giá trị bên trong `data` khi trạng thái tổng hợp đổi. Gộp tối đa 10 phiên mỗi tài khoản trong phòng, ưu tiên playing > paused > muted > connected, cùng trạng thái lấy hạn xa nhất. Hạn tối đa 65 giây từ heartbeat, giới hạn thêm bởi JWT và hạn phòng.

- Dùng revision riêng từng phòng, tăng nhưng có thể nhảy số. Bỏ snapshot cũ hơn. Cùng revision vẫn cập nhật hạn từ serverTime mới hơn vì gia hạn cùng trạng thái không phát sự kiện. serverTime là Unix ms, expiresAt là ISO UTC.
- Khi đến hạn theo đồng hồ server, chuyển về unknown và lấy lại một snapshot cho cả nhóm hết hạn. Không tự dừng nhạc hay rời phòng. Khi reconnect, lấy ticket mới nếu cần, gửi PUT nếu còn nghe chung hoặc GET nếu chỉ xem. Đồng bộ chat theo [hướng dẫn chat](ROOM_CHAT_API.md). Không GET toàn phòng sau từng tương tác.
- Khi thoát chế độ nghe chung hoặc đóng tab, gọi `DELETE /presence` với body dưới đây, có thể dùng fetch keepalive. Hủy timer và listener của phòng. Tab khác vẫn giữ phiên. Logout dọn theo phiên đăng nhập, kick hoặc leave dọn theo thành viên, đóng hoặc hết hạn phòng vô hiệu hóa toàn bộ.

```json
{"tabId":"tab-02"}
```

## Chat có mốc nhạc và nhắc tên

`POST /chat` giữ clientId 8–100 ký tự cùng bảng ký tự như tabId. text dài 1–500 đơn vị UTF-16 sau trim. moment, mentions và replyTo đều tùy chọn. Ví dụ gửi một tin duy nhất

```json
{"clientId":"moment-001","text":"🎸 @Đức Anh nghe nhé!","moment":{"queueItemId":"660000000000000000000004","positionMs":83000},"mentions":[{"userId":"660000000000000000000003","start":3,"end":11}]}
```

HTTP 201 khi tạo, 200 khi gửi lại cùng nội dung đã nhận

```json
{"data":{"_id":"660000000000000000000006","clientId":"moment-001","sender":{"_id":"660000000000000000000002","username":"Minh","avatar":null},"text":"🎸 @Đức Anh nghe nhé!","replyTo":null,"sequence":7,"revision":7,"createdAt":"2027-01-15T08:00:00.000Z","reactions":[],"moment":{"queueItemId":"660000000000000000000004","positionMs":83000,"songId":"660000000000000000000005","title":"Mưa","artist":"An","coverImage":null},"mentions":[{"userId":"660000000000000000000003","username":"Đức Anh","start":3,"end":11}]}}
```

- Lấy ID mục đầu hàng đợi, kể cả khi bài lặp cùng songId. positionMs là số nguyên từ 0 đến floor(durationSeconds × 1000). Đồng hồ phòng tính bằng position giây × 1000 cộng số ms từ anchor nếu đang phát, giới hạn ở cuối bài. Dung sai ±5000 ms. Server lấy metadata, ảnh có thể null. Không gửi audio hay token. Hiển thị 83000 thành 1:23. Mốc chỉ dùng để thảo luận, không gọi seek, replay hoặc tăng lượt nghe.
- Tính offset trên `const text = draft.trim()`. `text.slice(start,end)` phải khớp đúng `@Đức Anh` hoặc `@{Đức Anh}` bao gồm dấu @, end loại trừ. Không đổi hoa thường hay chuẩn hóa Unicode thêm. Emoji 🎸 chiếm hai đơn vị. Tách tên khỏi từ liền kề bằng khoảng trắng, tránh email. Tối đa 100 vùng không chồng lấn, 5 userId khác nhau, chỉ thành viên hiện tại có tài khoản hoạt động. Server xác minh username. Tô sáng bằng text an toàn, mở hồ sơ theo userId, đếm theo ID tin để tránh trùng. Không có chuông hay thông báo bên ngoài.
- `room:chat` có dạng `{roomId,action,message}`, action là SEND, REACTION hoặc DELETE. message giống data HTTP và phần tử lịch sử. Ghép theo _id và revision mới nhất. Tin cũ có thể thiếu moment và mentions. Reply công khai có replyTo là ID tin gốc, có thể có mốc riêng. Khi xóa, thay toàn bộ tin bằng bản đã xóa, xóa cả preview ở mọi reply, mốc và lượt nhắc trong cache. Ví dụ sự kiện xóa

```json
{"roomId":"660000000000000000000001","action":"DELETE","message":{"_id":"660000000000000000000006","clientId":"moment-001","sender":{"_id":"660000000000000000000002","username":"Minh","avatar":null},"text":"","replyTo":null,"sequence":7,"revision":8,"createdAt":"2027-01-15T08:00:00.000Z","deletedAt":"2027-01-15T08:00:03.000Z","reactions":[]}}
```

Nếu mất phản hồi, gửi lại đúng body với cùng clientId kể cả sau NEXT. Chống trùng theo người gửi trong 200 tin còn lưu ở phòng. Phân trang before/after như V3. Khi bị từ chối mốc rõ ràng, cho người dùng chọn bỏ mốc và gửi văn bản với clientId mới.

## Cảm xúc bay quanh bìa

`POST /reactions` trả 204 không body, kể cả retry trùng. Client cũ có thể chỉ gửi emoji trong liveEmojis. clientReactionId tùy chọn cùng quy tắc ký tự và độ dài như tabId. Dùng mã mới cho mỗi lần bấm, giữ nguyên khi retry trong 30 giây theo tài khoản và phòng.

```json
{"emoji":"🔥","clientReactionId":"tap-001"}
```

Chỉ nhận `room:changed` với action REACTION

```json
{"roomId":"660000000000000000000001","version":12,"action":"REACTION","reaction":{"user":"660000000000000000000002","emoji":"🔥","clientReactionId":"tap-001","eventId":"3ba0d99a-7b05-4d40-b420-eae3aa919111","queueItemId":"660000000000000000000004","serverTime":1800000000000}}
```

Ghép hiệu ứng cục bộ bằng user và clientReactionId nếu có. Bỏ trùng theo eventId, không theo version playback. Đếm user khác nhau trong 5000 ms theo serverTime và queueItemId (null khi trống). Không tải lại phòng, ghi vào chat hay cộng listens. Không phát lại hiệu ứng cũ khi reconnect. Cảm xúc trên tin dùng chatEmojis với `PUT /chat/:messageId/reaction` hoặc DELETE để bỏ, nhận `room:chat`.

## Lỗi và hạn mức

```json
{"message":"Bài đang phát đã đổi","code":"MOMENT_TRACK_CHANGED"}
```

| HTTP | code nếu có | Xử lý |
|---|---|---|
|400|INVALID_PRESENCE, INVALID_REACTION, INVALID_MOMENT, INVALID_MENTIONS|Kiểm tra state, emoji, thời lượng hoặc chọn lại tên. ID sai định dạng có thể chỉ trả message.|
|401 / 404|Có thể thiếu code|Kiểm tra đăng nhập hoặc quyền thành viên, dừng đồng bộ khi mất quyền hoặc phòng hết hạn.|
|409|MOMENT_TRACK_CHANGED, MOMENT_OUT_OF_SYNC, MOMENT_UNAVAILABLE|Lượt phát đổi, mốc lệch hoặc bài không khả dụng. Giữ bản nháp.|
|409|CHAT_ID_CONFLICT, REACTION_ID_CONFLICT|Mã cũ đã dùng cho nội dung khác.|
|409|PRESENCE_BUSY|Thử lại sau một khoảng ngẫu nhiên ngắn.|
|429|PRESENCE_TAB_LIMIT, REACTION_RATE_LIMIT, LIVE_RATE_LIMIT|Đóng phiên thừa hoặc chờ hết cửa sổ giới hạn.|
|503|PRESENCE_DISABLED|Tắt hiển thị trạng thái trực tiếp.|

Mỗi tài khoản dùng chung 90 yêu cầu/phút cho features và presence, 120 yêu cầu/phút cho live reactions và tối đa 8 cảm xúc mới mỗi 5 giây trên mọi tab và phòng. Chat giữ quota riêng 120 yêu cầu/phút và 8 tin mới/10 giây. Không retry dồn dập.

## Triển khai

- `LIVE_ROOM_PRESENCE=0` để tắt, mặc định bật. Đồng nhất cấu hình và đồng hồ các máy. Chế độ local phát socket trong một tiến trình. Nhiều instance dùng `VERCEL=1`, MongoDB replica set chung có change stream, tiến trình Socket.IO chạy liên tục và cơ chế NotificationSignal V3. Không cần Redis. Nếu thiếu hạ tầng đồng bộ, dùng một instance hoặc tắt presence. Socket không bảo đảm bù sự kiện khi mất kết nối.
- Không cần chuyển đổi tin cũ. Nếu tắt autoIndex, tạo index theo `model/live-room.model.js` trước triển khai. Cả RoomPresence, RoomLiveBudget và RoomReactionWindow có _id duy nhất và TTL `{expires:1}` với expireAfterSeconds 0. RoomPresence thêm `{due:1}` và `{"leases.key":1}`. TTL MongoDB dọn bất đồng bộ. Hạn phiên được kiểm tra lúc đọc/ghi và quét khoảng 5 giây khi có socket, không chờ TTL xóa tài liệu phòng.
- Snapshot, hạn mức và chống trùng dùng MongoDB. Heartbeat không gia hạn phòng, sửa updatedAt, version, chatVersion, playback session hay quota nghe nhạc.

## Live Poll và Listening Party Recap

Xem [API bình chọn và tổng kết phòng](LIVE_POLL_RECAP_API.md) để tích hợp hai cờ `polls` và `recap`. Khi nâng cấp database V3/V4, cần chạy migration TTL phòng trong hướng dẫn này trước khi nhận lưu lượng mới.

## RAY V2 trong Live Room V4

Mặc định `mascotAI` là false. Cấu hình `RAY_ENDPOINT` bằng URL HTTPS đầy đủ của Chat Completions, `RAY_API_KEY`, `RAY_MODEL` và `RAY_MODERATOR` (mô hình chat riêng trả chính xác ALLOW hoặc DENY). Chỉ đặt `RAY_ENABLED=1` sau khi xác minh nhà cung cấp, chính sách lưu dữ liệu, kiểm duyệt và giao diện xin phép từng câu hỏi. Cờ chỉ kiểm tra cấu hình cục bộ. Cả ba lượt gọi dùng chung 7 giây và giới hạn lần lượt 8, 160, 8 token đầu ra.

Sau khi lưu chat công khai bắt đầu bằng `@RAY ` và được người gửi đồng ý, gọi `POST /api/rooms/:roomId/mascot/ask` bằng cookie với `{"messageId":"…","consent":true}`. Chỉ nhận tin trong 60 giây. Khi xin phép, nêu rõ AI nhận câu hỏi đã lọc và có thể nhận tên bài, nghệ sĩ, thể loại, trạng thái phát của bài đầu hàng đợi và thông tin tối đa 5 bài gợi ý. Bộ lọc theo mẫu có thể bỏ sót thông tin cá nhân trong văn bản tự do. Không nhập dữ liệu riêng tư.

V2 nhận diện câu hỏi tiếng Việt và tiếng Anh theo từ khóa. Ví dụ `@RAY Bài này của ai?`, `@RAY Gợi ý bài tương tự đi`, `@RAY Find Dem Xanh`. Backend tìm theo tên bài, nghệ sĩ, thể loại và kiểm tra khả năng phát. Khi gợi ý, mô hình chỉ chọn ngôn ngữ và số thứ tự bài (tối đa 8 token). Backend dựng lời gợi ý rồi kiểm duyệt. Nếu bài hoặc trạng thái phát đã đổi trong lúc xử lý câu hỏi phụ thuộc bài hiện tại, API trả 503.

Mỗi phút cho phép 30 yêu cầu HTTP mỗi tài khoản, tối đa 3 câu hỏi mới mỗi tài khoản, 10 mỗi phòng và 100 toàn hệ thống. Câu hỏi bị từ chối cũng có thể tính vào hạn mức. Trong thời hạn tin, retry thành công trả lại cùng `data`, không phát lại. Yêu cầu trùng đang chạy hoặc từng thất bại trả 429. Dùng `eventId` để gộp `data` và sự kiện `room:mascot:message`. Khi gặp 403, 404, 429 hoặc 503, dùng lời bình cục bộ. Bản ghi khử trùng và tín hiệu có TTL 5 phút.
