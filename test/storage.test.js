import test from "node:test";
import assert from "node:assert/strict";
import {selectStorage} from "../service/storage-manager.js";
import {readSongBlob,createSongUploadToken,createPlaylistCoverToken} from "../service/song-blob.service.js";
import {availableTracks} from "../service/availability.service.js";
import {playable} from "../model/song.model.js";

const owner="a".repeat(24);
async function ticket(body,issue=createSongUploadToken) {
  const res={code:200,set(){},status(code){this.code=code;return this;},json(value){return {...value,code:this.code};}};
  return issue({user:{id:owner},body},res);
}

test("dual storage tickets, signed restrictions, cover validation and rollover",async t=>{
  Object.assign(process.env,{MEDIA_STORAGE:"r2",R2_PUBLIC_ORIGIN:"https://media.example.org",
    R2_ACCOUNT_ID:"b".repeat(32),R2_BUCKET:"my-music",R2_ACCESS_KEY_ID:"test-key",
    R2_SECRET_ACCESS_KEY:"test-secret",BLOB_READ_WRITE_TOKEN:"vercel_blob_rw_test_dummy",
    SONG_BLOB_ORIGIN:"https://test.public.blob.vercel-storage.com"});
  const request={kind:"audio",extension:"mp3",size:2000};
  const {data}=await ticket(request);
  assert.equal(data.provider,"r2");
  const signed=new URL(data.uploadUrl);
  assert.equal(signed.pathname,"/my-music/"+data.pathname);
  assert.equal(signed.searchParams.get("X-Amz-Expires"),"900");
  assert.equal(signed.searchParams.get("X-Amz-SignedHeaders"),"content-length;content-type;host;if-none-match");
  assert.equal(data.headers["If-None-Match"],"*");
  assert.ok(!data.url.includes("?") && !JSON.stringify(data).includes("test-secret"));
  assert.ok(playable.audioFile.test(data.url));
  const hostile=data.url.replace("media.example","mediaXexample");
  assert.equal((await availableTracks([{audioFile:data.url},{audioFile:hostile}])).length,1);
  for (const value of [hostile,data.url+"?auth=bad",data.url.replace(owner,"b".repeat(24)),data.uploadUrl]) {
    await assert.rejects(readSongBlob(value,"audio",owner),{status:400});
  }
  for (const size of [0,1.5,undefined,101*1024**2]) assert.equal((await ticket({...request,size})).code,400);
  assert.equal((await ticket({...request,kind:"playlistCover"})).code,400);
  const cover=(await ticket({extension:"png",size:30},createPlaylistCoverToken)).data;
  t.mock.method(globalThis,"fetch",async (url,opts)=>{
    assert.equal(url.href,cover.url);
    assert.equal(opts.method,"HEAD");
    return new Response(null,{headers:{"content-length":"30","content-type":"image/png"}});
  });
  assert.equal((await readSongBlob(cover.url,"playlistCover",owner)).coverImage,cover.url);
  process.env.MEDIA_STORAGE="auto";
  process.env.VERCEL_BLOB_SWITCH_BYTES="1000";
  const measure=async()=>({bytes:750});
  assert.equal(await selectStorage(249,measure),"vercel");
  assert.equal(await selectStorage(250,measure),"r2");
  await assert.rejects(selectStorage(10,async()=>{throw Error("offline");}));
  delete process.env.R2_SECRET_ACCESS_KEY;
  await assert.rejects(selectStorage(250,measure));
  process.env.MEDIA_STORAGE="vercel";
  assert.ok(playable.audioFile.test(data.url));
  assert.equal((await ticket({...request,size:undefined})).data.provider,"vercel");
});
