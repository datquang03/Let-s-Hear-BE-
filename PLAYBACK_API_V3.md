# Let's Hear • Playback API V3

V3 bổ sung tìm kiếm, nghe chung và dữ liệu xử lý audio. Vẫn dùng [Playback API V2](./PLAYBACK_API.md) cho AutoPlay, Radio, Smart Shuffle, playback-events, listens, session cá nhân và now-playing. V3 là tên phiên bản tài liệu. Đường dẫn vẫn bắt đầu bằng /api, không có /v3.

## 1. Tích hợp nhanh

| Thành phần FE | Việc cần làm |
|---|---|
|services/searchApi.js|GET /search/suggestions khi gõ, GET /search khi submit. Chỉ lưu lịch sử khi có chủ đích.|
|services/roomsApi.js|Tạo, vào, đọc và gửi lệnh phòng. Dùng chung socket đã xác thực của thông báo.|
|contexts/MusicPlayerProvider.jsx|Lấy playback-source khi chọn bài. Đặt gain, nạp bài tiếp theo và lập kế hoạch transition.|
|contexts/playback.js|Chế độ phòng giữ queue riêng. Khi rời phòng khôi phục queue cá nhân ở trạng thái pause.|
|contexts/useAutoplay.js|Tạm dừng AutoPlay cá nhân trong phòng. Không tự gửi NEXT từ mọi máy.|
|sessionSync.js|Không ghi queue của phòng vào phiên cá nhân.|
|Cài đặt audio|Chọn chất lượng, normalization và giới hạn crossfade. Dùng mức thực trả về khi hiển thị.|

Tất cả API mới yêu cầu đăng nhập bằng cookie token. Dùng credentials "include" hoặc Axios withCredentials. Nếu baseURL đã kết thúc bằng /api thì bỏ /api ở đầu ví dụ. GET và DELETE không cần body. POST dùng Content-Type application/json. Header Accept application/json. Không truyền userId của người gọi. Các ID tài nguyên là chuỗi ObjectId 24 ký tự hex. Không thêm query ngoài các trường được mô tả.

Dữ liệu riêng tư dùng Cache-Control private, no-store. Dùng chung hạn mức V2 và V3 120 request/tài khoản/phút. Không đồng bộ theo timeupdate. Dừng request cũ khi đổi tài khoản. Các ID, thời gian và số đo trong ví dụ chỉ để minh họa.

| HTTP | Cách xử lý |
|---|---|
|200, 201|Đọc JSON. 201 khi tạo phòng.|
|204|Thành công và không có body.|
|400, 413|Kiểm tra trường, giới hạn và kích thước JSON.|
|401, 403|Yêu cầu đăng nhập, tài khoản bị khóa hoặc thao tác chỉ dành cho host.|
|404|Bài không khả dụng, mã mời sai, phòng hết hạn hoặc người dùng không có quyền.|
|409|Phiên bản cũ, phòng đầy, hàng đợi trống/đầy hoặc tranh chấp cập nhật. Tải lại trạng thái.|
|429|Dừng yêu cầu tới phút tiếp theo.|
|500, 503, timeout|GET có thể retry với backoff. Đọc lại trạng thái trước khi gửi lại lệnh ghi.|

Ví dụ lỗi

```json
{"message":"Phòng đã thay đổi"}
```

## 2. Tìm kiếm

### GET /api/search?q=duong%20ve&limit=10

q bắt buộc, tối đa 80 ký tự, cần có chữ hoặc số. limit mặc định 10, từ 1 đến 20 cho mỗi nhóm. Không phân trang. Mã hóa query bằng URLSearchParams. Có thể tiếp tục dùng GET /api/songs/search cho màn hình lọc cũ có phân trang.

- Bỏ dấu tiếng Việt, hỗ trợ đ/d, khớp chính xác, tiền tố và chuỗi con. Từ 4 ký tự có thể sửa một lỗi thêm, bớt, thay hoặc đảo hai ký tự liền nhau trong tập ứng viên giới hạn.
- Khớp tiêu đề, nghệ sĩ, album, thể loại, moods, tags và lyrics. Không trả nguyên lyrics. Có cộng điểm cho bài đã thích và nằm trong 100 lượt nghe gần nhất.
- Chỉ trả playlist công khai hoặc của chính người gọi. Kết quả tìm kiếm thủ công vẫn có thể chứa bài đã ẩn khỏi đề xuất.
- Mỗi nhóm có thể rỗng. Tên và ảnh có thể null hoặc thiếu. Truy vấn dùng tập ứng viên giới hạn, không bảo đảm tìm đủ mọi lỗi chính tả trong catalog lớn.

