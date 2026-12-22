# Let's Hear • Playback API V2

## Nâng cấp từ phiên bản trước

Các endpoint cũ vẫn hoạt động. Trang chủ, listening insights, AutoPlay, Radio và các mix dùng chung dữ liệu hành vi và bộ chấm điểm. Trang chủ có chiến lược riêng cho tài khoản chưa có dữ liệu. Backend không tự phát nhạc, chèn bài vào playlist hay điều khiển shuffle.

| Thành phần frontend | Thay đổi tích hợp |
|---|---|
|playbackContract.js|Thêm requestId cho từng batch và playbackSessionId của player vào requestFor. Gửi lane rõ ràng, historyIds và originalOrderIds khi lưu.|
|useAutoplay.js|Tạo payload một lần cho mỗi batch. Giữ payload khi retry. Khi hết nguồn, dừng nếu hasMore=false. Bỏ response đến trễ sau khi đổi nguồn.|
|playbackApi.js|Thêm các hàm POST cho radio, smart-shuffle và mixes. Hàm retry phải tái sử dụng body ban đầu.|
|MusicPlayerProvider.jsx|Dùng cùng playbackSessionId trong sessionId của event. Gửi PLAY_NEXT hoặc ADD_TO_PLAYLIST sau thao tác chủ động thành công. Giữ quy tắc listens 30 giây.|
|sessionSync.js|Gửi version gần nhất, lưu tùy chọn cặp recommendationSessionId và nextCursor. Khi restore chỉ sử dụng cặp còn được server trả lại.|
|Playlist, Song Detail, Library|Hiển thị lý do đề xuất, nút Radio, Smart Shuffle và mix theo nhu cầu. Không tự bật các chế độ mới.|

Những thay đổi frontend trong bảng là hướng dẫn cho client. Backend đã chấp nhận payload cũ lẫn mới. Các ví dụ dùng ID minh họa.

## Quy ước tích hợp

Mọi đường dẫn API dưới đây đã gồm /api. Dùng origin backend. Tất cả endpoint mới yêu cầu cookie token từ đăng nhập, fetch với credentials: "include". Gửi Accept: application/json và Content-Type: application/json khi có body. GET không có body. Không có query nếu không ghi rõ. Dữ liệu cá nhân mới dùng Cache-Control: private, no-store. Tài khoản lấy từ cookie. Đổi tài khoản phải hủy request đang chạy và xóa queue, cursor, snapshot trong bộ nhớ.

ID tài nguyên là chuỗi 24 ký tự hex. Các mã requestId, playbackSessionId, eventId, playbackId, sessionId, deviceId, queueItemId và version là chuỗi 1–128 ký tự chữ ASCII, số, gạch dưới hoặc gạch ngang. Dùng UUID mới cho mỗi lần phát, kể cả phát lại. Riêng listens yêu cầu tối thiểu 8 ký tự. Body JSON tối đa 100 KiB theo Express. Hạn mức chung API mới 120 request/tài khoản/phút theo phút UTC.

Thành công 200 JSON hoặc 204 không body (đừng gọi response.json()). Lỗi JSON ví dụ

```json
{"message":"Cursor không hợp lệ hoặc đã hết hạn"}
```

| HTTP | Xử lý chung |
|---|---|
|400, 413|Sửa dữ liệu hoặc giảm kích thước. Không tự retry.|
|401, 403|Đăng nhập lại hoặc kiểm tra tài khoản, quyền admin và cài đặt chia sẻ.|
|404|Nguồn đã mất hoặc không có quyền. Dừng phiên nguồn đó.|
|409|Cursor, phiên hoặc dữ liệu đã thay đổi. Đọc lại trước khi ghi.|
|429|Đợi sang phút tiếp theo.|
|500, 503, mất kết nối|Retry có backoff giới hạn cho GET và thao tác idempotent. Giữ queue local. Không tự đánh dấu skip.|

## Bản đồ service frontend

