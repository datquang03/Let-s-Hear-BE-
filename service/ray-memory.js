import mongoose from "mongoose";

const schema=new mongoose.Schema({
  roomId:String,
  userId:String,
  lastIntent:String,
  lastTopic:String,
  lastEmotion:String,
  recentIntents:[String],
  recentResponseIds:[String],
  recentSongIds:[String],
  lastMentionedArtistId:String,
  lastMentionedSongId:String,
  conversationTurn:{type:Number,default:0},
  updatedAt:{type:Date,default:Date.now},
  expiresAt:{type:Date,required:true}
},{strict:false});
schema.index({roomId:1,userId:1},{unique:true});
schema.index({expiresAt:1},{expireAfterSeconds:0});
export const RayMemory=mongoose.models.RayMemory||mongoose.model("RayMemory",schema);

const fallback=new Map();
const key=(roomId,userId)=>String(roomId)+":"+String(userId);
function cleanFallback() {
  const now=Date.now();
  for(const [id,state] of fallback) if(state.expiresAt<=now) fallback.delete(id);
  if(fallback.size>=512) fallback.delete(fallback.keys().next().value);
}
export async function getRayMemory(roomId,userId) {
  cleanFallback();
  const id=key(roomId,userId);
  if(mongoose.connection.readyState===1){
    try {
      const row=await RayMemory.findOne({roomId:String(roomId),userId:String(userId),expiresAt:{$gt:new Date()}}).lean();
      if(row) return row;
    } catch {}
  }
  const state=fallback.get(id);
  return state&&state.expiresAt>Date.now()?state:null;
}
export async function saveRayMemory(roomId,userId,state) {
  const now=new Date();
  const expiresAt=new Date(now.getTime()+10*60*1000);
  const value={roomId:String(roomId),userId:String(userId),conversationTurn:(state.conversationTurn??0)+1,
    recentIntents:(state.recentIntents??[]).slice(0,10),recentResponseIds:(state.recentResponseIds??[]).slice(0,20),
    recentSongIds:(state.recentSongIds??[]).slice(0,24),lastIntent:state.lastIntent,lastTopic:state.lastTopic,
    lastEmotion:state.lastEmotion,lastMentionedArtistId:state.lastMentionedArtistId,
    lastMentionedSongId:state.lastMentionedSongId,updatedAt:now,expiresAt};
  if(mongoose.connection.readyState===1){
    try {
      await RayMemory.findOneAndUpdate({roomId:String(roomId),userId:String(userId)},
        {$set:value},{upsert:true,setDefaultsOnInsert:true});
    } catch {}
  }
  fallback.set(key(roomId,userId),value);
  cleanFallback();
  return value;
}
export async function deleteRayMemory(roomId,userId) {
  fallback.delete(key(roomId,userId));
  if(mongoose.connection.readyState===1){
    try {await RayMemory.deleteOne({roomId:String(roomId),userId:String(userId)});} catch {}
  }
}
