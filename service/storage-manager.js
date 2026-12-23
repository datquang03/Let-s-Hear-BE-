import {list} from "@vercel/blob";
import {S3Client,PutObjectCommand,ListObjectsV2Command} from "@aws-sdk/client-s3";
import {getSignedUrl} from "@aws-sdk/s3-request-presigner";
import {r2Origin,vercelOrigin} from "../config/media-origins.js";

export const storageMode=()=>process.env.MEDIA_STORAGE?.trim().toLowerCase() || "vercel";
export const vercelReady=()=>Boolean(vercelOrigin() && process.env.BLOB_READ_WRITE_TOKEN);
export function r2Ready() {
  const env=process.env;
  return Boolean(r2Origin() && /^[a-f0-9]{32}$/i.test(env.R2_ACCOUNT_ID??"") &&
    /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(env.R2_BUCKET??"") &&
    env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY);
}
const threshold=()=>Number(process.env.VERCEL_BLOB_SWITCH_BYTES);
const fail=()=>{throw new Error("Storage unavailable");};
function client() {
  if (!r2Ready()) fail();
  return new S3Client({
    endpoint:"https://"+process.env.R2_ACCOUNT_ID+".r2.cloudflarestorage.com",
    region:"auto",forcePathStyle:true,requestChecksumCalculation:"WHEN_REQUIRED",
    credentials:{accessKeyId:process.env.R2_ACCESS_KEY_ID,secretAccessKey:process.env.R2_SECRET_ACCESS_KEY},
  });
}

export async function signR2(pathname,contentType,size) {
  const s3=client();
  try {
    const command=new PutObjectCommand({Bucket:process.env.R2_BUCKET,Key:pathname,
      ContentLength:size,ContentType:contentType,IfNoneMatch:"*"});
    const uploadUrl=await getSignedUrl(s3,command,{expiresIn:900,
      signableHeaders:new Set(["content-type","content-length","if-none-match"])});
    return {provider:"r2",pathname,contentType,uploadUrl,url:r2Origin()+"/"+pathname,
      headers:{"Content-Type":contentType,"If-None-Match":"*"}};
  } finally { s3.destroy(); }
}

async function inventory(provider) {
  const s3=provider==="r2"?client():null;
  let cursor,bytes=0,objects=0,audioBytes=0;
  const signal=AbortSignal.timeout(15000);
  try {
    do {
      signal.throwIfAborted();
      if (s3) {
        const page=await s3.send(new ListObjectsV2Command({Bucket:process.env.R2_BUCKET,
          ContinuationToken:cursor}),{abortSignal:signal});
        for (const item of page.Contents??[]) {
          bytes+=item.Size;
          objects++;
          if (item.Key.startsWith("songs/")) audioBytes+=item.Size;
        }
        cursor=page.NextContinuationToken;
      } else {
        const page=await list({cursor,limit:1000,abortSignal:signal});
        for (const item of page.blobs) {
          bytes+=item.size;
          objects++;
          if (item.pathname.startsWith("songs/")) audioBytes+=item.size;
        }
        cursor=page.cursor;
      }
    } while (cursor);
    return {objects,bytes,audioBytes,measuredAt:new Date()};
  } finally { s3?.destroy(); }
}

const cache=new Map();
function usage(provider) {
  const old=cache.get(provider);
  if (old?.expires>Date.now()) return old.promise;
  const promise=inventory(provider).catch(error=>{cache.delete(provider);throw error;});
  cache.set(provider,{promise,expires:Date.now()+60000});
  return promise;
}

export async function selectStorage(size,measure=usage) {
  const mode=storageMode();
  if (mode==="vercel") return vercelReady()?"vercel":fail();
  if (mode==="r2") return r2Ready()?"r2":fail();
  if (mode!=="auto" || !Number.isSafeInteger(threshold()) || threshold()<1 ||
      !vercelReady() || !r2Ready()) fail();
  const {bytes}=await measure("vercel");
  return bytes+size>=threshold()?"r2":"vercel";
}

export async function storageStatus() {
  const stores=await Promise.all(["vercel","r2"].map(async provider=>{
    const configured=provider==="vercel"?vercelReady():r2Ready();
    if (!configured) return {provider,configured};
    try {return {provider,configured,readable:true,...await usage(provider)};}
    catch {return {provider,configured,readable:false};}
  }));
  return {mode:storageMode(),switchBytes:threshold()||null,stores};
}