| Service | API đang dùng | Tích hợp |
|---|---|---|
|Catalog|GET /api/songs/:id, /api/songs/genre/:genre, /api/songs/artist/:artistId, /api/songs/album/:albumId|Giữ nguyên. Album đọc đủ trang theo thứ tự server.|
|Library|GET /api/songs/me/favorites, /api/songs/me/listening-history, /api/songs/me/listening-insights|Giữ nguyên, yêu cầu đăng nhập.|
|Discovery|GET /api/songs/me/recommendations|Giữ cho trang chủ. AutoPlay gọi POST context riêng.|
|Playlist|GET /api/playlists/:pid, GET /api/playlists/saved, PUT /api/playlists/:pid/order|Đọc songs[].song theo thứ tự gốc. Chỉ chủ playlist gửi {"songIds":[...]} khi sửa playlist. Không lưu queue tạm ở đây.|
|Player|POST /api/songs/:id/listens|Giữ ngưỡng 30 giây thực nghe. Thêm playback-events riêng.|
|Social|PUT và DELETE /api/me/now-playing, GET /api/users/:uid/now-playing|Giữ API và quyền riêng tư, xem SOCIAL_API.md.|
|Preferences và session|localStorage theo tài khoản|Thêm not-interested và playback-session. LocalStorage vẫn dùng khi offline.|

## POST /api/songs/me/recommendations/context

Gọi khi sắp hết nguồn hoặc khi còn khoảng 3 bài. Chỉ để một request đang chạy trong mỗi phiên. Backend trả đề xuất, frontend quyết định nối queue, repeat, shuffle, Next và Previous.

Bắt buộc sessionId mới và context.type. ALBUM, ARTIST, PLAYLIST, SAVED_PLAYLIST cần context.id. PLAYLIST yêu cầu công khai hoặc chính chủ. SAVED_PLAYLIST cần playlist công khai và bản ghi đã lưu của chính người gọi. SINGLE cho phép context.id là songId. FAVORITES dùng tài khoản hiện tại. SEARCH, CHART, RECENTLY_PLAYED, RECOMMENDATION, MOOD dùng seedSongIds và currentSongId. Bỏ id nếu không trỏ tới ObjectId. Không gửi keyword trong id.

Tùy chọn currentSongId, seedSongIds tối đa 50, excludeSongIds 500, recentlyPlayedIds 100, limit nguyên 1–30 mặc định 10, cursor mặc định null. Dùng excludeSongIds cho queue chưa phát. Nếu không có metadata, kết quả có thể rộng hơn. Các ví dụ sau là payload minh họa, thay ID bằng giá trị thực.

### Ba loại mã cần phân biệt

- sessionId của API đề xuất gắn với một nguồn và một chế độ. Tạo mã mới khi chuyển nguồn hoặc chế độ.
- playbackSessionId tùy chọn là phiên của player. Gửi cùng giá trị trong sessionId của playback-events để giới hạn tín hiệu ngắn hạn theo phiên. Nếu bỏ qua, dùng event gần nhất trong một giờ của tài khoản.
- requestId tùy chọn đại diện cho một lần lấy batch. Tạo UUID mới cho batch tiếp theo. Dùng lại mã và body khi retry batch cũ. playbackId của listens và event vẫn là mã của từng lần phát.

### Phát đơn

Đọc GET /api/songs/650000000000000000000001 rồi lấy data.audioFile. Khi cần nối tiếp gửi

```json
{"requestId":"batch-1","playbackSessionId":"player-1","sessionId":"single-1","context":{"type":"SINGLE"},"currentSongId":"650000000000000000000001","seedSongIds":[],"excludeSongIds":[],"recentlyPlayedIds":[],"limit":10,"cursor":null}
```

### Hết album

```json
{"sessionId":"album-1","context":{"type":"ALBUM","id":"650000000000000000000010"},"currentSongId":"650000000000000000000003","limit":10}
```

### Hết playlist

```json
{"sessionId":"list-1","context":{"type":"PLAYLIST","id":"650000000000000000000020"},"currentSongId":"650000000000000000000004","excludeSongIds":["650000000000000000000006"]}
```

### Phát từ nghệ sĩ

```json
{"requestId":"artist-batch-1","playbackSessionId":"player-1","sessionId":"artist-1","context":{"type":"ARTIST","id":"650000000000000000000030"},"currentSongId":"650000000000000000000005","limit":1}
```

Ví dụ 200. data là mảng Song rút gọn. Các trường phụ thuộc dữ liệu thật, có thể thiếu hoặc null. Không dùng trường owner, lyrics hoặc peaks từ response này.

