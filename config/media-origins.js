function httpsOrigin(value) {
  const url=URL.parse(value?.trim()??"");
  if (!url || url.protocol!=="https:" || url.username || url.password ||
      url.port || url.pathname!=="/" || url.search || url.hash) return null;
  return url.origin;
}

export function vercelOrigin() {
  const origin=httpsOrigin(process.env.SONG_BLOB_ORIGIN);
  return origin?.endsWith(".public.blob.vercel-storage.com") ? origin : null;
}
export function r2Origin() {
  const origin=httpsOrigin(process.env.R2_PUBLIC_ORIGIN);
  if (!origin || origin.endsWith(".r2.cloudflarestorage.com") || origin===vercelOrigin()) return null;
  return origin;
}

const original=/^(?:\/uploads\/songs\/[\w-]+|https:\/\/[\w-]+\.public\.blob\.vercel-storage\.com\/songs\/[\w-]+\/[\w-]+)\.(?:mp3|aac|mp4|m4a)$/i;
let cachedOrigin,pattern;
export function playableAudioPattern() {
  const origin=r2Origin();
  if (!origin) return original;
  if (origin!==cachedOrigin) {
    const literal=origin.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g,c=>"\\"+c);
    pattern=new RegExp(original.source+"|^"+literal+"/songs/[a-f0-9]{24}/[a-f0-9-]{36}\\.(?:mp3|aac|mp4|m4a)$","i");
    cachedOrigin=origin;
  }
  return pattern;
}