```json
{
  "data": {
    "songs": [{
      "_id":"650000000000000000000001","title":"Đường về","artist":"Đặng Minh",
      "artistId":"650000000000000000000011","album":"Đêm mưa","albumId":"650000000000000000000021",
      "artistDetails":{"_id":"650000000000000000000011","name":"Đặng Minh","avatar":null},
      "albumDetails":{"_id":"650000000000000000000021","name":"Đêm mưa","coverImage":null},
      "duration":"3:20","durationSeconds":200,"audioFile":"/uploads/songs/demo.mp3",
      "genre":"Pop","moods":["chill"],"tags":[],"coverImage":null
    }],
    "artists":[],"albums":[],"playlists":[]
  }
}
```

### GET /api/search/suggestions?q=dem&limit=5

Cùng validation. Không tìm trong lyrics, không chạy sửa lỗi gõ. Song chỉ gồm _id, title, artist, coverImage khi có. Nên debounce 300–400 ms, dùng AbortController và bỏ kết quả cũ đến trễ. Không lưu lịch sử từng phím gõ.

```json
{"data":{"songs":[],"artists":[{"_id":"650000000000000000000011","name":"Đêm","avatar":null}],"albums":[{"_id":"650000000000000000000021","name":"Đêm mưa","coverImage":null}],"playlists":[{"_id":"650000000000000000000031","name":"Đêm hè","coverImage":null,"isPublic":true}]}}
```

### Lịch sử và xu hướng

| Method và URL | Hợp đồng |
|---|---|
|POST /api/search/history|Body bên dưới, q như tìm kiếm. 204. Chỉ gửi khi người dùng xác nhận tìm và cho phép lưu.|
|GET /api/search/history?limit=10|200, mới nhất trước, limit 1–20. Chỉ đọc lịch sử cá nhân.|
|DELETE /api/search/history/:entry|204, xóa theo _id của bản ghi thuộc tài khoản.|
|DELETE /api/search/history|204, xóa toàn bộ lịch sử tìm kiếm của tài khoản.|
|GET /api/search/trending?limit=10|200, limit 1–20. Trả mảng tên bài công khai khớp từ khóa đã lưu bởi ít nhất ba tài khoản trong 7 ngày.|

GET tìm kiếm không tạo lịch sử. POST cùng từ khóa chuẩn hóa cập nhật thời gian và nội dung hiển thị, TTL 90 ngày. DELETE có thể gọi lại. Không dùng lịch sử nghe để lập bảng xu hướng tìm kiếm.

```json
{"q":"Đường về"}
```

```json
{"data":[{"_id":"650000000000000000000041","text":"Đường về","updatedAt":"2026-12-22T10:00:00.000Z"}]}
```

```json
{"data":["Đường về"]}
```

## 3. Listen Together

Xem [ROOM_CHAT_API.md](./ROOM_CHAT_API.md) để tích hợp lịch sử chat, bong bóng tin nhắn, trả lời, cảm xúc và trạng thái đang nhập. Chat dùng chung socket, có quota riêng và không thay đổi version của player.

### Tạo và tham gia

| Method và URL | Body và kết quả |
|---|---|
|POST /api/rooms|{} hoặc songId hoặc albumId kèm songIds tùy chọn. 201 trả trạng thái phòng, ban đầu pause.|
|GET /api/rooms|200 trả data là mảng tối đa 30 phòng đang tham gia, mỗi phần tử có _id, host, expires, updatedAt.|
|GET /api/rooms/:roomId|200 trả trạng thái cho thành viên.|
|POST /api/rooms/:roomId/join|Bắt buộc invite 32 ký tự base64url. 200 trả trạng thái. Tham gia lại với mã còn hạn không thêm trùng thành viên.|
|POST /api/rooms/:roomId/commands|Bắt buộc action và version. 200 trả trạng thái mới, riêng LEAVE và CLOSE trả 204.|
|POST /api/rooms/:roomId/reactions|Body emoji, 204. Không thay đổi version.|