```json
{"data":[{"_id":"650000000000000000000007","title":"Rain","artist":"A","artistId":"650000000000000000000031","album":"Sky","albumId":"650000000000000000000011","genre":"Jazz","moods":["chill"],"tags":["piano"],"audioFile":"/uploads/songs/rain.mp3","coverImage":null,"duration":"4:00","durationSeconds":240,"discNumber":1,"trackNumber":2,"artistDetails":{"_id":"650000000000000000000031","name":"A","avatar":null},"albumDetails":{"_id":"650000000000000000000011","name":"Sky","coverImage":null},"recommendation":{"reason":"SAME_MOOD"}}],"pagination":{"nextCursor":"da7073a0-50e2-4585-b402-240571c93a22","hasMore":true},"meta":{"contextType":"ARTIST","strategy":"context-aware","algorithmVersion":"v2","mode":"AUTOPLAY"}}
```

### Batch tiếp theo

```json
{"requestId":"artist-batch-2","playbackSessionId":"player-1","sessionId":"artist-1","context":{"type":"ARTIST","id":"650000000000000000000030"},"currentSongId":"650000000000000000000007","cursor":"da7073a0-50e2-4585-b402-240571c93a22","limit":10}
```

Cursor gắn với tài khoản, sessionId, mode và context.type/id. Hết hạn sau 30 phút không cấp batch mới. MongoDB lưu thứ tự ID, seed ban đầu, các ID đã cấp và batch gần nhất. Mỗi lần gọi chỉ có một thao tác được tiến cursor. Hai request cùng requestId và payload có thể cùng nhận 200 với cùng batch. Không nối hai lần vào queue. Server kiểm tra quyền nguồn và đọc lại metadata khi retry. Kết quả có thể ngắn hơn nếu có bài vừa bị ẩn, mất file hoặc bị xóa.

Nếu mất response, retry nguyên payload kể cả cursor và requestId. Chỉ batch mới nhất có thể được phục hồi, retry không gia hạn TTL. Đổi nội dung với requestId vừa dùng, gửi cursor đã tiêu thụ cho batch khác hoặc dùng cursor hết hạn đều trả 409. Khi bỏ requestId, hành vi cũ vẫn áp dụng và retry sau khi server đã cấp batch có thể nhận 409. Nếu một request khác đã thắng, bỏ phản hồi cũ. Nếu không thể phục hồi, tạo sessionId mới, gửi lại queue và lịch sử gần nhất làm loại trừ. Không dùng cursor của nguồn khác.

Mỗi bài có thể có recommendation.reason. SAME_MOOD, SAME_GENRE, SAME_TAG và SAME_ARTIST báo hiệu metadata trùng nguồn. BASED_ON_TASTE dựa trên hồ sơ hoặc hành vi. TRENDING_MATCH có lượt nghe trong mẫu 7 ngày. DISCOVERY là lựa chọn còn lại. Không suy ra mức độ yêu thích hay tên người nghe từ các mã này.

```json
{"data":[],"pagination":{"nextCursor":null,"hasMore":false},"meta":{"contextType":"ARTIST","strategy":"context-aware","algorithmVersion":"v2","mode":"AUTOPLAY"}}
```

Dừng khi hasMore=false. Không mở phiên mới liên tục để ép đủ bài. Trường hợp ít bài hoặc bị xóa giữa hai lần đọc có thể nhận batch ngắn.

## Song Radio và Smart Shuffle

Hai endpoint dùng chung quy tắc xác thực, giới hạn, requestId, retry, cursor, lỗi và response 200 của context. Không gửi query. Dùng sessionId riêng cho từng chế độ.

### POST /api/songs/:songId/radio

Bắt buộc songId trên URL và sessionId trong body. Backend kiểm tra bài gốc, trả 404 nếu không khả dụng. Server đặt context SINGLE và dùng bài trên URL làm seed cố định. currentSongId chỉ bài đang phát để loại trừ. Khi lấy batch tiếp tục dùng URL ban đầu.

```json
{"sessionId":"radio-1","requestId":"radio-batch-1","playbackSessionId":"player-1","currentSongId":"650000000000000000000001","limit":10,"cursor":null}
```

```json
{"data":[],"pagination":{"nextCursor":null,"hasMore":false},"meta":{"contextType":"SINGLE","strategy":"context-aware","algorithmVersion":"v2","mode":"RADIO"}}
```

### POST /api/songs/me/smart-shuffle

