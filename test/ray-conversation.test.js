import test from "node:test";
import assert from "node:assert/strict";
import {recognize} from "../service/ray-intent.js";
import {dialogue} from "../service/ray-runtime.js";
import {render,presentation} from "../service/ray-dialogue.js";

test("RAY uses distinct safe dialogue for repeated conversational prompts",async()=>{
  for(const question of ["RAY ơi.","Mày biết nhảy không?","RAY ngu quá.","Sao mày lag vậy?","Tao đẹp trai không?","RAY biết yêu không?","Ai có gu nhạc hay nhất phòng?","Mày có ăn được không?","RAY bao nhiêu tuổi?","Mày đang làm gì?","RAY có giàu không?","Mày có sợ gì không?","RAY hát đi.","Nhạc này dở quá.","RAY ngủ chưa?","Tôi đang buồn"]){
    const plan=recognize(question);
    assert.ok(plan.options,question);
    const ctx={cards:[]}, recent=[], answers=new Set();
    for(let i=0;i<2;i++){
      const {entry}=await dialogue(plan,ctx,recent);
      recent.unshift(entry.id);
      const text=render(plan,ctx,entry,question);
      assert.doesNotMatch(text,/[=@#_<>]/);
      assert.ok(text.length>0 && text.length<=350);
      answers.add(text);
    }
    assert.equal(answers.size,2);
    assert.ok(["talk","wave","nod","celebrate"].includes(presentation(plan,ctx).animation));
  }
});

test("RAY keeps music requests in the catalogue flow and respects empty queues",()=>{
  assert.equal(recognize("Cho tao bài nhạc chill").intent,"MOOD_RECOMMENDATION");
  assert.equal(recognize("Tôi buồn quá nghe gì giờ").intent,"MOOD_RECOMMENDATION");
  const question="Bài này hay không?";
  const plan=recognize(question);
  assert.match(render(plan,{cards:[]},{text:""},question),/Chưa có bài/);
  assert.match(render(plan,{cards:[],current:{genre:"Jazz"}},{text:""},question),/Jazz/);
});
test("RAY recognizes short teasing without redirecting to music",async()=>{
  for(const question of ["m ngu lắm","@RAY m ngu lắm","Mày nguuu lắmmm!!!","ray oi m ngu lam nha"]){
    const plan=recognize(question);
    assert.equal(plan.intent,"PLAYFUL_TEASING",question);
    const ctx={cards:[]};
    const {entry}=await dialogue(plan,ctx,[]);
    assert.doesNotMatch(render(plan,ctx,entry,question),/nhạc vui hay êm|manh mối/i);
  }
  assert.equal(recognize("m ngủ chưa").intent,"GENERAL_CHAT");
  assert.equal(recognize("nhạc dễ ngủ").intent,"MUSIC_RECOMMENDATION");
});

test("RAY replies to playful profanity without personal attacks",async()=>{
  for(const question of ["@RAY vãi","vcl","Dmm ray","quái á","deo luôn"]){
    const plan=recognize(question);
    assert.equal(plan.intent,"PLAYFUL_TEASING",question);
    assert.ok(plan.options?.length>=4,question);
    const ctx={cards:[]};
    const answers=new Set();
    for(let i=0;i<2;i++){
      const {entry}=await dialogue(plan,ctx,[]);
      const text=render(plan,ctx,entry,question);
      assert.doesNotMatch(text,/xấu xí|ngu dốt|đồ ngu|mặt.*thấy|nhà.*không|bố.*mẹ|gia đình/iu);
      assert.doesNotMatch(text,/nhạc vui hay êm|manh mối/i);
      answers.add(text);
    }
    assert.ok(answers.size>=1);
  }
});
