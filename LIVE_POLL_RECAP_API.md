# Let's Hear · Live Poll và Listening Party Recap

Dùng cookie, socket và URL gốc `/api/rooms/:roomId` như [Live Room V4](LIVE_ROOM_SOCIAL_API.md). Body JSON, credentials include. `GET /features` thêm `polls: true` và `recap: true`. Nếu thiếu cờ, FE giữ giao diện cũ. Không chuyển chat hay reaction đã có thành poll. Cả hai tính năng độc lập với vote hàng đợi, quyền phát, listens và version playback.

## Mở và trả lời bình chọn

Chỉ host hiện tại được `POST /polls`. Mỗi phòng có tối đa một poll mở. Ví dụ

```json
{"clientId":"poll-2026-001","question":"Nghe thể loại nào tiếp theo?","options":["Pop","Rock"],"durationSeconds":30}
```

clientId dài 8–100 ký tự ASCII gồm chữ, số, gạch ngang hoặc gạch dưới. question sau trim dài 1–200 đơn vị UTF-16. Có 2–4 chuỗi lựa chọn, mỗi chuỗi dài 1–80 sau trim, phân biệt sau chuẩn hóa NFC và bỏ qua hoa thường. durationSeconds nguyên từ 15 đến 60. HTTP 201 khi tạo, 200 khi host retry cùng nội dung và mã của poll gần nhất. Khóa chống trùng theo tài khoản và phòng tồn tại đến khi phòng bị xóa. Dùng mã mới cho câu hỏi mới.

`GET /polls/current` trả 200 với `{"data":null}` nếu chưa có poll. Nếu đã có, trả poll đang mở hoặc kết quả gần nhất. POST, PUT và DELETE thành công cũng trả snapshot cá nhân dạng này

```json
{
  "data": {
    "roomId":"660000000000000000000001",
    "pollId":"07629217-f1db-41ef-88a0-cd7658183ffb",
    "question":"Nghe thể loại nào tiếp theo?",
    "options":[{"id":"1","label":"Pop","count":2},{"id":"2","label":"Rock","count":1}],
    "endsAt":"2027-01-15T08:00:30.000Z",
    "status":"OPEN",
    "revision":4,
    "serverTime":1800000000000,
    "myOptionId":"2"
  }
}
```

`PUT /polls/:pollId/vote` dùng id chuỗi từ options

```json
{"optionId":"2"}
```

`DELETE /polls/:pollId/vote` không cần body. Mỗi tài khoản một phiếu, đổi bằng PUT khác. Gửi lại lựa chọn hiện có hoặc rút khi chưa bỏ phiếu giữ nguyên revision. myOptionId bằng null nếu chưa chọn. Phiếu đã được chấp nhận vẫn tính khi thành viên rời phòng, người rời mất quyền xem và sửa. Chuyển host không hủy poll.

Thời gian ISO UTC, serverTime là Unix ms. Lấy thời gian còn lại từ Date.parse(endsAt) trừ serverTime, dùng đồng hồ đơn điệu của trình duyệt để đếm tiếp. MongoDB kiểm tra thành viên và thời hạn ngay lúc ghi. Khi thời gian còn lại về 0, khóa nút và GET một lần nếu chưa nhận CLOSED. Không cần gọi GET phòng hoặc polling mỗi giây.

### Socket room:poll

```json
{"roomId":"660000000000000000000001","pollId":"07629217-f1db-41ef-88a0-cd7658183ffb","question":"Nghe thể loại nào tiếp theo?","options":[{"id":"1","label":"Pop","count":2},{"id":"2","label":"Rock","count":1}],"endsAt":"2027-01-15T08:00:30.000Z","status":"CLOSED","revision":5,"serverTime":1800000030100}
```

- Snapshot công khai chỉ có số tổng hợp. Không có myOptionId hay danh tính người bỏ phiếu. Dùng REST để xác định lựa chọn cá nhân. Giữ lựa chọn riêng khi nhận sự kiện cùng pollId, xóa khi đổi pollId.
- revision tăng theo phòng qua cả lần mở poll mới. Bỏ snapshot công khai cũ hoặc trùng. Nếu socket đến trước phản hồi PUT, vẫn lấy myOptionId của phản hồi cho đúng poll. Khi reconnect hoặc quay lại tab, GET current để đồng bộ cả thay đổi từ thiết bị khác.
- Không tự chuyển bài khi kết thúc. Khi phòng đóng, dừng đếm và bỏ listener. Kết quả poll không nằm trong recap.

## Tổng kết phòng

`GET /recap` trả 200. Khi phòng đang mở, thành viên hiện tại xem số liệu tạm với endedAt null. Sau khi kết thúc chỉ tài khoản hoạt động trong danh sách thành viên ngay trước lúc đóng được đọc trong 24 giờ. Người cuối LEAVE vẫn được xem. Người đã rời trước đó hoặc bị kick và không còn trong phòng không có quyền. Giữ roomId để mở lại trang khi phòng gốc đã bị xóa.

```json
{
  "data": {
    "roomId":"660000000000000000000001",
    "startedAt":"2027-01-15T08:00:00.000Z",
    "endedAt":"2027-01-15T08:12:00.000Z",
    "partial":false,
    "uniqueMembers":8,
    "tracksStarted":3,
    "playingMs":543000,
    "messagesSent":15,
    "liveReactions":9,
    "highlights":[
      {"songId":"660000000000000000000005","starts":2,"reactions":6},
      {"songId":"660000000000000000000006","starts":1,"reactions":3}
    ]
  }
}
```