Bắt buộc sessionId và context. Chấp nhận PLAYLIST, SAVED_PLAYLIST hoặc FAVORITES. Hai loại playlist cần context.id và quyền giống API context. FE có thể chèn một ứng viên sau mỗi 3–4 bài gốc. Loại bài đã có trong queue. Khi tắt chế độ chỉ gỡ các bài tự chèn chưa phát. Không gọi API reorder của playlist.

```json
{"sessionId":"shuffle-1","requestId":"shuffle-batch-1","context":{"type":"PLAYLIST","id":"650000000000000000000020"},"limit":3,"excludeSongIds":["650000000000000000000007"]}
```

```json
{"data":[],"pagination":{"nextCursor":null,"hasMore":false},"meta":{"contextType":"PLAYLIST","strategy":"context-aware","algorithmVersion":"v2","mode":"SMART_SHUFFLE"}}
```

## POST /api/songs/me/mixes/:kind

Gọi theo nhu cầu khi mở một khu vực thư viện. Không có query hoặc cursor. Body {} hoặc limit nguyên 1–30 mặc định 20. Sai kind hoặc limit trả 400. Thành công 200 trả data gồm các bài cùng schema rút gọn như AutoPlay, có thể rỗng. Đây là truy vấn chỉ đọc, có thể retry. Danh sách tính tại thời điểm gọi nên có thể thay đổi theo hành vi, chưa có lịch cố định theo ngày hay tuần.

| kind | Điều kiện |
|---|---|
|DAILY|Đề xuất cá nhân theo hồ sơ hiện tại|
|DISCOVER|Loại bài yêu thích và bài thuộc mẫu lịch sử gần nhất|
|ON_REPEAT|Từ hai lượt nghe trong 30 ngày thuộc mẫu|
|REDISCOVER|Đã nghe trong mẫu nhưng không có lượt nào trong 30 ngày qua|
|NEW|releaseDate trong 30 ngày vừa qua|
|CHILL|Có mood chill hoặc relaxing|
|FAVORITE_ARTISTS|artistId xuất hiện trong mẫu bài yêu thích|

Ví dụ POST /api/songs/me/mixes/ON_REPEAT

```json
{"limit":12}
```

```json
{"data":[],"meta":{"kind":"ON_REPEAT","algorithmVersion":"v2"}}
```

## POST /api/songs/me/playback-events

Bắt buộc eventId, playbackId, songId, eventType. playedSeconds từ 0 đến 86400 bắt buộc cho SKIP, mặc định 0 với loại khác. sessionId và context tùy chọn. 204. Lưu SKIP, COMPLETE, REPLAY, PLAY_NEXT và ADD_TO_PLAYLIST trong 90 ngày. Hai event cuối chỉ gửi khi người dùng chủ động thực hiện thành công. Event không tự sửa queue, playlist hoặc lượt nghe. Retry cùng eventId và payload, bản ghi đầu tiên được giữ. Chỉ gửi SKIP khi chủ động bỏ bài, COMPLETE khi ended tự nhiên. START, PAUSE, RESUME, SEEK, ERROR, CONTEXT_CHANGE được chấp nhận và bỏ qua. Không cần gửi chúng định kỳ.

```json
{"eventId":"event-001","playbackId":"playback-001","sessionId":"list-1","songId":"650000000000000000000004","eventType":"SKIP","playedSeconds":8,"context":{"type":"PLAYLIST","id":"650000000000000000000020"}}
```
```json
{"eventId":"event-002","playbackId":"playback-002","sessionId":"list-1","songId":"650000000000000000000007","eventType":"COMPLETE","playedSeconds":240}
```

### Ghi lượt nghe và chia sẻ

POST /api/songs/650000000000000000000007/listens gửi một lần sau 30 giây, listenedDuration 30–86400. Retry giữ playbackId. 200 data gồm totalListens, userListens và hasCounted (true nếu đã ghi trước đó).

```json
{"playbackId":"playback-002","listenedDuration":30}
```

PUT /api/me/now-playing khi audio thực sự playing và shareListening bật, gia hạn khoảng 45–60 giây trong lúc phát, TTL 75 giây. DELETE cùng URL khi pause hoặc stop, không body. Cả hai trả 204. Logout xóa trạng thái theo phiên đăng nhập. GET /api/users/:uid/now-playing yêu cầu đăng nhập, trả 200 với data null khi ẩn hoặc stale. Server phụ thuộc tín hiệu player để biết bài đang phát.

