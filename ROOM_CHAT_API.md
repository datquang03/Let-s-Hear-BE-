# Let's Hear • Chat trong phòng nghe chung

Dùng cùng phòng, cookie và socket với [Listen Together](./PLAYBACK_API_V3.md). Đây là hội thoại nhóm. Tất cả thành viên hiện tại, kể cả người mới vào, xem được tối đa 200 tin gần nhất của phòng. Trả lời một người vẫn công khai trong phòng. Không có hộp thư riêng.

## Tích hợp frontend

1. Tham gia phòng bằng API V3. Dùng lại socket đã xác thực trong NotificationBell hoặc socket provider chung. Đăng ký room:chat và room:typing trước khi tải lịch sử. Lọc theo roomId hiện tại.
2. GET lịch sử. Gộp với event đang đến theo _id, lấy revision cao nhất, sắp sequence tăng dần. Không làm nổi lại tin cũ khi mở phòng.
3. Khi bấm gửi, tạo clientId bằng crypto.randomUUID() và giữ nguyên nếu retry. Ghép tin đang gửi theo cặp sender._id và clientId. HTTP và socket có thể về theo thứ tự bất kỳ.
4. Hiển thị tên, avatar và phân biệt tin của mình bằng sender._id. Hiển thị bong bóng nổi cho SEND mới chưa xử lý, ví dụ 4–6 giây, giới hạn số bong bóng cùng lúc. REACTION cập nhật emoji tại chỗ, DELETE gỡ cả bong bóng và nội dung trích dẫn. Dùng text thuần, không render HTML. Tôn trọng prefers-reduced-motion.
5. Khi mất kết nối, GET lại trang mới nhất để đối soát, tải lại trang cũ đang hiển thị nếu cần cập nhật xóa và cảm xúc. Không gọi GET phòng, không đổi track, không ghi listens và không phát chuông thông báo cá nhân cho từng tin chat.
6. Khi đổi tài khoản, rời phòng, bị kick, nhận CLOSE hoặc 404 từ GET lịch sử, hủy request, gỡ listener và xóa dữ liệu cục bộ của phòng. Không chia sẻ cache giữa tài khoản. Không lưu nội dung chat trong playback-session.

## REST

Tiền tố C = /api/rooms/:roomId/chat. Nếu Axios đã có baseURL kết thúc bằng /api, dùng /rooms/:roomId/chat. Yêu cầu cookie đăng nhập, credentials include, JSON cho POST/PUT. Dữ liệu private, no-store. Mọi endpoint kiểm tra tư cách thành viên và hạn phòng.

| Method | URL | Kết quả |
|---|---|---|
| GET | C?limit=30 | 200 lịch sử theo trang, cũ trước mới sau |
| POST | C | 201 tin mới hoặc 200 tin đã nhận khi retry |
| POST | C/typing | Body {}, 204 không body, báo đang nhập trong 4 giây |
| PUT | C/:messageId/reaction | 200 đặt hoặc đổi một emoji của mình |
| DELETE | C/:messageId/reaction | 200 bỏ emoji của mình, không cần body |
| DELETE | C/:messageId | 200 xóa nội dung tin của mình, host xóa được tin của thành viên |

### Gửi tin

```json
{"clientId":"e40b392c-5241-4766-8b79-adc9da8b2963","text":"Đoạn điệp khúc này hay quá 🎧"}
```

Trả lời tin còn tồn tại trong cùng phòng

```json
{"clientId":"reply-001","text":"Đúng rồi!","replyTo":"650000000000000000000060"}
```

text từ 1–500 ký tự sau trim. clientId từ 8–100 chữ cái ASCII, số, dấu gạch ngang hoặc gạch dưới. Không gửi sender, thời gian hay quyền. Cùng người gửi và clientId chỉ tạo một tin trong 200 mục còn giữ. Nội dung hoặc replyTo khác với tin đã nhận trả 409. Không tự retry sau khi tin đã nằm ngoài lịch sử.

### Lịch sử

limit 1–50, mặc định 30. Lần đầu trả các tin mới nhất. GET C?before=42&limit=30 lấy tin cũ hơn sequence 42. GET C?after=42&limit=30 lấy tin mới hơn theo chiều tiến. Không dùng đồng thời before và after. Truyền nextCursor làm before cho trang cũ hoặc after cho chiều tiến. Giá trị là số sequence, không phải ObjectId. Trang mẫu rút gọn danh sách emoji.

