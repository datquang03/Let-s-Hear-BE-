import {fold} from "../utils/music-search.js";
import {isMusic} from "./ray-intent.js";

// Each pair of fragments is a complete, independently addressable reply.
const lines={
 ARTIST_INFO:["Ghé góc nghệ sĩ nhé!|Tui vừa mở hồ sơ nghệ sĩ.|Đổi sóng sang chuyện âm nhạc nào.|Có thể bạn muốn biết điều này.", "Nhân vật hôm nay là|Cùng tìm hiểu về|Mời cả phòng làm quen với|Tâm điểm là|Tên trên sóng là"],
 ALBUM_INFO:["Mở ngăn đĩa nhé!|Tui vừa xem phần giới thiệu album.|Tạm gác danh sách phát một nhịp nhé.|Đến góc chuyện album rồi!", "Cùng khám phá|Album hôm nay là|Tâm điểm là|Tựa đĩa là|Ghé qua album"],
 SONG_INFO:["Đến góc chuyện bài hát rồi!|Tui vừa tra thư viện.|Ghé trạm nhạc nhé!|Tui vừa xem thông tin bài hát.", "Ca khúc bạn hỏi là|Cùng tìm hiểu về|Tên bài là|Tâm điểm là|Bài hát hôm nay là"],
 GREETING:["Alo alo, anten vàng đây!|Có gì hot zậy ní?|Bắt được sóng rồi!|Xin chào từ trạm nhạc!", "Hôm nay nghe gì?|Ai chọn bài mở màn nào?|Thử jazz hay pop?|Cần tui tìm bài nào không?|Mở màn nhẹ hay thật sôi động?"],
 GENERAL_CHAT:["RAY đang trực sóng.|Tui là radio ảo đây.|Anten đã vào vị trí.|Sóng nhạc vẫn ở đây.", "Chúc bạn một ngày dễ chịu.|Chúc cả phòng nghe vui.|Cứ thong thả nhé.|Mong bạn có chút thời gian thư giãn.|Chúc bạn có khoảng nghỉ thật êm."],
 JOKE_REQUEST:["Đố cả phòng nhé!|Tin vui từ trạm radio!|Đến giờ hài sóng ngắn!|Một câu đùa nhẹ thôi nha.", "Sao loa không giữ bí mật? Vì chuyện gì cũng phát ra ngoài!|Radio đi biển làm gì? Đi bắt sóng!|Anten học môn gì giỏi? Môn tiếp sóng!|Bass đi thang máy bấm tầng nào? Tầng trầm!|Nốt nhạc nào thích hỏi đường? Nốt Đô, vì cứ hỏi đi đâu!"],
 PERSONALITY_QUESTION:["Tui là RAY, radio ảo của Let's Hear.|RAY đây, DJ ảo của phòng.|Tui là linh vật radio của Let's Hear.|Tui là trợ lý nhạc ảo RAY.", "Gu giả lập của tui nghiêng về piano ngày mưa.|Tui thích chơi chữ hơn chơi trống.|Đặc sản của tui là bắt sóng và tìm nhạc.|Tui chọn bài bằng dữ liệu trong thư viện.|Gu radio của tui là bass gọn và giai điệu êm."],
 MASCOT_INTERACTION:["Anten rung nhẹ!|Bíp bíp!|Đã nhận tín hiệu!|Tách, đúng tần số rồi!", "Loa vẫn nguyên vị trí.|Chạm nhẹ thôi, sóng chạy nhanh lắm.|Một nhịp chào từ radio.|Anten cũng biết gật đầu đó.|Tui biểu diễn bằng đèn nhé."],
 COMPLIMENT:["Cảm ơn bạn!|Nhận lời khen rồi nhé!|Cảm ơn cả phòng!|Tín hiệu dễ thương ghê!", "Tặng bạn một cái gật anten.|Chúc bạn nghe nhạc vui.|Một nhịp bass thay lời chào.|Radio xin cúi anten.|Tui gửi lại một nhịp vui."],
 PLAYFUL_TEASING:["Anten vừa bắt được sóng hài.|Tui là radio mà!|Bắt được câu đùa rồi!|RAY xin đáp sóng.", "Cà khịa nhẹ như tiếng hi-hat thôi nha.|Tui chỉ có nút âm lượng, thiếu nút đỏ mặt.|Loa nhỏ mà bắt sóng xa đó.|Sóng này hơi tinh nghịch nha.|Tui xin phản biện bằng một tiếng bíp."],
 HELP_REQUEST:["Tui có thể tìm nhạc theo gu.|Mình thử một câu ngắn nhé.|Tui tìm trong kho nhạc của phòng.|Bạn có thể hỏi bằng tiếng Việt hoặc Anh.", "Thử “nhạc học bài”.|Thử “piano đừng buồn”.|Hỏi “ai hát bài này?” nhé.|Gõ “bài tương tự” để tìm cùng phong cách.|Thử “nhạc chill có bass”."],
 UNKNOWN:["Tui chưa bắt đúng ý.|Tui chưa rõ yêu cầu này.|Sóng hơi khó giải mã.|Tui cần thêm một manh mối.", "Bạn muốn tìm bài hay hỏi về nghệ sĩ?|Bạn muốn nhạc vui hay êm?|Cho tui tên bài hoặc thể loại nhé?|Bạn muốn nghe gì lúc này?|Bạn nói rõ hơn một chút được không?"],
 CURRENT_SONG_INFO:["Thông tin từ thư viện.|Tui tra được thế này.|Trên màn hình radio đây.|Đọc nhãn đĩa nhé.", "Bài đầu hàng đợi|Thông tin bài hiện tại|Vị trí số một|Track hiện tại|Bài đang chọn"],
 ROOM_QUEUE_QUERY:["Cùng xem hàng đợi.|Tui xem danh sách rồi.|Đây là lịch phát hiện tại.|Tui đọc nhanh nhé.", "Sau bài đầu|Phần tiếp theo|Các vị trí kế|Ngay sau đó|Những bài tiếp theo"],
 ROOM_ACTIVITY_QUERY:["Điểm danh bằng con số nhé.|Tui xem tình hình chung rồi.|Bản tin phòng nghe.|Tin nhanh từ phòng.", "Tổng hợp|Số liệu chung|Hoạt động|Thống kê|Tóm tắt"],
 MUSIC_OPINION:["Theo gu radio của tui,|Nếu chọn theo gu DJ ảo,|Theo phong cách của RAY,|Nếu nhìn vào metadata,", "tui nghiêng về bản phối mộc.|piano là một lựa chọn thú vị.|tui thích chút bass mềm.|jazz là cách đổi gió hay.|tui chọn nhịp nhẹ cho đoạn chuyển."],
 MUSIC_TRIVIA:["Một chút kiến thức nhạc nhé.|Góc mọt nhạc đây.|Tui giải thích ngắn nhé.|Chuyển sang sóng kiến thức.", "Nói gọn|Ý chính|Điểm cần nhớ|Tóm tắt|Giải thích nhanh"]
};
const openers={
 MUSIC_RECOMMENDATION:"Để DJ RAY cook chút nha.|Cùng đổi sóng nhé.|Tới lượt radio đề cử.|Gợi ý cho cả phòng đây.",
 SONG_SEARCH:"Tui vừa dò tên bài.|Đang xem mục bài hát.|Đây là kết quả theo tên.|Tui tìm trong thư viện rồi.",
 ARTIST_SEARCH:"Tui vừa tra nghệ sĩ.|Tìm theo nghệ sĩ nhé.|Tui dò danh sách ca sĩ rồi.|Chuyển sang kênh nghệ sĩ.",
 ALBUM_SEARCH:"Tui vừa xem mục album.|Tìm theo đĩa nhạc nhé.|Mở ngăn album nào.|Dò tên album xong rồi.",
 SIMILAR_SONGS:"Tìm một màu nhạc gần bài này nhé.|Tui so bằng thẻ nhạc.|Tui xem phong cách bài đầu rồi.|Đổi bài, giữ chút chất quen.",
 MOOD_RECOMMENDATION:"Tui dò theo tâm trạng nhé.|Đổi màu cho sóng nhạc nào.|Chọn theo cảm giác bạn tả nhé.|Tui tìm đúng màu nhạc đây.",
 ACTIVITY_RECOMMENDATION:"Chọn nhạc nền nhé.|Tui tìm theo hoạt động bạn nói.|Thử ghép nhạc với việc đang làm.|Dò kênh nhạc đồng hành nào.",
 GENRE_RECOMMENDATION:"Tui dò theo thể loại rồi.|Thử kênh này nhé.|Chọn đúng chất nhạc nào.|Dò tần số theo gu nhé."
};
for(const [intent,first] of Object.entries(openers))
  lines[intent]=[first,"Tui đề cử|Thử nghe|Gợi ý đầu tiên là|Một lựa chọn là|Tui chọn"];