```json
{"songId":"650000000000000000000007","position":12}
```

## Phản hồi riêng tư

PUT /api/songs/650000000000000000000007/not-interested gửi body bên dưới. DELETE cùng URL không cần body để hoàn tác. Cả hai 204, có thể retry. Không sửa favorites hoặc playlist. Bỏ bài khỏi các đề xuất đã prefetch nếu cần.

```json
{}
```

GET /api/songs/me/not-interested?page=1&limit=20 trả 200, page 1–1000000, limit 1–50, mặc định như ví dụ. song là ID. Danh sách theo song giảm dần.

```json
{"data":[{"song":"650000000000000000000007"}],"pagination":{"page":1,"limit":20,"total":1,"pages":1}}
```

## GET, PUT, DELETE /api/me/playback-session

GET lúc login hoặc mở player. 200 {"data":null} khi chưa lưu. PUT khi đổi queue, pause, chuyển bài hoặc checkpoint thưa. Bắt buộc deviceId, context và queue tối đa 500 phần tử theo thứ tự hiện tại. Mỗi phần tử có queueItemId duy nhất và songId. Các trường còn lại tùy chọn, ví dụ dùng mặc định trừ currentQueueItemId và position. currentQueueItemId phải thuộc queue hoặc null. position 0–86400 giây, volume 0–1, repeat OFF, ONE, ALL. shuffle và autoPlay là boolean. version null hoặc bỏ qua khi tạo. Cập nhật phải gửi version mới nhất.

```json
{"version":null,"deviceId":"phone","context":{"type":"SINGLE"},"queue":[{"queueItemId":"q1","songId":"650000000000000000000007"},{"queueItemId":"q2","songId":"650000000000000000000007"}],"currentQueueItemId":"q2","position":42,"shuffle":false,"repeat":"OFF","autoPlay":true,"volume":1}
```

### Snapshot nâng cao tùy chọn

queue[].lane nhận forward, playNextQueue, contextQueue, playLastQueue hoặc autoplayQueue. sourceType là một trong 11 loại context, originalIndex là số nguyên không âm. Client cũ thiếu lane vẫn dùng tiền tố autoplayQueue_ để nhận diện đề xuất. Bài bị ẩn được loại khỏi phần tự động khi lưu và đọc, cùng songId thêm thủ công vẫn giữ. historyIds tối đa 100 ID theo thứ tự cũ đến mới. originalOrderIds tối đa 500 ID trước shuffle. Hai mảng cho phép lặp và lọc bài mất. Giới hạn chung 100 KiB vẫn áp dụng.

Chỉ gửi recommendationSessionId và nextCursor thành cặp khi có batch kế tiếp của AUTOPLAY. Nếu cursor không còn khớp user, context hay phiên, server bỏ cả cặp khi lưu hoặc đọc. Không dùng cặp này cho RADIO và SMART_SHUFFLE. Không lưu URL, lyrics hoặc object bài hát.

```json
{"version":null,"deviceId":"tablet","context":{"type":"ARTIST","id":"650000000000000000000030"},"queue":[{"queueItemId":"q1","songId":"650000000000000000000005","lane":"contextQueue","sourceType":"ARTIST","originalIndex":0},{"queueItemId":"q2","songId":"650000000000000000000007","lane":"autoplayQueue","sourceType":"RECOMMENDATION"}],"currentQueueItemId":"q1","position":28,"historyIds":["650000000000000000000003"],"originalOrderIds":["650000000000000000000005"],"recommendationSessionId":"artist-1","nextCursor":"da7073a0-50e2-4585-b402-240571c93a22"}
```

GET và PUT trả 200 cùng cấu trúc

```json
{"data":{"version":"88f4ad14-2ffd-4b68-ae23-18a1db8d216f","updatedAt":"2026-12-21T06:00:00.000Z","snapshot":{"deviceId":"phone","context":{"type":"SINGLE"},"queue":[{"queueItemId":"q1","songId":"650000000000000000000007"},{"queueItemId":"q2","songId":"650000000000000000000007"}],"currentQueueItemId":"q2","position":42,"shuffle":false,"repeat":"OFF","autoPlay":true,"volume":1}}}
```

