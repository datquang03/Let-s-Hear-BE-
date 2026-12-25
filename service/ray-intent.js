import {conversation} from "./ray-conversation.js";
import {fold} from "../utils/music-search.js";
import {normalizeRayText} from "./ray-normalizer.js";

const groups={
  genre:"pop rock piano jazz classical phonk electronic acoustic indie lofi rnb hiphop soundtrack edm funk rap dance",
  mood:"happy sad chill romantic nostalgic emotional peaceful dreamy hopeful energetic mysterious",
  activity:"studying gaming relaxing working reading party walking morning evening",
  atmosphere:"rainy night sunset cinematic cozy winter summer ambient futuristic",
  energy:"very-low low medium high very-high",
  style:"instrumental orchestral slowed reverb remix live original bass",
  occasion:"christmas birthday celebration weekend holiday",
  language:"english vietnamese korean japanese"
};
const aliases={
  "nhac suy":"sad emotional nostalgic",suy:"sad emotional nostalgic",buon:"sad",vui:"happy",chilll:"chill",chil:"chill",
  "lo fi":"lofi","hip hop":"hiphop","r b":"rnb","co dien":"classical","dien tu":"electronic",
  "nhe":"low chill","diu":"peaceful","lang man":"romantic","hoai niem":"nostalgic","chua lanh":"peaceful relaxing acoustic",
  "troi mua":"rainy chill","nhac mua":"rainy chill","ngay mua":"rainy chill","chill chill":"chill",
  "mua dong":"winter","am cung":"cozy","binh yen":"peaceful","hy vong":"hopeful","mo mang":"dreamy",
  "bi an":"mysterious","cuoi tuan":"weekend","dan nhac":"orchestral","mua le":"holiday",
  "nhac cheo":"cheo","hoc bai":"studying instrumental peaceful low",
  "hoc tap":"studying instrumental","lam viec":"working","doc sach":"reading",
  game:"gaming",chien:"energetic high",cang:"high energetic",quay:"dance party high",noel:"christmas","giang sinh":"christmas",
  "khong loi":"instrumental","dung co loi":"instrumental","khong co loi":"instrumental","co loi":"vocal",
  "dien anh":"cinematic orchestral soundtrack","tieng anh":"english","tieng viet":"vietnamese","tieng han":"korean",
  "tieng nhat":"japanese","sinh nhat":"birthday","thu gian":"relaxing","di bo":"walking","buoi sang":"morning",
  "ban dem":"night","hoang hon":"sunset","mua he":"summer","mua dong":"winter","tiec":"party",
  "rat nhanh":"very-high",nhanh:"high",cham:"low","rat cham":"very-low",fast:"high",slow:"low",
  "no vocals":"instrumental","without vocals":"instrumental",study:"studying",rain:"rainy",relax:"relaxing",
  "ko loi":"instrumental","k loi":"instrumental",pinao:"piano",piano:"piano",phonkk:"phonk",phonk:"phonk",pianoo:"piano"
};
const types=new Map();
for(const [type,words] of Object.entries(groups)) for(const word of words.split(" ")){
  types.set(word,type);
  aliases[fold(word)]=word;
}
const lexicon=new RegExp("\\b("+Object.keys(aliases).sort((a,b)=>b.length-a.length).join("|")+")\\b","g");
const unique=list=>[...new Set(list)].slice(0,16);
const normalized=new Map();
export function tagsOf(value){
  const key=fold(String(value??"").slice(0,128));
  if(!normalized.has(key)){
    if(normalized.size>=1024) normalized.delete(normalized.keys().next().value);
    normalized.set(key,unique([key,...(key.match(lexicon)??[]).flatMap(x=>aliases[x].split(" "))].filter(Boolean)));
  }
  return normalized.get(key);
}
const conversational=[
  ["HELP_REQUEST",/\b(help|huong dan|giup gi|lam duoc gi|cach dung)\b/],
  ["JOKE_REQUEST",/\b(joke|chuyen cuoi|ke hai|choc cuoi|tau hai)\b/],
  ["PERSONALITY_QUESTION",/\b(ban la ai|ray la ai|who are you|gu cua|thich nhac gi)\b/],
  ["MASCOT_INTERACTION",/\b(anten|cham|click|vuot|nhay di)\b/],
  ["PLAYFUL_TEASING",/\b(ca khia|treu|trêu|do ngoc|ray ngo)\b/],
  ["COMPLIMENT",/\b(gioi qua|de thuong|cute|cam on|thanks|tuyet voi)\b/],
  ["ROOM_QUEUE_QUERY",/\b(hang doi|queue|bai tiep theo la|sap phat)\b/],
  ["ROOM_ACTIVITY_QUERY",/\b(bao nhieu nguoi|hoat dong|room activity|phong co may|vua phat)\b/],
  ["MUSIC_OPINION",/\b(hay khong|hay ko|thay sao|nghi sao|danh gia|opinion)\b/],
  ["MUSIC_TRIVIA",/\b(la gi|what is|trivia|giai thich)\b/],
  ["GREETING",/^(e|hi|hello|alo|chao|xin chao|hey|yo|helu|hii|helo)( ray)?$/],
  ["GENERAL_CHAT",/\b(tam biet|bye|good night|ngu ngon|khoe khong|lam gi do|hom nay|toi buon qua)\b/]
];
export const isMusic=intent=>/RECOMMENDATION|SEARCH|SIMILAR/.test(intent);
function profileRequest(q,previous){
  if(previous.profile && /^(ke tiep|noi them|con gi nua|ke them|mo ta them|tell me more)( di| nhe)?$/.test(q))
    return {...previous.profile,continuation:true};
  const asks=/\b(mo ta|gioi thieu|tieu su|thong tin|ke ve|noi ve|la ai|la gi|co gi dac biet|noi dung|y nghia|phong cach|cam hung|about|describe|biography|who is|bio)\b/.test(q);
  const artist=/\b(nghe si|ca si|artist|tieu su|biography|bio|la ai|who is)\b/.test(q);
  const album=/\balbum\b/.test(q);
  const song=/\b(bai hat|bai|ca khuc|song|track)\b/.test(q);
  const credits=album && /\b(cua ai|ai hat|ai tham gia|nghe si nao|ca si nao|co nhung ai)\b/.test(q);
  const here=/\b(dang phat|dang nghe|hien tai|this|current|(?:bai|bai hat|ca khuc|ca si|nghe si|album|artist) nay)\b/.test(q);
  if(!asks && !credits && !(here && (album || artist))) return;
  if(!artist && !album && !song && !/^(mo ta|gioi thieu|ke ve|noi ve|tell me about|describe) /.test(q)) return;
  if(!asks && /^(tim|goi y|kiem|find|recommend) /.test(q)) return;
  const kind=album?"album":artist?"artist":"song";
  const name=q.replace(/^(?:hay |ban |ray |cho (?:tui|minh|toi) |ban co the )*/,"")
    .replace(/^(?:mo ta|gioi thieu|thong tin|noi dung|y nghia|ke|noi|tell me|describe|who is|phong cach|cam hung)(?: cho (?:minh|toi|tui))?(?: ve| about| cua)? /,"")
    .replace(/^(?:tieu su|biography|bio)(?: cua| of)? /,"")
    .replace(/^(?:album|nghe si|ca si|artist|bai hat|bai|ca khuc|song|track)(?: |$)/,"")
    .replace(/ (?:la ai|la gi|cua ai|(?:co )?(?:nhung )?(?:nghe si nao|ca si nao|ai hat|ai tham gia)|co nhung ai|co gi dac biet|noi ve gi|co noi dung gi|co phong cach gi|co mo ta gi|giup minh|di|nhe)$/,"").trim();
  const topic=credits?"credits":/phong cach/.test(q)?"style":/cam hung|y nghia/.test(q)?"inspiration":"overview";
  return {kind,name:here?"":name.slice(0,100),topic};
}
export function recognize(text,previous={}){
  const normalized=normalizeRayText(text);
  const q=normalized.search.replace(/\b(ko|khum|hok|k)\b/g,"khong").replace(/\b(nhaccc|nhak|nhacc)\b/g,"nhac");
  const addToQueue=/\b(?:them|len|dua|add|enqueue)\b.*\b(?:bai|nhac|music|queue|hang doi)\b/u.test(q)
    || /\bbai\b.*\b(?:vao|vào)\b.*\b(?:hang doi|queue)\b/u.test(q);
  const chat=conversation(q);
  if(chat) return {...chat,addToQueue};
  const profile=profileRequest(q,previous);
  if(profile) return {profile,intent:profile.kind.toUpperCase()+"_INFO",tags:[],query:profile.name,confidence:.92,addToQueue:false};
  const change=/\b(doi vibe|chan qua|doi sang|thoi doi|switch to)\b/.test(q);
  const more=/\b(bai khac|them bai|khac di|show more|another|more songs)\b/.test(q);
  const follow=!change && (more || /\b(hon|them|dung|bot|nhung|without|less|khong muon|nua|instead)\b/.test(q));
  const prior=follow ? previous : {};
  let yes=[...(prior.tags??[])], no=[...(prior.excludedTags??[])];
  let last=0,negative=false;
  for(const hit of q.matchAll(lexicon)){
    const gap=q.slice(last,hit.index);
    if(/\b(khong|dung|tru|bo|without|no|not|avoid|except)\b/.test(gap)) negative=true;
    else if(/\b(nhung|ma|co|but|with|muon nghe)\b/.test(gap) || hit[0]==="dung co loi") negative=false;
    for(const tag of aliases[hit[0]].split(" ")){
      yes=yes.filter(t=>t!==tag && (negative || !["energy","language"].includes(types.get(tag)) || types.get(t)!==types.get(tag)));
      no=no.filter(t=>t!==tag);
      (negative?no:yes).push(tag);
    }
    last=hit.index+hit[0].length;
  }
  yes=unique(yes); no=unique(no);
  const kind=k=>yes.filter(x=>types.get(x)===k);
  const artistName=q.match(/(?:^|\b)(?:cua|by|ca si|nghe si|artist) (.+)$/)?.[1]?.slice(0,60);
  const album=q.match(/\balbum (.+)$/)?.[1]?.slice(0,60);
  const similar=/\b(tuong tu|giong|kieu bai|similar|like this)\b/.test(q);
  const current=/\b(bai nay|bai gi|bai hat nay|ai hat|cua ai|dang phat|dang nghe|ten bai|who sings|this song|playing|bai hien tai)\b/.test(q);
  const search=q.match(/^(?:(?:hay|giup|cho|tui|minh|toi|ray) )*(?:tim|kiem|find|search|play|mo|bat|nghe|them|len|dua)(?: (?:bai hat|bai|nhac|cho|tui|toi|minh|song|vao hang doi|queue))* (.+)$/)?.[1];
  const named=q.match(/^(?:tim bai(?: hat)?|find song|play song|mo bai|bat bai|them bai|len bai|dua bai) (.+)$/)?.[1];
  const query=(album || (artistName!=="ai" && artistName) || named || (!yes.length && !no.length && search && !/^(gi|nao|something|cai gi)/.test(search) && search) || prior.query || "").slice(0,60);
  if(named || artistName || album) yes=[];
  let intent=conversational.find(([,re])=>re.test(q))?.[0];
  if(intent==="GENERAL_CHAT" && /\b(tim|nghe gi|goi y|cho.*nhac)\b/.test(q)) intent=undefined;
  if(similar) intent="SIMILAR_SONGS";
  else if(current && !change && !["MUSIC_OPINION","ROOM_QUEUE_QUERY"].includes(intent)) intent="CURRENT_SONG_INFO";
  else if(!intent){
    if(album) intent="ALBUM_SEARCH";
    else if(artistName && artistName!=="ai") intent="ARTIST_SEARCH";
    else if(query) intent=prior.query===query ? prior.intent : "SONG_SEARCH";
    else if(kind("activity").length) intent="ACTIVITY_RECOMMENDATION";
    else if(kind("genre").length) intent="GENRE_RECOMMENDATION";
    else if(kind("mood").length) intent="MOOD_RECOMMENDATION";
    else if(yes.length || no.length || change || more || /\b(nhac|music|nghe gi|goi y|recommend|suggest|trending|top|playlist|nghe cai gi)\b/.test(q)) intent="MUSIC_RECOMMENDATION";
    else intent="UNKNOWN";
  }
  const limit=Number(q.match(/\b(\d{1,2}) (?:bai|songs|tracks)\b/)?.[1]??3);
  const requireInstrumental=yes.includes("instrumental") && (prior.requireInstrumental===true ||
    /\b(instrumental|khong loi|khong co loi|dung co loi|no vocals|without vocals)\b/.test(q));
  return {intent,query,tags:yes,preferredTags:yes,excludedTags:no,preferredGenres:kind("genre"),requireInstrumental,
    excludedGenres:no.filter(t=>types.get(t)==="genre"),mood:kind("mood"),activity:kind("activity"),
    energy:kind("energy")[0],language:kind("language")[0],artistName,requestedLimit:Math.max(1,Math.min(5,limit)),
    confidence:intent==="UNKNOWN" ? .25 : .88,more,change,follow,
    addToQueue,
    sleepy:/ngu ngon|good night/.test(q),counts:/luot nghe|listen count|yeu thich/.test(q),
    trending:/\b(top|trending|pho bien)\b/.test(q)};
}