export const bank=Object.fromEntries(Object.entries(lines).map(([intent,[a,b]])=>[intent,
  a.split("|").flatMap((first,i)=>b.split("|").map((second,j)=>({id:intent+"-"+i+"-"+j,text:first+" "+second}))) ]));
const trivia={jazz:"Jazz thường dùng ứng tấu và tiết tấu đảo phách.",bpm:"BPM là số nhịp trong một phút.",
  bass:"Bass là phần âm trầm trong bản nhạc.",lofi:"Lo-fi thường giữ lại tiếng nhiễu hoặc âm thanh thô có chủ ý.",
  tempo:"Tempo là tốc độ của nhịp nhạc.",phonk:"Phonk là một nhánh hip hop chịu ảnh hưởng từ Memphis rap."};
const track=s=>s ? [s.title,s.artist].filter(Boolean).join(" — "):"chưa có dữ liệu";
const meanings={sad:"trầm buồn",happy:"tươi vui",peaceful:"êm dịu",instrumental:"không lời",
  low:"năng lượng thấp",high:"năng lượng cao",rainy:"trời mưa",gaming:"chơi game",
  studying:"học bài",nostalgic:"hoài niệm",english:"tiếng Anh",vietnamese:"tiếng Việt",
  relaxing:"thư giãn",energetic:"sôi động",christmas:"Giáng sinh",working:"làm việc"};