Restore ở trạng thái pause. Bài mất sẽ bị lọc, nếu mất bài hiện tại server trả currentQueueItemId null và position 0. Khi quyền nguồn bị thu hồi, snapshot null nhưng vẫn có version. Đọc metadata mới khi cần. Dùng dữ liệu local cho các trường tùy chọn khi client chưa đồng bộ. Khi 409 hoặc mất phản hồi PUT, GET lại, không tự ghi đè thiết bị khác. Chỉ thiết bị đang điều khiển mới nên đồng bộ.

DELETE chỉ khi người dùng chủ động xóa, 204. Nếu retry nhận 409, GET để kiểm tra. Logout vẫn giữ snapshot.

```json
{"version":"88f4ad14-2ffd-4b68-ae23-18a1db8d216f"}
```

## PUT /api/songs/album/:albumId/order

Admin gửi toàn bộ 1–500 bài chưa xóa của album, mỗi ID một lần. trackNumber bắt buộc, discNumber mặc định 1, đều là số nguyên dương an toàn. Trùng cặp đĩa/bài trả 400. 204 thành công. Gửi lại cùng thứ tự khi danh sách không đổi cho cùng kết quả. Replica set và mongos dùng transaction. MongoDB standalone dùng bulkWrite, có thể ghi một phần nếu gặp lỗi. Tránh hai admin cùng sửa và đọc lại nếu lỗi. GET /api/songs/album/:albumId sắp discNumber, trackNumber, _id tăng dần. Bài cũ thiếu số đứng trước, ổn định theo _id. Sau khi thêm bài nên gửi lại toàn bộ thứ tự.

```json
{"tracks":[{"songId":"650000000000000000000001","discNumber":1,"trackNumber":1},{"songId":"650000000000000000000003","discNumber":2,"trackNumber":1}]}
```

## Audio và quyền truy cập

Nguồn vẫn là data.audioFile từ GET /api/songs/:id hoặc data[i].audioFile của đề xuất. Ví dụ phần liên quan

```json
{"data":{"_id":"650000000000000000000007","audioFile":"/uploads/songs/rain.mp3","durationSeconds":240}}
```

Dùng new URL(audioFile, backendOrigin), đặt crossOrigin="anonymous" trước src và preload="metadata". Lỗi tải thì refresh metadata một lần, bỏ qua bài lỗi, không ghi SKIP. Không có API cấp URL mới. Kiểm tra định dạng local /uploads/songs và Blob HTTPS public /songs/owner/file, định dạng mp3, aac, m4a, mp4. File local được stat khi đề xuất, restore, đọc và reorder playlist. Khi chọn ứng viên, mỗi instance có thể dùng lại kết quả stat thành công trong 30 giây cho tối đa 1.024 đường dẫn. Khi trả bài, backend kiểm tra lại file local trực tiếp. Không kiểm tra từ xa từng Blob. URL cũ ngoài hai mẫu này cần rà soát trước phát hành.

Đã thử GET Range bytes=10-29 trên MP3 local qua server, nhận 206, Accept-Ranges bytes, Content-Length 20, Content-Range đúng, audio/mpeg, Cache-Control public, max-age=0 và CORS origin frontend thử nghiệm. Chưa đo Blob, trình duyệt, Web Audio hay gapless.

Đường dẫn local và Blob hiện công khai. Login guard không ngăn truy cập URL trực tiếp. Trước khi bắt buộc xác thực audio, thử trên staging với storage private và CDN có cơ chế cấp quyền ngắn hạn đã xác minh. Chưa xác nhận khả năng ký URL của provider đang dùng. Tách object key khỏi metadata công khai, thêm endpoint xác thực kiểm tra quyền và trả nguồn ngắn hạn, refresh trước hạn hoặc khi 403 và khôi phục position. Kiểm thử seek, 206, CORS, cache key, hết hạn giữa bài. Sao chép theo lô, đối chiếu kích thước và khả năng đọc, chạy song song sau feature flag, theo dõi lỗi rồi mới vô hiệu URL cũ. Rollback bằng đổi flag khi bản cũ còn hoạt động. Dự trù chi phí lưu hai bản, egress, CDN và request cấp quyền. URL cũ vẫn là rủi ro cho tới khi thu hồi. Không thay đổi hạ tầng trong bản này.

## Thuật toán và vận hành

