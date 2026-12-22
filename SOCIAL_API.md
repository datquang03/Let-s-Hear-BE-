# Let's Hear · Hướng dẫn tích hợp frontend

## Mở tính năng trên website

| Đường dẫn FE | Thao tác |
|---|---|
| `/library` | Chọn kỳ xếp hạng, lọc theo thể loại và bấm Play để phát theo thứ tự bảng |
| `/library?tab=explore` | Kết hợp bộ lọc tâm trạng và thẻ |
| `/library?tab=picks` | Xem đề xuất riêng khi đã đăng nhập |
| `/library?tab=mine` | Tạo playlist, mở playlist, tìm bài để thêm |
| `/playlists/:pid` | Phát, kéo thả hoặc dùng mũi tên để đổi thứ tự, gỡ bài, sửa tên, chia sẻ |
| `/library?tab=saved` | Xem playlist công khai đã lưu từ người khác |
| `/library?member=:userId` | Xem playlist công khai từ hồ sơ thành viên |
| `/library?tab=inbox` | Đọc và xóa thông báo |
| `/library?tab=reports` | Admin xem và xử lý báo cáo |
| `/songs/:songId` | Quản lý bình luận, xem người đang nghe, thêm bài vào playlist |
| `/profile` | Bật hoặc tắt công khai bài đang nghe |
| `/dashboard/songs` | Admin nhập mood và tag khi thêm hoặc sửa bài |

## Quy ước gọi API

FE dùng Axios trong `src/services/api.js`. URL gốc đã bao gồm `/api`.
Các bảng phía dưới dùng đường dẫn tương đối với URL gốc trừ khi ghi rõ `/api`.
Ví dụ dưới đây dùng đường dẫn import từ `src/pages/songs/`.

```js
import songApi, {
  playlistApi, notificationApi, commentApi, nowPlaying
} from "../../services/songApi";
```

Các hàm mới trả về body đã bóc lớp Axios. Đọc `result.data` và
`result.pagination`, không đọc `result.data.data`. Riêng request gọi trực tiếp
bằng Axios cần lấy `response.data.data`. HTTP 204 trả về null qua hàm `send`.
Các hàm GET nhận AbortSignal, nên hủy request khi chuyển trang hoặc đổi người dùng.
Danh sách playlist, người nghe, báo cáo và thông báo dùng `page=1&limit=20`,
tối đa 50 mục mỗi trang, trả `pagination: {page, limit, total, pages}`.
Trending và đề xuất chỉ giới hạn số lượng bằng `limit`.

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

## Chia sẻ danh sách yêu thích

Trong **Cài đặt → Quyền riêng tư** hoặc **Hồ sơ cá nhân**, bật **Chia sẻ danh sách
yêu thích** rồi chọn **Sao chép liên kết danh sách**. Liên kết có dạng
`/profile/:userId?tab=favorites`. Chủ tài khoản mở liên kết sẽ đến `/favorites`.
Khi bật, mọi thành viên đã đăng nhập đều có thể xem, kể cả khi không có link.
Danh sách mặc định riêng tư, độc lập với tùy chọn chia sẻ bài đang nghe.

| API | Cách dùng |
|---|---|
| `GET /api/auth/me` | Đọc `data.shareFavorites`. Xem giá trị thiếu là false |
| `PATCH /api/me/favorites-privacy` | Gửi `{"shareFavorites":true}` hoặc false. Chỉ thay đổi tài khoản đang đăng nhập |
| `GET /api/users/:userId/favorites?page=1&limit=12` | Trả `data` là các bài còn hoạt động và `pagination` gồm page, limit, total, pages. Tối đa 100 bài mỗi trang |
| `GET /api/songs/me/favorites` | Danh sách cá nhân, vẫn dùng được khi không chia sẻ |

```js
import userApi from "../../services/userApi";

// Trong sự kiện đổi quyền của chủ tài khoản
const { data } = await userApi.setFavoritesPrivacy(enabled);
updateCurrentUser(data);

// Trên hồ sơ thành viên
const result = await userApi.favorites(userId, { page: 1, limit: 12 }, signal);
const tracks = result.data;
if (tracks.length) player.playCollection(tracks, tracks[0]._id);
```

