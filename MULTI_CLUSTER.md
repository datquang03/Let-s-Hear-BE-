# Let's Hear · Mở rộng lưu trữ lịch sử nghe

## Phạm vi

MONGO_URI hoặc MONGODB_URI vẫn là database chính. Mặc định mọi dữ liệu tiếp tục ở đây. Chỉ ListeningHistory được chia theo từng đợt ghi. Không sao chép hoặc xóa bản ghi cũ. Thao tác này không giải phóng dung lượng đã dùng. Hãy thực hiện khi database chính còn đủ chỗ cho metadata, tài khoản, chat và các loại dữ liệu khác.

| Vị trí | Sau khi kích hoạt vị trí 2 |
|---|---|
|1 · MONGO_URI|Tất cả dữ liệu chính và lịch sử trước khi chuyển|
|2 · MONGO_URI_2|Lượt nghe mới, index và thông tin nhận dạng|
|3 · MONGO_URI_3|Chưa dùng cho tới khi đăng ký tiếp|

Các API giữ nguyên. Server gộp các trang theo listenedAt rồi _id giảm dần. Thống kê, xếp hạng, tìm kiếm, nghệ sĩ và đề xuất dùng tổng hợp nhiều nguồn. Kiểm tra trùng theo user, song, playbackId ở các nguồn cũ và unique index tại nơi ghi mới. Không nhập bản sao lịch sử cũ vào nguồn mới vì sẽ tính hai lần.

## Tạo project thứ hai

1. Trong cùng tổ chức Atlas chọn New Project, ví dụ LetsHear-History-02. Xem [giới hạn Atlas Free](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/). Mỗi project có tối đa một Free cluster. Kiểm tra chính sách tài khoản và vùng. Nếu không có Free hoặc màn hình xác nhận có phí, dừng trước khi tạo.
2. [Tạo cluster](https://www.mongodb.com/docs/atlas/tutorial/create-new-cluster/) trong project mới. Chọn Free, ưu tiên vùng gần backend. Tránh tùy chọn trả phí nếu mục tiêu là miễn phí.
3. [Cấu hình kết nối](https://www.mongodb.com/docs/atlas/connect-to-cluster/) cho project mới. Dùng database user riêng với readWrite trên letshear_history_02. Cho phép IP đi ra của backend và máy chạy lệnh bảo trì. Dùng TLS và mật khẩu ngẫu nhiên. Không chia sẻ URI trong chat hoặc commit file .env.
4. Lấy chuỗi Drivers / Node.js, chỉ rõ tên database trong URI. Mã hóa các ký tự đặc biệt trong tên đăng nhập và mật khẩu. Giữ nguyên MONGO_URI cũ, thêm biến sau vào secrets của mọi instance và máy bảo trì. Ví dụ minh họa

```dotenv
MONGO_URI_2=mongodb+srv://USER:PASSWORD@HOST/letshear_history_02?retryWrites=true&w=majority
```

## Chuyển nơi ghi

- Sao lưu database chính và các nguồn đã đăng ký. Kiểm tra khả năng khôi phục. Việc phân vùng không tạo bản sao dự phòng.
- Triển khai mã hỗ trợ nhiều cluster trên mọi instance trước. Chỉ đặt URI chưa kích hoạt chuyển ghi. Đảm bảo đích là database riêng có collection listeninghistories trống. Không cho hai ứng dụng cùng ghi vào đích.
- Đưa ứng dụng vào bảo trì, ngừng mọi instance cũ và chờ các request ghi hoàn tất. Cờ bên dưới xác nhận người vận hành đã làm bước này, bản thân script không dừng server. Không chạy đồng thời nhiều lệnh đăng ký.
- Từ thư mục be, chạy đúng một lần cho vị trí mới

```sh
node scripts/register-history.js 2 --writers-stopped
```

- Script tạo các index theo model, gồm unique partial user + song + playbackId. Collection database_routes chứa ID ngẫu nhiên xác thực thứ tự các nguồn, không lưu mật khẩu. Đăng ký lại vị trí đã kích hoạt sẽ kiểm tra nhận dạng. Nếu mất kết nối giữa chừng, giữ trạng thái bảo trì, kiểm tra URI, chạy lại cùng vị trí và xác minh kết quả.
- Khởi động lại mọi instance với toàn bộ URI. Kiểm tra GET /api/admin/databases bằng tài khoản admin, kiểm tra lịch sử cũ và thử gửi lại cùng playbackId. Mở lại lưu lượng sau khi xác minh.
- Lần sau thêm MONGO_URI_3, lặp lại quy trình với số 3. Không đổi thứ tự URI. Không xóa nguồn cũ hoặc khôi phục bản backend chỉ đọc cluster chính sau khi có ghi mới. Muốn gộp lại cần bảo trì, đối soát toàn bộ lịch sử và khóa trùng trước khi chuyển.

## Theo dõi

Ví dụ GET /api/admin/databases

```json
{"data":[{"slot":1,"role":"core","historyWriter":false,"online":true,"dataBytes":32000000,"indexBytes":7000000},{"slot":2,"role":"history","historyWriter":true,"online":true,"dataBytes":15000,"indexBytes":18000}]}
```

dataBytes và indexBytes là số liệu dbStats của riêng database, có thể null nếu dịch vụ không hỗ trợ. Đây không phải tổng dung lượng cluster. Theo dõi giới hạn thực và đặt cảnh báo trong Atlas. Chuyển nơi ghi thủ công, không tự phát sinh tài nguyên tính phí.

Nếu mất URI hoặc sai ID nguồn, yêu cầu phụ thuộc lịch sử sẽ lỗi thay vì hiển thị số liệu thiếu hay tự chuyển nơi ghi. Kiểm tra online, IP access list, quyền và bí mật, khôi phục đúng URI rồi restart. Người dùng có thể thử lại với cùng playbackId. Core vẫn cần hoạt động. Không có cơ chế tự chuyển đổi khi core hỏng.

Mỗi nguồn phụ dùng pool riêng tối đa 5 kết nối mỗi tiến trình, chưa kể kết nối giám sát. Mỗi truy vấn lịch sử đọc các nguồn liên quan. Tổng hợp theo người và bài có thể tốn RAM khi dữ liệu lớn. Đo độ trễ, lưu lượng liên vùng, giới hạn kết nối và RAM trước khi tăng số nguồn. Đây là phân vùng ở tầng ứng dụng, chưa có transaction xuyên cluster.