Tối đa 5 phòng do một tài khoản làm host khi tạo, 20 thành viên/phòng và 100 mục gồm bài đang phát. Phòng hết hạn 6 giờ từ khi tạo hoặc lệnh commands thành công gần nhất. GET, join và reaction không gia hạn. Không cần gửi heartbeat. Chỉ host nhận trường invite. Chia sẻ riêng roomId và invite, không đưa mã mời vào log, query hay analytics. Nếu tạo link trên FE, có thể dùng URL fragment và xóa sau khi đọc.

Tạo phòng

```json
{"songId":"650000000000000000000001"}
```

Ví dụ trạng thái trả cho host

```json
{
  "data":{
    "_id":"650000000000000000000050",
    "host":"650000000000000000000051",
    "members":["650000000000000000000051"],
    "invite":"0123456789abcdef0123456789abcdef",
    "queue":[{"_id":"650000000000000000000060","song":"650000000000000000000001","addedBy":"650000000000000000000051","votes":[]}],
    "playing":false,"position":0,"anchor":"2026-12-22T10:00:00.000Z",
    "serverTime":1797933600000,"expires":"2026-12-22T16:00:00.000Z","version":0
  }
}
```

Tham gia bằng POST /api/rooms/650000000000000000000050/join

```json
{"invite":"0123456789abcdef0123456789abcdef"}
```

queue[0] là bài hiện tại. Các phần tử dùng _id riêng để hỗ trợ nhiều lần thêm cùng song. members và votes là ID tài khoản. Nếu cần metadata, dùng GET /api/songs/:id cho bài hiện tại và bài sắp phát. Xem mục 4 để lấy nguồn audio.

### Lệnh điều khiển

POST /api/rooms/:roomId/commands. Mỗi lệnh dùng version của trạng thái mới nhất, số nguyên không âm. Không tự tăng version ở client. Lệnh đến đồng thời có thể nhận 409. Khi đó đọc lại trạng thái trước khi quyết định gửi lệnh khác. Nếu mất response của ADD hoặc NEXT, không gửi lại với version mới một cách tự động.

| action | Quyền | Trường bổ sung và hành vi |
|---|---|---|
|ADD|Thành viên|songId, nối vào cuối. Bài đầu tiên ở trạng thái pause.|
|ADD_ALBUM|Thành viên|albumId, tùy chọn songIds. Nối cả nhóm bài khả dụng vào cuối hàng đợi.|
|REORDER_ALBUM|Host|albumBatchId và itemIds của toàn bộ bài đang chờ trong nhóm, theo thứ tự mới.|
|VOTE, UNVOTE|Thành viên|itemId của mục chờ. Mỗi người một phiếu mỗi mục.|
|PLAY, PAUSE|Host|position bằng giây thực tại thời điểm bấm, từ 0 đến thời lượng hoặc 86400 khi chưa biết thời lượng.|
|SEEK|Host|position như trên, giữ nguyên trạng thái playing.|
|NEXT|Host|Bỏ bài hiện tại, chọn mục nhiều phiếu nhất trong các bài lẻ và bài chờ đầu tiên của mỗi nhóm album. Hòa phiếu chọn mục tới trước. Giữ playing nếu còn bài.|
|REMOVE|Host|itemId, xóa đúng mục. Xóa bài hiện tại đưa mục đầu còn lại về pause ở giây 0.|
|TRANSFER|Host|userId của thành viên khác đang hoạt động, đổi host và mã mời.|
|KICK|Host|userId của thành viên khác, thu hồi quyền và đổi mã mời.|
|ROTATE_INVITE|Host|Tạo lại mã mời.|
|LEAVE|Thành viên|Rời phòng và đổi mã mời. Nếu host rời, thành viên đầu còn lại làm host. Người cuối rời sẽ đóng phòng.|
|CLOSE|Host|Đóng phòng cho tất cả.|

Các body minh họa dưới đây là từng request riêng

```json
{"action":"ADD","version":1,"songId":"650000000000000000000002"}
```

```json
{"action":"PLAY","version":2,"position":0}
```

```json
{"action":"VOTE","version":3,"itemId":"650000000000000000000061"}
```

```json
{"action":"SEEK","version":4,"position":42.5}
```

```json
{"action":"NEXT","version":5}
```

```json
{"action":"TRANSFER","version":6,"userId":"650000000000000000000052"}
```