```json
{
  "data":[{
    "_id":"650000000000000000000060",
    "sender":{"_id":"650000000000000000000051","username":"Minh","avatar":null},
    "clientId":"message-001","text":"Nghe cùng nhé 🎶","replyTo":null,
    "sequence":42,"revision":43,"createdAt":"2026-12-22T10:00:00.000Z",
    "reactions":[{"user":"650000000000000000000052","emoji":"🔥"}]
  }],
  "pagination":{"hasMore":true,"nextCursor":42},
  "meta":{"chatVersion":43,"oldestSequence":1,"emojis":["❤️","🔥","👏","🎵","😂","👍","😍","🥹","✨","🎧"]}
}
```

Gửi, xóa và thả cảm xúc trả {data: message} cùng cấu trúc từng phần tử trên. sender.username hoặc avatar có thể null. Khi xóa, text rỗng, reactions rỗng, replyTo null và có deletedAt. Nếu không có tin gốc trong dữ liệu đang giữ, hiển thị “Tin nhắn không còn khả dụng”.

sequence cố định khi tạo, revision tăng khi sửa trạng thái tin. Cả hai dùng bộ đếm chatVersion của phòng nên sequence có thể nhảy số. after chỉ lấy tin mới, không lấy thay đổi của tin cũ. Chat không đổi version của playback và không kéo dài hạn phòng.

### Cảm xúc

```json
{"emoji":"🔥"}
```

Chọn một trong meta.emojis. API này áp dụng cho từng tin. Hiệu ứng thả tim chung trên ảnh bìa vẫn dùng POST /api/rooms/:roomId/reactions của V3.

## Socket.IO

Gửi dữ liệu qua REST, nhận event bằng socket sẵn có. Server phát tới các thiết bị thành viên, gồm thiết bị gửi. Không cần emit join riêng. Không dùng notifications:new hay room:changed để render tin chat.

```js
function onChat({ roomId, action, message }) {
  if (roomId !== activeRoomId) return
  const old = byId.get(message._id)
  if (old && old.revision >= message.revision) return
  byId.set(message._id, message)
  renderHistory([...byId.values()].sort((a,b) => a.sequence - b.sequence))
  if (!old && action === "SEND" && !message.deletedAt) showBubble(message)
  if (message.deletedAt) dismissBubble(message._id)
}
socket.on("room:chat", onChat)
// Khi unmount gọi socket.off("room:chat", onChat)
```

room:chat có action SEND, REACTION hoặc DELETE. Xử lý idempotent kể cả khi đã nhận bản HTTP. Nếu hiển thị tin của chính mình ngay khi POST thành công, dùng cùng hàm gộp để tránh hai bong bóng.

room:typing có payload sau

```json
{"roomId":"650000000000000000000050","userId":"650000000000000000000051","until":1797933604000}
```

until là thời điểm hết hiệu lực tính bằng mili giây Unix. Bỏ qua bản thân, tự ẩn khi hết hạn hoặc khi nhận tin. Khi đang nhập chỉ POST /typing tối đa một lần mỗi 3 giây. Không gửi bản nháp lên server.

## Giới hạn và lỗi

Quota chat riêng 120 request/tài khoản/phút, tối đa 8 tin mới trong 10 giây mỗi người mỗi phòng trong cửa sổ tin lưu. Không gửi mỗi lần gõ. Lỗi trả {message}. 400 dữ liệu sai, 401 cần đăng nhập, 403 không có quyền xóa, 404 phòng hoặc tin không còn khả dụng, 409 tranh chấp hoặc trùng clientId khác nội dung, 429 cần chờ. Khi timeout hoặc 5xx, giữ draft, retry giới hạn với cùng clientId.

Tin nằm trong bản ghi phòng ở MongoDB. CLOSE hoặc người cuối rời sẽ xóa phòng. Hết hạn bị chặn truy cập ngay, TTL dọn dữ liệu sau. Tạo index của RoomChatQuota theo model/v3.model.js nếu tắt autoIndex. Nhánh VERCEL=1 dùng MongoDB change stream như V3, lưu tín hiệu theo ID, không sao chép nội dung chat vào collection tín hiệu.