| Chỉ số | Phạm vi |
|---|---|
|startedAt, endedAt|Lúc tạo phòng (null nếu thiếu) và lúc CLOSE, LEAVE cuối hoặc expires của phòng, kể cả worker chạy muộn.|
|partial|true nếu phòng có trước triển khai, thiếu thời điểm tạo hoặc thiếu thời lượng khi ghi. Chỉ hiển thị phần quan sát được. Không nội suy từ tin cũ hay lịch sử nghe.|
|uniqueMembers|Số tài khoản riêng biệt từng ghi nhận trong phòng, gồm host và người đã rời hoặc bị kick. Không phải danh sách quyền xem.|
|tracksStarted|Mỗi queueItemId tính một lần khi đồng hồ chuyển sang phát với thời lượng còn lại dương. Cùng songId ở hai mục tính hai lượt. Thêm vào queue, pause, resume, seek trên cùng mục không tạo thêm lượt.|
|playingMs|Tổng ms đồng hồ phòng ở trạng thái phát, mỗi đoạn giới hạn bởi thời lượng còn lại. Không cộng khoảng pause hay phần nhảy qua do seek. Không nhân số thành viên và không đại diện thời gian nghe cá nhân.|
|messagesSent|Tin chat được tạo thành công, kể cả reply, tin đã xóa hoặc đã trôi khỏi lịch sử. Áp dụng chống trùng V4 trong 200 tin còn lưu.|
|liveReactions|Mỗi lần thả cảm xúc trực tiếp được chấp nhận, kể cả khi chưa có bài. Không tính emoji trên tin. Giữ clientReactionId khi retry trong cửa sổ 30 giây của V4. Client cũ thiếu mã thì mỗi POST được chấp nhận là một lần riêng.|
|highlights|Tối đa 5 songId đã phát, gộp số lượt bắt đầu và cảm xúc gắn với các queueItemId đó, kể cả lúc tạm dừng. Xếp giảm dần theo reactions rồi starts, hòa thì theo songId tăng dần. FE tra metadata công khai theo ID nếu còn khả dụng.|

Socket `room:recap` chỉ báo có kết quả cho người có quyền

```json
{"roomId":"660000000000000000000001"}
```

Gọi GET recap khi nhận tín hiệu, hoặc khi mở lại sau mất kết nối. Không phụ thuộc thứ tự với sự kiện CLOSE. Không có nội dung chat, câu hỏi, mã mời, token, link audio hay danh tính người bỏ phiếu trong tổng kết.

## Lỗi và quota

```json
{"message":"Đã hết giờ","code":"POLL_ENDED"}
```

| HTTP | code | Cách xử lý |
|---|---|---|
|400|INVALID_POLL, INVALID_OPTION|Kiểm tra câu hỏi, thời lượng và lựa chọn.|
|401|Có thể thiếu code|Đăng nhập lại.|
|403|POLL_HOST_ONLY|Kiểm tra lại host.|
|404|POLL_NOT_FOUND hoặc thiếu code|Sai poll, thiếu quyền, phòng hoặc recap hết hạn.|
|409|POLL_OPEN, POLL_BUSY|Đọc lại current trước khi thử lại.|
|409|POLL_ID_CONFLICT|Mã đã dùng cho nội dung khác hoặc poll cũ đã bị thay.|
|409|POLL_ENDED|Dừng gửi phiếu và lấy kết quả.|
|429|LIVE_RATE_LIMIT|Poll và recap dùng chung 120 request mỗi phút mỗi tài khoản trên mọi phòng và tab. Chờ sang phút tiếp theo.|

## Triển khai backend

1. Dừng các tiến trình cũ có thể tạo lại TTL phòng. Cấu hình MONGO_URI hoặc MONGODB_URI như ứng dụng. Chạy `node scripts/migrate-party-indexes.js` với quyền tạo và bỏ index trước khi mở lưu lượng. Chạy lại được. Không cần backfill số liệu.
2. Script tạo index theo model, gồm ListeningRoom `{closing:1,expires:1}`, `{"poll.status":1,"poll.endsAt":1}`, TTL `{purgeAt:1}` và PartyRecap TTL `{expires:1}` đều expireAfterSeconds 0. _id của PartyRecap là ID phòng duy nhất. Script bỏ TTL cũ một trường expires của ListeningRoom để tránh MongoDB xóa phòng trước khi lưu recap. Không bỏ TTL các collection khác. Không để bản cũ chạy song song.
3. Duy trì ít nhất một tiến trình Node chạy attachNotifications liên tục, kể cả khi không có socket. Worker kiểm tra mỗi giây. Nếu worker dừng, phòng vẫn hết quyền đúng hạn, dữ liệu phòng chờ worker hoặc GET recap xử lý. Chốt poll bằng cập nhật có điều kiện, lưu recap bằng upsert một lần sau khi khóa ghi phòng, rồi mới đánh dấu purgeAt và xóa phòng. MongoDB TTL dọn vật lý bất đồng bộ. GET từ chối sau 24 giờ.
4. Không có biến môi trường mới. Local dùng một tiến trình. Nhiều instance dùng VERCEL=1, MongoDB replica set chung hỗ trợ change stream và NotificationSignal V3. Đồng bộ đồng hồ máy chủ. Socket có thể mất sự kiện nếu tiến trình dừng sau khi ghi, REST là nguồn khôi phục.