Phản ứng qua POST /api/rooms/:roomId/reactions. Chỉ chấp nhận ❤️ 🔥 👏 🎵 😂 👍. Không retry khi mất phản hồi.

```json
{"emoji":"🎵"}
```

### Thêm và sắp xếp album trong phòng

Tạo phòng bắt đầu bằng album qua POST /api/rooms. Chỉ gửi một trong hai trường albumId và songId.

```json
{"albumId":"650000000000000000000021"}
```

Trong phòng có sẵn, gửi POST /api/rooms/:roomId/commands. Dùng version hiện tại của phòng. Lệnh thành công trả 200 với trạng thái phòng mới và phát room:changed có action tương ứng.

```json
{"action":"ADD_ALBUM","version":5,"albumId":"650000000000000000000021"}
```

- Server lấy bài theo discNumber, trackNumber và _id tăng dần, bỏ bài đã xóa hoặc không khả dụng. Có thể gửi thêm songIds là mảng đầy đủ ID bài khả dụng theo thứ tự mong muốn, kể cả khi tạo phòng. Bỏ songIds để dùng thứ tự gốc.
- Hàng đợi tối đa 100 mục tính cả bài hiện tại. Nếu không đủ chỗ, album không có bài khả dụng hoặc vượt giới hạn xử lý 500 ứng viên, server trả 409 và giữ nguyên queue. Album không tồn tại hoặc đã xóa trả 404.
- Mỗi lần thêm sinh albumBatchId mới. Dùng mã này để nhóm các mục trên FE, kể cả khi thêm cùng album nhiều lần. Bài lẻ không có albumBatchId. Ví dụ một mục trong data.queue

```json
{"_id":"650000000000000000000061","song":"650000000000000000000001","addedBy":"650000000000000000000051","votes":[],"albumId":"650000000000000000000021","albumBatchId":"650000000000000000000070"}
```

Khi host kéo thả, lấy data.queue.slice(1), lọc đúng albumBatchId, gửi tất cả _id của các mục chờ thuộc nhóm theo thứ tự mới. itemIds dùng ID mục queue, không dùng ID bài hát. Ví dụ đảo hai mục

```json
{"action":"REORDER_ALBUM","version":6,"albumBatchId":"650000000000000000000070","itemIds":["650000000000000000000062","650000000000000000000061"]}
```

Không cho kéo bài hiện tại. Giữ nguyên vị trí phát, người thêm, phiếu bầu và các mục ngoài nhóm. 400 khi thiếu, trùng hoặc lẫn mục khác nhóm, 403 nếu không phải host, 404 nếu nhóm không còn mục chờ, 409 nếu version cũ. Tải lại phòng trước khi thử lại sau xung đột. Không gọi API reorder album quản trị. Phiếu của các bài sau trong nhóm được giữ cho đến khi bài đó đứng đầu nhóm chờ. Bài lẻ hoặc nhóm khác có thể xen vào nếu nhiều phiếu hơn.

### Socket.IO và khôi phục đồng bộ

Dùng socket hiện có cùng origin backend, path /socket.io. Có thể dùng cookie hoặc POST /api/notifications/socket-ticket với cookie để lấy {ticket}, truyền auth.ticket khi handshake. Ticket có hạn 30 giây, lấy mới trước khi kết nối lại nếu dùng ticket. Không cần emit join trên socket. REST là nơi ghi trạng thái. Server gửi room:changed tới các socket đã đăng nhập của thành viên, gồm cả thiết bị vừa gửi lệnh.

```json
{"roomId":"650000000000000000000050","version":5,"action":"SEEK"}
```

```json
{"roomId":"650000000000000000000050","version":5,"action":"REACTION","reaction":{"user":"650000000000000000000052","emoji":"🎵"}}
```

- Lọc theo roomId. REACTION chỉ hiển thị, không GET. CLOSE phải xử lý ngay dù version bằng phiên bản cuối. JOIN và các action còn lại báo có thay đổi. Với KICK hoặc LEAVE, đọc lại và thoát nếu nhận 404. Gộp các tín hiệu dồn dập thành một GET, bỏ state cũ hơn version đã nhận.
- Khi reconnect, tab hiện lại hoặc thiếu event, GET phòng. Nếu socket gián đoạn có thể poll thưa 15–30 giây khi đang mở phòng. Thành viên được giữ qua mất kết nối. Host mất kết nối không tự chuyển quyền. Host nên TRANSFER hoặc LEAVE khi rời chủ động.
- position là vị trí tại anchor, không phải đồng hồ liên tục. Ghi thời gian gửi và nhận GET. serverTime dùng mili giây Unix, anchor là ISO UTC. Ước tính độ lệch đồng hồ theo nửa thời gian khứ hồi.