Yêu cầu đăng nhập (401). Khi xem tài khoản khác, hiển thị trạng thái riêng tư
với 404 nếu họ chưa chia sẻ, đã khóa hoặc không tồn tại. HTTP 200 kèm mảng
rỗng nghĩa là đã cho xem nhưng chưa có bài. Tab tổng quan hiển thị 4 bài,
tab nhạc yêu thích hiển thị 12 bài mỗi trang. Tắt chia sẻ chặn lần đọc tiếp
theo mà không xóa lượt thích. Trang đang mở kiểm tra lại sau 30 giây và khi
quay lại tab. Các bài đã đưa vào hàng đợi của người xem vẫn có thể phát.

## Bình luận

`GET /api/songs/:id` trả thêm `data.commentCount` gồm cả phản hồi.
Các đường dẫn dưới đây nối sau `/api/songs/:id/comments`. Khách đọc được bình luận và phản hồi.
Các thao tác khác yêu cầu đăng nhập và sử dụng JSON.

| Method | Đường dẫn nối thêm | Nội dung |
| --- | --- | --- |
| GET | `?page=1&limit=20` | Bình luận gốc, mới nhất trước |
| POST | Để trống | `{"content":"Đoạn điệp khúc hay quá!"}` |
| GET | `/:commentId/replies?page=1&limit=20` | Phản hồi, cũ nhất trước |
| POST | `/:commentId/replies` | `{"content":"Mình cũng thích đoạn đó."}` |
| PUT | `/:commentId/reaction` | `{"icon":"❤️"}` để đặt hoặc đổi cảm xúc |
| DELETE | `/:commentId/reaction` | Gỡ cảm xúc của mình |
| GET | `/mentions?q=an` | Cần đăng nhập. Tìm theo đầu username, 1–30 ký tự, trả tối đa 6 tài khoản đang hoạt động ngoài bản thân, gồm _id, username, avatar. |

Trong bình luận, phản hồi và chỉnh sửa, nhập `@username` hoặc `@{Tên có khoảng trắng}`.
Chọn từ gợi ý để khớp chính xác chữ hoa thường. Tối đa 5 tên khác nhau mỗi bình luận.
Server tự phân tích content và trả `mentions` chứa các mục `{user, username, start, end}`.
Vị trí theo chuỗi JavaScript đã trim, dùng content.slice(start, end). Một người được
nhắc nhiều lần chỉ nhận một thông báo. Tác giả bình luận gốc đã nhận reply sẽ không
nhận thêm mention cho cùng phản hồi. Gỡ tag khi sửa sẽ xóa thông báo mention tương ứng.

Nội dung từ 1 đến 2000 ký tự sau khi bỏ khoảng trắng hai đầu. Hiển thị dưới
dạng văn bản thuần. Chỉ trả lời bình luận gốc. Có thể thả cảm xúc cho cả
phản hồi bằng ID của phản hồi. Mỗi người có một cảm xúc trên mỗi mục.

GET trả `data` là mảng, `pagination` gồm `page, limit, total` cho cấp hiện tại
(tối đa 50 mục mỗi trang) và `icons` gồm 👍 ❤️ 😂 😮 😢 😡.
Mỗi mục gồm `_id, song, parent, author, content, createdAt, updatedAt, replyCount,
reactions, myReaction`. Ví dụ `reactions` là `{"❤️":3,"👍":1}` và `myReaction`
là emoji hoặc null. POST trả mục mới trong `data` với HTTP 201. PUT và DELETE trả
`data` gồm `_id, reactions, myReaction` để cập nhật đúng mục trên giao diện.

### Sửa, xóa, ghim và kiểm duyệt

Trong bảng này, `C` là `/songs/:songId/comments/:commentId`.

| API | Hàm FE và quyền |
|---|---|
| `PATCH C` | `commentApi.edit(songId, commentId, content)` chỉ dành cho tác giả. Trả nội dung mới và `editedAt` |
| `DELETE C` | `commentApi.remove(songId, commentId)` cho tác giả hoặc admin. Xóa cả phản hồi nếu đây là bình luận gốc |
| `PUT C/pin` | `commentApi.pin(songId, commentId, true)` dành cho admin. Truyền false để bỏ ghim, chỉ áp dụng cho bình luận gốc |
| `POST C/report` | `commentApi.report(songId, commentId, reason)` cho nội dung của người khác. Lý do 1–500 ký tự. Thành công trả 201, báo trùng trả 409 |
| `GET /admin/comment-reports` | `commentApi.reports({resolved:false, page:1}, signal)` dành cho admin |
| `PATCH /admin/comment-reports/:rid` | `commentApi.resolve(rid, true)` đánh dấu đã xử lý. Truyền false để mở lại |

