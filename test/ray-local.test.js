import test from "node:test";
import assert from "node:assert/strict";
import {setTimeout as pause} from "node:timers/promises";
import {recognize,tagsOf} from "../service/ray-intent.js";
import {bank} from "../service/ray-dialogue.js";
import {rankSongs,r2Available,verifyCards,personalSignals} from "../service/mascot-music.service.js";
import {dialogue} from "../service/ray-runtime.js";

test("RAY Vietnamese, English, slang, typo and constraints",()=>{
  for(const [text,tag] of [["nhạc chill","chill"],["nhac chil","chill"],["nhạc suy","sad"],
    ["nhạc quẩy","party"],["nhạc học bài","studying"],["nhạc không lời","instrumental"],
    ["nhạc trời mưa","rainy"],["nhạc Noel","christmas"],["nhạc chiến game","gaming"],
    ["nhạc chill mà có bass","bass"],["pinao","piano"],["English music","english"]])
    assert.ok(recognize(text).tags.includes(tag),text);
  assert.deepEqual(recognize("không muốn nghe phonk nữa").excludedGenres,["phonk"]);
  assert.deepEqual(recognize("piano nhưng đừng buồn quá").excludedTags,["sad"]);
  assert.deepEqual(recognize("nhạc tiếng Anh, không quá nhanh").excludedTags,["high"]);
  assert.equal(recognize("kiếm bài của Taylor").artistName,"taylor");
  assert.equal(recognize("album Mùa Đông").query,"mua dong");
  assert.equal(recognize("bài nào giống bài này").intent,"SIMILAR_SONGS");
  assert.equal(recognize("bài này nghe chán quá").change,true);
  assert.ok(tagsOf("lo-fi").includes("lofi"));
});

test("RAY follow-ups preserve constraints, reset genre, avoid repeated songs",()=>{
  let p=recognize("Cho tui nhạc piano");
  for(const text of ["Buồn hơn chút","Đừng có lời","Bài khác đi"]) p=recognize(text,p);
  assert.deepEqual(p.tags,["piano","sad","instrumental"]);
  assert.deepEqual(recognize("Thôi đổi sang phonk",p).tags,["phonk"]);
  const pool=[["piano","sad","instrumental"],["piano","sad"],["piano","instrumental","sad"],["piano","instrumental"]]
    .map((tags,i)=>({_id:String(i),title:"X",tags:new Set(tags)}));
  const result=rankSongs(pool,p,[],["0"],{},new Set());
  assert.deepEqual(result.map(r=>r.s._id),["2","3"]);
  assert.deepEqual(result[1].missing,["sad"]);
  assert.deepEqual(rankSongs([],p,[],[],{},new Set()),[]);
  assert.deepEqual(rankSongs(pool,recognize("piano nhưng đừng buồn"),[],[],{},new Set()).map(r=>r.s._id),["3"]);
});

test("RAY ignores private history by default and rejects invalid IDs",async()=>{
  assert.deepEqual(await personalSignals("a".repeat(24),false),{});
  assert.equal(await verifyCards([{songId:"fake"}]),false);
  assert.equal(await verifyCards([{songId:"a".repeat(24)},{songId:"a".repeat(24)}]),false);
  assert.equal(new Set(Object.values(bank).flat().map(e=>e.text)).size,500);
});

test("RAY checks only R2 metadata and fails closed",async t=>{
  t.mock.property(process,"env",{...process.env,R2_PUBLIC_ORIGIN:"https://media.example.org"});
  const file="https://media.example.org/songs/"+"a".repeat(24)+"/"+"b".repeat(36)+".mp3";
  let status=404;
  t.mock.method(global,"fetch",async(url,opts)=>{
    assert.equal(url,file);assert.equal(opts.method,"HEAD");assert.equal(opts.redirect,"error");
    return new Response(null,{status});
  });
  assert.equal(await r2Available(file,AbortSignal.timeout(500)),false);
  status=200;
  assert.equal(await r2Available(file,AbortSignal.timeout(500)),true);
});
test("RAY bounded local queue, malformed JSON, offline and timeout fallback",async t=>{
  t.mock.property(process,"env",{...process.env,RAY_LOCAL_MODEL:"fixture"});
  const ctx={cards:[{title:"Music",reason:"sad"}]},p=recognize("nhạc buồn");
  let active=0,peak=0;
  const call=(ms=500)=>dialogue(p,ctx,[],AbortSignal.timeout(ms));
  const mock=t.mock.method(global,"fetch",async(url,opts)=>{
    assert.match(url,/^http:\/\/127\.0\.0\.1:8080\//);
    active++;peak=Math.max(active,peak);
    try{await pause(15,null,{signal:opts.signal});}finally{active--;}
    return Response.json({choices:[{message:{content:"invalid"}}]});
  });
  const results=await Promise.all(Array.from({length:8},()=>call()));
  assert.equal(peak,1);
  assert.equal(results.filter(r=>r.busy).length,3);
  assert.ok(results.every(r=>r.source==="local-rules"));
  assert.equal((await call(1)).source,"local-rules");
  mock.mock.mockImplementation(async()=>{throw new Error("offline");});
  assert.equal((await call()).source,"local-rules");
});