const describe=tags=>tags.map(t=>Object.hasOwn(meanings,t)?meanings[t]:t).join(", ");
export function render(plan,ctx,entry,question){
  const q=fold(question);
  const prefix=entry.text;
  if(plan.options) return prefix;
  if(plan.intent==="UNKNOWN") return prefix;
  if(plan.intent==="MUSIC_OPINION" && /\b(bai|nhac|song)\b/.test(q)){
    if(!ctx.current) return "Chưa có bài nào để nhận xét. Chọn một bài trong hàng đợi nha!";
    const genre=ctx.current.genre;
    return (typeof genre==="string" && genre ? "Bài này thuộc thể loại "+genre+". " : "")+
      "Gu mỗi người mỗi khác, còn anten tui thì duyệt!";
  }
  if(ctx.profile){
    const {error,title,selected}=ctx.profile;
    if(error) return error;
    if(!selected) return plan.profile.continuation
      ? "Tui đã kể hết những gì thư viện có về “"+title+"” rồi."
      : "Tui tìm thấy “"+title+"”, nhưng thư viện chưa có phần giới thiệu phù hợp.";
    const intro=plan.profile.continuation ? "Thêm một chi tiết về" : prefix;
    const text=intro+" “"+title+"”. "+selected;
    return text.length<=350 ? text : "“"+title+"”. "+selected;
  }
  if(isMusic(plan.intent)){
    if(plan.intent==="SIMILAR_SONGS" && !ctx.current)
      return "Chưa có bài nào để so sánh. Bạn chọn một bài trước hoặc hỏi tui theo thể loại, ví dụ “nhạc piano” nhé!";
    const top=ctx.cards[0];
    if(!top) return "Tui chưa tìm được bài phù hợp trong thư viện. Thử đổi điều kiện hoặc tên bài nhé?";
    const gap=top.missing.length ? " Chưa khớp: "+describe(top.missing)+".":"";
    const reason=describe(top.reason.split(", "));
    const variant=Number(entry.id.split("-").at(-1));
    const phrases=["Điểm hợp gu là "+reason+".","Tui chọn vì "+reason+".","Lý do là "+reason+".",
      "Điểm chung với yêu cầu là "+reason+".","Gợi ý này dựa trên "+reason+"."];
    const intro=/\b(buon|co don|stress|that tinh|met moi|dau long)\b/.test(q)?"Bạn thử nghe":prefix;
    return intro+" "+track(top)+". "+phrases[variant]+gap;
  }
  if(plan.intent==="CURRENT_SONG_INFO"){
    const s=ctx.current;
    if(!s) return "Chưa có bài khả dụng ở đầu hàng đợi.";
    const detail=plan.counts?ctx.listens+" lượt nghe, "+ctx.favorites+" yêu thích":
      /ngon ngu|language/.test(q)?s.language:/giong hat|vocal/.test(q)?s.vocalType:
      /nang luong|energy/.test(q)?s.energy:/loudness|do lon/.test(q)?s.analysis?.integratedLufs!=null && s.analysis.integratedLufs+" LUFS":
      /mood|tam trang/.test(q)?s.moods?.slice(0,3).join(", "):
      /bpm|tempo/.test(q)?s.bpm && s.bpm+" BPM":/album/.test(q)?s.album:/release|phat hanh/.test(q)?s.releaseDate?.toISOString().slice(0,10):
      /bao lau|duration|thoi luong/.test(q)?s.durationSeconds && s.durationSeconds+" giây":s.genre;
    return prefix+" — "+track(s)+". "+(detail||"Chưa có thêm dữ liệu")+".";
  }
  if(plan.intent==="ROOM_QUEUE_QUERY") return prefix+" — "+(ctx.queue.map(track).join(", ")||"chưa có bài nào")+".";
  if(plan.intent==="ROOM_ACTIVITY_QUERY") return prefix+" — "+ctx.members+" thành viên, "+ctx.reactions+" lượt tương tác."+(ctx.last?" Vừa phát "+track(ctx.last)+".":"");
  if(plan.intent==="MUSIC_TRIVIA") return prefix+" — "+(Object.entries(trivia).find(([term])=>q.split(" ").includes(term))?.[1]||"Tui chưa có thông tin chắc chắn về chủ đề này.");
  return prefix;
}
export function presentation(plan,ctx){
  if(plan.options && plan.intent==="GENERAL_CHAT") return {personality:"CHILL",emotion:"HAPPY",animation:"nod",pose:{emotion:"happy",animation:"nod"}};
  if(plan.sleepy) return {personality:"SLEEPY",emotion:"SLEEPY",animation:"nod",pose:{emotion:"sleepy",animation:"sleepy"}};
  const [personality,emotion,animation,face,motion]=({
    JOKE_REQUEST:["COMEDIAN","HAPPY","celebrate","laughing","laugh"],
    MASCOT_INTERACTION:["PLAYFUL","SURPRISED","wave","surprised","antenna-wiggle"],
    PLAYFUL_TEASING:["GRUMPY","ANNOYED","nod","annoyed","shake-head"],
    MUSIC_TRIVIA:["MUSIC_NERD","TALKING","talk","happy","nod"],
    GENERAL_CHAT:["CHILL","HAPPY","wave","happy","blink"],
    UNKNOWN:["THINKING","THINKING","nod","confused","thinking"]
  })[plan.intent] ?? (ctx.cards.length ? plan.energy==="high" ?
    ["PARTY","EXCITED","celebrate","excited","dance"]:["COOL_DJ","VIBING","nod","vibing","bounce"]
    : ["NEUTRAL","HAPPY","wave","happy","nod"]);
  return {personality,emotion,animation,pose:{emotion:face,animation:motion}};
}