```js
const result = await songApi.getComments(songId, undefined, 1, 20, signal, "popular");
const reply = await songApi.postComment(songId, result.data[0]._id, "Mình cũng thích!");
await songApi.reactToComment(songId, reply._id, "❤️");
```

Chỉ gửi phản hồi khi đã có bình luận gốc. Hai hàm `postComment` và
`reactToComment` trả trực tiếp đối tượng. Truyền null thay icon để gỡ.
Mặc định sắp xếp mới nhất, `popular` ưu tiên số cảm xúc. Mục ghim luôn ở đầu.
Giới hạn 10 bình luận và phản hồi còn tồn tại trong 60 giây trên mỗi tài khoản.
Khi gặp 429, giữ nội dung người dùng đã soạn và cho thử lại sau.

## Playlist

| API | Hàm FE |
|---|---|
| `GET /playlists` | `playlistApi.mine({page:1}, signal)` |
| `GET /playlists/saved` | `playlistApi.saved({page:1}, signal)` |
| `GET /playlists/user/:uid` | `playlistApi.byUser(uid, {page:1}, signal)` |
| `GET /playlists/:pid` | `playlistApi.detail(pid, signal)` |
| `POST /playlists` | `playlistApi.create({name, description, isPublic})` |
| `PATCH /playlists/:pid` | `playlistApi.update(pid, {isPublic:true})` |
| `DELETE /playlists/:pid` | `playlistApi.remove(pid)` |
| `PUT /playlists/:pid/songs/:sid` | `playlistApi.toggleSong(pid, sid, true)` thêm bài, không nhân đôi |
| `DELETE /playlists/:pid/songs/:sid` | `playlistApi.toggleSong(pid, sid, false)` gỡ bài |
| `PUT /playlists/:pid/order` | `playlistApi.reorder(pid, songIds)` |
| `PUT /playlists/:pid/save` | `playlistApi.save(pid, true)` lưu playlist người khác. Truyền false sẽ gọi DELETE để bỏ lưu |
| `POST /playlists/:pid/share` | `playlistApi.share(pid, userId)` gửi thông báo tới một thành viên |

Tên dài 3–100 ký tự, mô tả tối đa 500. Playlist mới mặc định riêng tư. Chỉ chủ sở hữu sửa được và mỗi
playlist chứa tối đa 500 bài. Đổi từ công khai về riêng tư sẽ gỡ các lượt lưu
và thông báo liên quan. Khách có thể xem playlist công khai bằng link.

```js
const { data: created } = await playlistApi.create({ name: "Nhạc tối" });
await playlistApi.toggleSong(created._id, songId, true);
const { data: playlist } = await playlistApi.detail(created._id);
const tracks = playlist.songs.map(entry => entry.song);
if (tracks.length) player.playCollection(tracks, tracks[0]._id);
// Sau khi sắp xếp lại tracks trên giao diện
await playlistApi.reorder(playlist._id, tracks.map(track => track._id));
```

Danh sách tóm tắt không có mảng bài. Sau khi sửa hãy tải lại chi tiết để lấy
`songs[].song` đầy đủ và `isSaved`. Dùng ID bài hát, không dùng ID phần tử
playlist. Gửi đủ các ID còn phát được, mỗi ID một lần. Nếu gặp 409, tải lại
trước khi sắp xếp tiếp. Sao chép liên kết chỉ chia sẻ URL, hàm `share` mới
tạo thông báo trong ứng dụng.

### Ảnh bìa playlist trên Vercel Blob

Trong **Thư viện → Playlist cá nhân**, chọn ảnh khi tạo playlist, hoặc mở
playlist của mình → **Chỉnh sửa** để thay hoặc gỡ ảnh. Hỗ trợ JPG, PNG, WEBP
và GIF tối đa 5 MiB. Bấm **Bỏ chọn** để hủy chọn tệp mới. Bấm **Gỡ ảnh bìa**
rồi lưu để quay về ảnh ghép từ các bài hát.