- Tối đa 500 bài nguồn, 300 favorites theo songId giảm dần, 200 lượt nghe và 300 event gần nhất. Bài hiện tại hệ số 1,25 nếu nằm trong nguồn. Tín hiệu sở thích kết hợp phiên 45%, gần đây 35%, dài hạn 20% và chuẩn hóa khi thiếu tầng. Phiên dùng tối đa 15 hành vi tích cực. Mốc gần đây là 30 ngày, bán rã lịch sử 30 ngày. Favorite cộng 3, mỗi tầng tối đa 4 mỗi bài.
- COMPLETE và ADD_TO_PLAYLIST cộng 1, REPLAY cộng 2, PLAY_NEXT cộng 0,5 trước khi áp dụng bán rã. Lượt nghe trong 30 ngày đạt 70% thời lượng đã biết cộng 0,35 vào hành vi. SKIP dưới 15 giây theo playbackId khác nhau, từ lần hai trừ 0,2 mỗi lần thêm tới lần bốn. SKIP dưới 5 giây lặp lại trừ thêm 0,05 mỗi lần từ lần hai tới lần bốn. Nhóm metadata bị bỏ qua nhiều lần có thể bị giảm thêm tới 0,08.
- Pool gộp tối đa 250 bài ưu tiên metadata theo _id giảm dần và 150 bài theo _id tăng dần, truy vấn khớp chính xác tối đa 100 giá trị mỗi trường. Khi có tín hiệu âm nhạc cần khớp genre, mood hoặc tag. Khi thiếu dùng nghệ sĩ, sở thích, rồi độ phổ biến trong pool (tối đa 2.000 lượt nghe 7 ngày). Trọng số genre/mood/artist/tag/taste/behavior/popularity là 25/20/15/10/15/10/5, chia lại theo tín hiệu có dữ liệu. Hòa điểm theo _id. Hạn chế hai bài liên tiếp cùng album và ba bài cùng nghệ sĩ trong pool nếu có lựa chọn. Xét hai bài cuối ở biên batch. Mỗi vị trí thứ năm ưu tiên nghệ sĩ chưa có trong mẫu sở thích và nguồn nếu vẫn liên quan và chênh lệch điểm không quá 0,10. Không suy đoán audio features.
- Loại bài hiện tại, seed, bài nguồn album/playlist, feedback ẩn, lịch sử một giờ gần nhất trong mẫu, ID đã cấp và loại trừ từ client. Playlist đa dạng dùng phân phối chung. Khi mẫu lịch sử, event, favorites, phản hồi ẩn hoặc thành viên playlist đổi, batch kế tiếp chấm lại ứng viên chưa cấp. Trường hợp khác giữ thứ tự và bổ sung pool khi sắp hết. Dừng mở rộng sau khoảng 5.000 ID. Các bài đã cấp cho client do client quản lý. Catalog nhỏ được phép trả rỗng. GET recommendations cũ vẫn có fallback phát lại khi đã nghe hết.
- Không cần backfill bắt buộc. Kiểm tra getIndexes trước rollout, tạo index thiếu theo schema nếu autoIndex bị tắt. Song thêm genre và (albumId,discNumber,trackNumber,_id). Giữ artistId, albumId, moods và tags riêng, tránh ghép hai mảng. History và Favorite tái sử dụng index cũ. HiddenSong unique (user,song), PlaybackEvent unique (user,eventId) và (user,createdAt giảm), RecommendationSession unique (user,sessionId), PlaybackState unique user, PlaybackBudget unique (user,minute). TTL expires cho event, cursor và budget. Đảm bảo unique index sẵn sàng trước khi mở ghi. Rollback bằng quay về ứng dụng cũ, giữ nguyên field tùy chọn và collection mới.
- Khoảng 100 bài dùng truy vấn trực tiếp. 1.000 bài đo tỷ lệ hit và số document đọc. 10.000 bài kiểm tra explain truy vấn đa trường, chuẩn hóa genre và tính sẵn popular score. 100.000 bài cân nhắc inverted index, hàng đợi tổng hợp profile, lưu trạng thái khả dụng từ storage, chuyển quota sang Redis dùng chung và lọc feedback bằng truy vấn theo pool. Lấy mẫu 400 phản hồi ẩn, kiểm tra bổ sung theo tập ID khi tính hồ sơ, chấm điểm và trả bài. Chart cũ vẫn tổng hợp theo cửa sổ thời gian. Không có benchmark tải production.
