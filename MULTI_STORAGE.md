# Let's Hear · Vercel Blob và Cloudflare R2

Backend chọn một nơi lưu cho mỗi file mới. URL công khai tiếp tục nằm trong audioFile hoặc coverImage. Không cần chuyển dữ liệu cũ hay chạy migration MongoDB. Hỗ trợ nhạc, ảnh bìa bài hát, album và playlist. Avatar và upload local giữ luồng hiện tại.

## Chọn chế độ

| MEDIA_STORAGE | Hoạt động |
|---|---|
|vercel (mặc định)|Upload Vercel Blob như cũ. Giữ fallback local hiện có khi chưa cấu hình Blob.|
|r2|Upload file mới vào R2. Đọc được URL Vercel Blob đã lưu.|
|auto|Khi tổng số byte Blob đang dùng cộng kích thước file mới đạt hoặc vượt VERCEL_BLOB_SWITCH_BYTES, chuyển file này sang R2. Cần cấu hình đủ hai kho.|

Ngưỡng là chính sách định tuyến cho từng file. Ví dụ tổng hiện tại 780 MB, ngưỡng 800 MB, file 25 MB vào R2, file 5 MB vẫn có thể vào Blob. Backend liệt kê metadata cả kho, cache 60 giây theo tiến trình. Không đặt chỗ cho upload đang chạy. Chọn ngưỡng thấp hơn hạn mức thực để chừa chỗ cho upload đồng thời. Không tự chuyển kho nếu đo thất bại hoặc PUT bị lỗi. Không tự tạo bucket, xóa, sao chép hay sao lưu file.

## 1. Cloudflare

- Tạo bucket riêng cho nội dung công khai, dùng R2 tiêu chuẩn với endpoint theo account ID. Tạo S3 API token chỉ có quyền Object Read & Write trên bucket đó. Xem [API token R2](https://developers.cloudflare.com/r2/api/tokens/).
- Gắn một tên miền HTTPS dành riêng cho media, ví dụ https://media.example.org. Đường dẫn public phải khớp với key object, không có tiền tố bucket hay xác thực bổ sung. r2.dev dành cho phát triển theo [hướng dẫn public bucket](https://developers.cloudflare.com/r2/buckets/public-buckets/). Không dùng domain đăng nhập hoặc chứa cookie phiên làm kho công khai. Không lưu dữ liệu riêng tư vào bucket này.
- Cấu hình [CORS của bucket](https://developers.cloudflare.com/r2/buckets/cors/). Thay origin minh họa bằng địa chỉ FE thực tế, giữ localhost nếu cần phát triển. Không thêm dấu / cuối origin.

```json
[
  {
    "AllowedOrigins": ["https://letshearfe.vercel.app", "http://localhost:5173"],
    "AllowedMethods": ["PUT", "GET", "HEAD"],
    "AllowedHeaders": ["Content-Type", "If-None-Match", "Range"],
    "ExposeHeaders": ["ETag", "Content-Length", "Content-Range", "Accept-Ranges"],
    "MaxAgeSeconds": 3600
  }
]
```

Trình duyệt PUT vào S3 endpoint bằng [URL ký tạm thời](https://developers.cloudflare.com/r2/api/s3/presigned-urls/). Phát audio, seek và phân tích waveform dùng domain public. Kiểm tra domain không chặn GET/HEAD, hỗ trợ Range và không thay đổi nội dung file.

## 2. Cấu hình

Giữ nguyên BLOB_READ_WRITE_TOKEN và SONG_BLOB_ORIGIN. Thêm ở backend local và biến môi trường deployment. Dùng giá trị thật trong secret manager, không commit.

```dotenv
MEDIA_STORAGE=vercel
R2_ACCOUNT_ID=YOUR_ACCOUNT_ID
R2_BUCKET=letshear-media
R2_ACCESS_KEY_ID=YOUR_ACCESS_KEY_ID
R2_SECRET_ACCESS_KEY=YOUR_SECRET_ACCESS_KEY
R2_PUBLIC_ORIGIN=https://media.example.org
VERCEL_BLOB_SWITCH_BYTES=800000000
```

Ở frontend chỉ thêm origin public cho Web Audio, sau đó build lại

```dotenv
VITE_R2_PUBLIC_ORIGIN=https://media.example.org
```

Không dùng khóa bí mật trong VITE_*. Không gửi presigned URL vào log hay lưu MongoDB. Luôn giữ R2_PUBLIC_ORIGIN ngay cả khi chuyển chế độ ghi về vercel để các bài đã lưu trên R2 còn được nhận diện.

## 3. Kiểm tra và bật

1. Deploy backend với MEDIA_STORAGE=vercel, sau đó deploy FE mới. FE cũ thiếu trường size chỉ hoạt động với chế độ vercel.
2. Vào Quản lý bài hát → Dung lượng kho nhạc. GET /api/admin/storage yêu cầu admin. configured phản ánh cấu hình, readable phản ánh quyền liệt kê. Số liệu là số object và byte hiện có, không phải chi phí, quota hay lưu lượng tải xuống. audioBytes tính prefix songs/. Các lệnh liệt kê có thể tính phí.
3. Trên môi trường thử, đặt MEDIA_STORAGE=r2 và khởi động lại. Upload một bài ngắn có ảnh bìa. Kiểm tra phát, tua, waveform, nghe chung và phát lại một bài Vercel cũ. Kiểm tra cả ảnh album và playlist. Nếu nhận 403 khi PUT, kiểm tra endpoint, giờ máy chủ, quyền token, CORS và các header đã ký.
4. Chọn r2 hoặc auto trên production rồi redeploy khi đã kiểm tra. Để dừng ghi R2, đặt lại vercel và giữ origin cả hai kho. Nếu kho cũ bị xóa, URL cũ không tự phục hồi.

## API upload

POST /api/songs/upload-token cho admin

```json
{"kind":"audio","extension":"mp3","size":4567890}
```

Dùng kind cover cho ảnh bài hát hoặc album. POST /api/playlists/cover-upload-token cần đăng nhập, body gồm extension và size. size là số byte nguyên dương, tối đa 100 MiB với audio và 5 MiB với ảnh. Định dạng audio MP3, AAC, M4A, MP4. Ảnh JPG, JPEG, PNG, GIF, WebP.

Vercel trả data gồm provider, pathname, token, contentType. Với R2, ví dụ rút gọn

```json
{"data":{"provider":"r2","pathname":"songs/USER/UUID.mp3","contentType":"audio/mpeg","uploadUrl":"https://ACCOUNT.r2.cloudflarestorage.com/BUCKET/songs/USER/UUID.mp3?SIGNATURE","url":"https://media.example.org/songs/USER/UUID.mp3","headers":{"Content-Type":"audio/mpeg","If-None-Match":"*"}}}
```

Gửi nguyên File qua PUT trong 15 phút, trình duyệt tự thiết lập Content-Length. Không dùng FormData hoặc chuyển cookie backend. Sau khi thành công chỉ gửi url trong blobAudioUrl hoặc blobCoverUrl như API hiện tại. Backend kiểm tra nguồn, chủ sở hữu theo đường dẫn, MIME và dung lượng, đồng thời giải mã audio. Nếu lưu metadata thất bại sau khi PUT thành công có thể còn object chưa được tham chiếu. Không tự động xóa file dựa trên chênh lệch số lượng.