1. Dùng `PlaylistCoverInput` với trường file `playlistCover`. Tạo FormData
   trước khi chuyển trạng thái busy để tránh bỏ qua input bị disabled.
2. `playlistApi.coverFields(form, setProgress)` gọi
   `POST /api/playlists/cover-upload-token` với `{"extension":"png"}`.
   API cần cookie đăng nhập, trả `data: {pathname, token, contentType}`.
   Token có hiệu lực 15 phút cho một đường dẫn `playlist-covers/{userId}/{uuid}.png`.
3. Hàm dùng `put` của `@vercel/blob/client` tải tệp trực tiếp lên kho Public.
   Backend dùng `BLOB_READ_WRITE_TOKEN` và `SONG_BLOB_ORIGIN` hiện có.
   Không đưa khóa đọc ghi vào FE. Ảnh có thể truy cập qua URL kể cả với
   playlist riêng tư. Chỉ tải ảnh bạn muốn chia sẻ.
4. Khi tạo hoặc sửa, gửi `blobCoverUrl` trong JSON. Backend đối chiếu kho,
   thư mục chủ sở hữu, loại tệp và dung lượng qua HEAD rồi lưu URL vào
   `coverImage`. Nếu không thay đổi ảnh, bỏ qua cả hai trường. Gửi
   `coverImage: null` để gỡ. Không gửi đồng thời hai trường.

```js
const form = new FormData(event.currentTarget);
const cover = await playlistApi.coverFields(form, setProgress);
const fields = { name: form.get("name").trim(), ...cover };
if (pid) await playlistApi.update(pid, fields);
else await playlistApi.create(fields);
```

Thay hoặc gỡ ảnh chỉ cập nhật liên kết trong MongoDB. Tệp cũ vẫn ở Blob.
Nếu upload thành công nhưng lưu playlist thất bại, tệp đã tải có thể chưa
được liên kết. Ảnh cũ lưu bằng URL vẫn được hiển thị.

## Đang nghe nhạc

Độc lập với `isOnline`. Mặc định `shareListening=false`. Người xem phải đăng nhập.
Trang hồ sơ và `MusicPlayerProvider.jsx` đã xử lý việc cập nhật, tránh tạo thêm
timer trong từng thẻ bài hát.

| API | Body hoặc kết quả |
|---|---|
| `PATCH /me/listening-privacy` | `{"shareListening":true}`. Cập nhật Redux bằng `updateCurrentUser` sau khi lưu |
| `PUT /me/now-playing` | `{songId, position}`, vị trí tính bằng giây. Gửi lúc phát và mỗi 30 giây |
| `DELETE /me/now-playing` | Dừng chia sẻ phiên đang phát khi pause, đóng hoặc đổi bài |
| `GET /users/:uid/now-playing` | `nowPlaying(uid, signal)` trả `data: {song, position, updatedAt}` hoặc null |
| `GET /songs/:sid/listeners` | `songApi.listeners(sid, {limit:5}, signal)`. Hiển thị `pagination.total` |

Chỉ hiển thị người chủ động chia sẻ. Mỗi tài khoản có một trạng thái nghe,
phiên cập nhật cuối cùng được ưu tiên. Sau 75 giây mất kết nối, trạng thái hết
hạn. Khi tắt chia sẻ, backend xóa trạng thái. FE khác có thể cần đến lần tải
lại kế tiếp để thấy thay đổi. Vị trí là ảnh chụp lúc gửi, không đồng bộ phát
nhạc theo thời gian thực.

## Thông báo

| API | Hàm FE |
|---|---|
| `GET /notifications` | `notificationApi.list({page:1, unread:true}, signal)`. Bỏ unread để lấy tất cả |
| `GET /notifications/unread-count` | `notificationApi.count(signal)` trả `data.count` |
| `PATCH /notifications/:nid/read` | `notificationApi.read(nid)` |
| `PATCH /notifications/read-all` | `notificationApi.readAll()` |
| `DELETE /notifications/:nid` | `notificationApi.remove(nid)` |