```js
function roomPosition(room, sentAt, receivedAt, duration) {
  const offset = room.serverTime - (sentAt + receivedAt) / 2
  const elapsed = Math.max(0, (Date.now() + offset - Date.parse(room.anchor)) / 1000)
  const target = room.position + (room.playing ? elapsed : 0)
  return Math.min(Number.isFinite(duration) ? duration : Infinity, target)
}
```

- Sau loadedmetadata tính lại target, chỉ seek nếu lệch đáng kể, ví dụ trên 0,75 giây. Không phát lệnh ngược lên server do một seek đồng bộ. Nếu trình duyệt chặn phát, yêu cầu người dùng bấm tham gia nghe rồi tính lại vị trí.
- Chỉ player điều khiển của host gửi NEXT khi ended. Backend không chạy bộ đếm tự chuyển bài. Nếu bài bị xóa hoặc lỗi tải, host có thể REMOVE hoặc NEXT. Không tự coi lỗi mạng là SKIP.
- Ưu tiên chuyển trực tiếp trong phòng để tránh crossfade lệch nhau. Mỗi máy tự tải audio. Server không truyền audio qua socket. Chỉ ghi listens cho từng tài khoản khi đã thực nghe đủ 30 giây theo V2. Không công khai lịch sử nghe cá nhân hoặc tự bật shareListening.

## 4. Smart Transition và Audio Quality

### GET /api/songs/:id/playback-source?quality=DATA_SAVER&normalization=TRACK

Hai query đều tùy chọn. quality nhận ORIGINAL mặc định, DATA_SAVER, STANDARD, HIGH. normalization nhận TRACK mặc định, ALBUM hoặc OFF. 200 trả một nguồn. Khi mức yêu cầu thiếu, ưu tiên ORIGINAL rồi nguồn khả dụng đầu tiên. 404 nếu không có nguồn. Hiển thị quality và availableQualities từ response. Không gán nhãn lossless cho file gốc.

```json
{
  "data":{
    "songId":"650000000000000000000001","quality":"DATA_SAVER",
    "audioFile":"/uploads/songs/example-64.mp3","format":"mp3","bitrateKbps":64,
    "durationSeconds":200,"availableQualities":["ORIGINAL","DATA_SAVER","STANDARD"],
    "analysis":{"sampleRate":44100,"channels":2,"integratedLufs":-18,"truePeakDbtp":-3.5,"leadingSilence":0.2,"trailingSilence":0.8},
    "normalization":{"mode":"TRACK","targetLufs":-14,"gainDb":2.5}
  }
}
```

- GET này không ghi listens. Resolve audioFile theo origin backend, đặt crossOrigin trước src. Không gửi cookie API sang host Blob. Đặt preload metadata và chỉ preload bài cần thiết. Khi đổi quality giữa bài, giữ vị trí và trạng thái pause.
- Các trường analysis, bitrateKbps và durationSeconds có thể thiếu hoặc null với dữ liệu cũ. LUFS tích hợp và true peak tính bằng bộ lọc loudnorm của FFmpeg nếu đo được. Khoảng lặng đầu/cuối tính theo ngưỡng xấp xỉ −50 dBFS. Không suy ra BPM, key hoặc điểm beat.
- Gain đề xuất theo track hướng tới −14 LUFS, giới hạn tăng 6 dB và chừa 1 dB true peak. ALBUM chỉ áp dụng với bản gốc khi đủ số đo của toàn bộ album tối đa 500 bài. Backend ước tính trung bình năng lượng theo thời lượng và lấy peak lớn nhất, không đo lại cả album ghép liền. Nếu thiếu dữ liệu trả TRACK hoặc OFF. OFF có gainDb bằng 0.
- FE dùng GainNode tách khỏi âm lượng người dùng và gain crossfade. Không áp dụng thêm normalization lần thứ hai. Tránh clipping khi trộn hai nguồn.

```js
const factor = 10 ** (data.normalization.gainDb / 20)
normalizationGain.gain.setTargetAtTime(factor, audioContext.currentTime, 0.03)
```

