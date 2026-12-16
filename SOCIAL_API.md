# Trạng thái online và bình luận bài hát

Các API dùng cookie đăng nhập hiện tại. Khi gọi từ một origin khác, dùng
`credentials: "include"` với fetch hoặc `withCredentials: true` với Axios.

## Trạng thái online

Đăng nhập thường, đăng nhập Google và các API có middleware xác thực tự cập nhật
phiên. Khi người dùng đang mở ứng dụng, gọi `POST /api/auth/heartbeat` mỗi 60 giây
và khi quay lại tab. Dừng khi đăng xuất hoặc nhận 401. Không cần gửi body.
Nếu ứng dụng vẫn phát nhạc khi ẩn tab, có thể tiếp tục gửi trong lúc phát.

Đọc `data.isOnline` từ `GET /api/auth/me`, `GET /api/users/:id` hoặc từng phần tử
của danh sách người dùng. Bài hát có `owner.isOnline` và bình luận có
`author.isOnline` khi tác giả còn tồn tại. Tải lại dữ liệu để cập nhật chấm trạng thái.
Backend ghi tối đa một lần mỗi 30 giây cho một phiên đang hoạt động. Phiên hết
online sau 120 giây kể từ lần ghi cuối hoặc khi đăng xuất. Tài khoản còn phiên
khác đang hoạt động vẫn online. `isActive` tiếp tục biểu thị quyền sử dụng tài khoản.

## Xem hồ sơ từ bình luận

Giữ trang `/profile` cho tài khoản đang đăng nhập. Với tác giả khác, frontend
có thể thêm trang chỉ đọc `/profile/:userId`. Khi bấm tên hoặc avatar, lấy
`comment.author._id` (tương tự cho phản hồi). Nếu không còn tác giả thì bỏ liên kết.
Tại trang mới, dùng `const { data } = await userApi.get(userId, signal)` để gọi
`GET /api/users/:id`. Đọc ID từ URL để tải lại trang vẫn hoạt động.

Người dùng đã đăng nhập xem người khác chỉ nhận `_id, username, avatar, role,
createdAt, isOnline`. Chủ tài khoản và admin vẫn nhận thông tin tài khoản.
Chỉ hiển thị nút sửa hồ sơ cá nhân khi ID trùng với tài khoản đăng nhập.
API trả 401 nếu chưa đăng nhập, 400 khi ID sai định dạng, 404 khi không tìm
thấy hoặc khi người dùng thường xem tài khoản bị khóa.

## Bình luận

`GET /api/songs/:id` trả thêm `data.commentCount` gồm cả phản hồi.
Các đường dẫn dưới đây nối sau `/api/songs/:id/comments`. GET cho phép khách đọc.
Các thao tác khác yêu cầu đăng nhập và sử dụng JSON.

| Method | Đường dẫn nối thêm | Nội dung |
| --- | --- | --- |
| GET | `?page=1&limit=20` | Bình luận gốc, mới nhất trước |
| POST | Để trống | `{"content":"Đoạn điệp khúc hay quá!"}` |
| GET | `/:commentId/replies?page=1&limit=20` | Phản hồi, cũ nhất trước |
| POST | `/:commentId/replies` | `{"content":"Mình cũng thích đoạn đó."}` |
| PUT | `/:commentId/reaction` | `{"icon":"❤️"}` để đặt hoặc đổi cảm xúc |
| DELETE | `/:commentId/reaction` | Gỡ cảm xúc của mình |

Nội dung từ 1 đến 2000 ký tự sau khi bỏ khoảng trắng hai đầu. Hiển thị dưới
dạng văn bản thuần. Chỉ trả lời bình luận gốc. Có thể thả cảm xúc cho cả
phản hồi bằng ID của phản hồi. Mỗi người có một cảm xúc trên mỗi mục.

GET trả `data` là mảng, `pagination` gồm `page, limit, total` cho cấp hiện tại
(tối đa 50 mục mỗi trang) và `icons` gồm 👍 ❤️ 😂 😮 😢 😡.
Mỗi mục gồm `_id, song, parent, author, content, createdAt, updatedAt, replyCount,
reactions, myReaction`. Ví dụ `reactions` là `{"❤️":3,"👍":1}` và `myReaction`
là emoji hoặc null. POST trả mục mới trong `data` với HTTP 201. PUT và DELETE trả
`data` gồm `_id, reactions, myReaction` để cập nhật đúng mục trên giao diện.

Chạy `npm test` để kiểm thử trên MongoDB tạm. Lần đầu thư viện có thể tải MongoDB.