Thông báo có `_id, type, actor, createdAt, readAt` và các ID liên quan.
`readAt === null` nghĩa là chưa đọc. `reply, reaction, pinned, mention` mở
`/songs/{song}#song-comments`. `playlist_shared, playlist_saved` mở
`/playlists/{playlist}`. Kiểm tra `actor?.username` nếu tài khoản đã bị xóa.
Không tự thông báo cho chính mình. Sự kiện cùng loại, cùng người gửi, người
nhận và đối tượng được gộp.

### Socket.IO và chuông thông báo

Local dùng `CLIENT_URL=http://localhost:5173` và backend ở cổng 5000.
Trên Vercel, đặt `CLIENT_URL=https://letshearfe.vercel.app` trong project BE.
FE production mặc định kết nối tới `https://letshearbe.vercel.app`, có thể
ghi đè bằng `VITE_SOCKET_URL` trong project FE. Không đặt localhost trên production.

Mỗi lần kết nối, FE gọi `POST /api/notifications/socket-ticket` qua proxy
hiện có với cookie đăng nhập. FE gửi `auth: { ticket }` qua Socket.IO
(path `/socket.io/`, transport `websocket`). Vé có hạn 30 giây để bắt đầu
kết nối. Không lưu vé vào localStorage. Kết nối hết hạn theo phiên đăng nhập.

Khi thêm, cập nhật, đọc hoặc xóa thông báo, server gửi `notifications:changed`
không kèm dữ liệu tới các tab của người nhận. Chuông tải lại số chưa đọc và
danh sách đang mở khi nhận sự kiện hoặc kết nối lại. Khi tab hiển thị, chuông
kiểm tra qua REST mỗi 30 giây ở production hoặc khi mất kết nối ở local.
Đăng xuất ngắt socket của phiên đó.

Chỉ khi tạo bản ghi thông báo mới, server gửi thêm `notifications:new` với `{id}`.
FE phát chuông ngắn sau khi trình duyệt cho phép âm thanh qua tương tác của người dùng.
Nút Âm báo trong hộp thông báo lưu lựa chọn riêng cho từng tài khoản trên trình duyệt.
Các thông báo đến trong vòng 1,2 giây dùng chung một tiếng chuông.

Khi `VERCEL=1`, các instance dùng chung MongoDB Change Streams trên collection
`notificationsignals` với chỉ mục TTL 5 phút. Cần MongoDB replica set hoặc
sharded cluster hỗ trợ Change Streams và quyền tạo chỉ mục, đọc, ghi, watch.
Local dùng phòng trong bộ nhớ. Triển khai BE trước rồi FE. Trong DevTools,
kiểm tra POST lấy vé trả 200, WebSocket trả 101 và có sự kiện
`notifications:changed` khi tài khoản khác trả lời bình luận.

## Trending, tâm trạng và đề xuất

```js
const { data: rows } = await songApi.trending({ period: "7d", genre: "Pop", limit: 20 }, signal);
const { data: labels } = await songApi.labels(signal);
const page = await songApi.getAllSongs({ mood: "chill", tag: "lofi", page: 1 }, { signal });
const { data: picks } = await songApi.recommendations(20, signal);
```

- `GET /songs/trending` nhận `24h`, `7d` (mặc định), `30d` và thể loại tùy chọn.
  Mỗi dòng có `song, rank, previousRank, change, plays, listeners, score`.
  So sánh với khoảng thời gian liền trước cùng độ dài. `change > 0` là tăng
  hạng, số âm là giảm, 0 là giữ nguyên, null là mới xuất hiện.
  Điểm bằng 3 lần số người nghe khác nhau cộng số lượt nghe tính tối đa 5
  lượt mỗi người mỗi bài trong kỳ. `plays` vẫn hiển thị tổng lượt thực ghi.
  API ghi nhận lượt nghe từ 30 giây. Không phát sinh lượt nghe khi chỉ xem trang.
- `GET /songs/labels` trả `{moods, tags}`. Bộ mood gồm chill, sad, happy,
  romantic, energetic, relaxing, nostalgic và focus. Admin dùng `POST /songs`
  hoặc `PUT /songs/:id` với `moods: ["chill","focus"], tags: ["lofi","cà phê"]`.
  Tối đa 8 mood và 15 tag, mỗi tag tối đa 40 ký tự. Với FormData, dùng
  `form.set("tags", JSON.stringify(tags))`. Gửi mảng rỗng để xóa, bỏ trường
  để giữ nguyên. Dữ liệu cũ có thể thiếu trường nên đọc `song.tags ?? []`.