### POST /api/songs/me/transition

Bắt buộc fromSongId và toSongId. maxSeconds tùy chọn từ 0 đến 12, mặc định 6. Không query. Chỉ gọi khi cặp bài tiếp theo thay đổi. Hủy kế hoạch cũ sau Play Next, đổi queue hoặc đổi repeat. Có thể retry vì chỉ đọc.

```json
{"fromSongId":"650000000000000000000001","toSongId":"650000000000000000000002","maxSeconds":5}
```

```json
{"data":{"mode":"CROSSFADE","overlapSeconds":3,"curve":"EQUAL_POWER","outgoingSilence":0.8,"incomingSilence":0.2}}
```

```json
{"data":{"mode":"DIRECT","overlapSeconds":0}}
```

Dùng DIRECT khi cùng bài, hai track liền nhau cùng đĩa album, maxSeconds bằng 0, thiếu dữ liệu hoặc bài ngắn dưới 5 giây. CROSSFADE dùng 2 giây cộng hai khoảng lặng, tối đa 1/4 mỗi bài và maxSeconds. Đây là gợi ý theo bản gốc. FE giữ quyền quyết định. Với t từ 0 đến 1, dùng cos(t × π/2) cho bài cũ và sin(t × π/2) cho bài mới. Chỉ chuyển khi bài mới đã sẵn sàng. Nếu API lỗi, fallback DIRECT. DIRECT không đảm bảo gapless.

## 5. Vận hành backend

- Không cần migration bắt buộc để dùng API cũ. Kiểm tra index theo model/v3.model.js trước rollout nếu môi trường không tự tạo index. SearchEntry có unique user/key, index theo thời gian và TTL. ListeningRoom dùng version MongoDB, index membership và TTL. V2 giữ nguyên các index trước.
- Các upload mới qua local hoặc Blob chạy phân tích bổ sung trên FFmpeg. Phép đo loudness có thể tăng thời gian upload, nếu bộ lọc thất bại thì bỏ qua trường không đo được. Không tải toàn file vào RAM. Không gọi FFmpeg trong GET playback-source.
- Lệnh dưới đây mặc định dry-run, chỉ liệt kê ID và loại lưu trữ. Chạy trên staging trước. Chỉ thêm --apply khi đã kiểm tra đúng database, dung lượng và quyền ghi. Thay ID bằng bài thật. Bỏ --id để quét toàn bộ catalog hợp lệ.

```sh
npm run audio:prepare -- --id=650000000000000000000001
npm run audio:prepare -- --id=650000000000000000000001 --apply
```

- --apply bổ sung analysis cho bài cũ. Với file local trong uploads/songs, tạo MP3 DATA_SAVER 64, STANDARD 128 và HIGH 256 kbps chỉ khi bitrate gốc đo được cao hơn mức đích. Từng bản được đo riêng. Không chuyển mã lại bản đã tồn tại. Nên chạy một worker duy nhất trên ổ đĩa dùng chung với server. Với Blob, lệnh chỉ phân tích bản gốc, chưa upload bản chuyển mã. Không dùng filesystem tạm của serverless làm nơi lưu bản phát lâu dài.
- Sao lưu DB và thư mục media trước khi chạy. Rollback bằng khôi phục analysis, variants và danh sách file từ bản sao lưu. Bản gốc không bị ghi đè. File biến thể cũ hoặc tạo dở có thể cần đối soát riêng khi thay nguồn hoặc gặp lỗi. Không tự xóa file đang phục vụ.
- API cấp metadata yêu cầu đăng nhập. URL local và Blob hiện vẫn công khai giống V2. Không có signed URL hay DRM. Cần kiểm tra CORS và Range trên origin thật trước khi triển khai.
- Socket một tiến trình dùng phát tín hiệu nội bộ. Khi VERCEL=1, tín hiệu dùng MongoDB change stream giống thông báo, cần replica set và môi trường duy trì được kết nối Socket.IO. Nhiều tiến trình không bật chế độ này phải có kênh phân phối chung hoặc dùng GET đồng bộ lại.
- Kiểm thử bằng npm test. Để kiểm tra riêng dùng node --test test/v3.test.js với MongoDB độc lập. Chưa có benchmark tải lớn hoặc kiểm thử đồng bộ audio trên hai trình duyệt thật.