- `GET /songs?mood=chill,focus&tag=lofi` lọc các bài có ít nhất một mood đã
  chọn và có tag lofi. Áp dụng tương tự với `/songs/search`. Bộ lọc dùng
  `mood, tag` số ít, còn dữ liệu lưu dùng `moods, tags` số nhiều.
- `GET /songs/me/recommendations` yêu cầu đăng nhập. Thuật toán lấy tối đa
  200 lượt nghe gần nhất và 100 bài yêu thích gần nhất, ưu tiên nghệ sĩ,
  thể loại, tâm trạng và tag phù hợp. Lượt nghe mới có trọng số cao hơn.
  Bài thuộc mẫu lịch sử và yêu thích này được loại khỏi gợi ý. Có ưu tiên
  nhạc thịnh hành 7 ngày và đa dạng nghệ sĩ. Khi hết bài ngoài mẫu này,
  hệ thống xếp hạng lại các bài quen thuộc theo gu nghe.
  Nếu chưa có lịch sử hoặc lượt thích nào gắn với bài còn trong kho, hệ thống
  chọn ngẫu nhiên một thể loại hoặc album có bài, đưa các bài cùng nhóm lên
  đầu rồi bổ sung bài ngẫu nhiên không trùng. Nếu kho chưa phân loại, chọn
  trực tiếp từ các bài đang có. Mỗi lần gọi có thể nhận danh sách khác nhau.
  `GET /songs/me/listening-insights` trả `data.topGenres` gồm `genre` và
  `userListens` theo số lượt nghe, cùng `data.recommendedSongs` dùng chung
  thuật toán. Không dùng thể loại ngẫu nhiên để ghi vào lịch sử của người mới.

## Chuyển bài

Dùng `useMusicPlayer()` trong component React và gọi `player.playSong(song)`,
`player.playCollection(tracks, songId)` hoặc `player.skip(1)`. Khi phát riêng
một bài, hàng đợi dùng gợi ý cá nhân rồi dự phòng bằng bài cùng thể loại và
danh mục. Khi phát playlist, thứ tự lấy từ danh sách đã truyền.

`MusicPlayerProvider.jsx` giảm âm trong khoảng 220 ms khi chuyển thủ công,
giảm âm ở cuối bài khi tự chuyển và tăng âm trong 420 ms khi bài mới bắt đầu.
Đây là chuyển tuần tự trên một thẻ audio. Có thể có khoảng chờ tải giữa hai
bài. Khi tab ẩn, tắt tiếng hoặc trình duyệt hạn chế điều chỉnh âm lượng,
hiệu ứng có thể không nghe rõ. Không cần API chuyển bài hay thẻ audio thứ hai.

## Kiểm tra trước khi phát hành

1. Chạy `npm test` tại BE. Kiểm thử sử dụng MongoDB tạm. Lần đầu thư viện có thể tải MongoDB.
2. Tại FE chạy `npm run build`. Test hai tài khoản, trong đó một tài khoản admin.
3. Tạo playlist riêng tư và mở bằng tài khoản thứ hai, mong đợi 404. Bật công khai,
   thử lưu, phát, đảo thứ tự bằng chủ sở hữu, sau đó tắt công khai.
4. Bật chia sẻ trong hồ sơ, phát bài và kiểm tra từ tài khoản thứ hai. Thử pause,
   chuyển bài, tua, đổi âm lượng và tắt chia sẻ.
5. Thử trả lời, thả cảm xúc, ghim, báo cáo và đánh dấu thông báo đã đọc. Kiểm tra
   bộ lọc và các kỳ xếp hạng khi có dữ liệu lẫn khi danh sách trống.

Với lỗi Axios, đọc `error.response?.data?.message` và `errors` nếu có.
400 là dữ liệu sai, 401 cần đăng nhập, 403 thiếu quyền, 404 không tìm thấy
hoặc tài nguyên riêng tư, 409 trùng hoặc xung đột, 429 cần chờ. Triển khai
BE trước FE để tránh giao diện mới gọi API chưa có trên production.
