import { Router } from "express";
import authenticate from "../middlewares/auth.middleware.js";
import { ChatQuota } from "../model/v3.model.js";
import { changeMessage, emojis, presentMessages, roomForChat } from "../service/room-chat.service.js";
import { chatChanged } from "../service/notification-socket.service.js";
import { socialFields } from "../service/room-message.service.js";
import { check, errors, id } from "./social-utils.js";

const router = Router({mergeParams:true});
router.use((req,res,next)=>{
  res.set("Cache-Control","private, no-store");
  next();
},authenticate,async(req,res,next)=>{
  req.chatRoomId=id(req.params.roomId);
  const minute=Math.floor(Date.now()/60000);
  const quota=await ChatQuota.findOneAndUpdate({user:req.user.id,minute},
    {$inc:{count:1},$setOnInsert:{expires:new Date((minute+2)*60000)}},
    {upsert:true,returnDocument:"after"});
  check(quota.count<=120,"Quá nhiều yêu cầu trò chuyện",429);
  if (req.method!=="GET") check(!Object.keys(req.query).length);
  next();
});

router.get("/",async(req,res)=>{
  const {before,after,limit="30"}=req.query;
  check(Object.keys(req.query).every(k=>["before","after","limit"].includes(k)));
  check(before===undefined || after===undefined);
  for (const value of [limit,before,after]) if (value!==undefined)
    check(typeof value==="string" && /^\d{1,15}$/.test(value));
  check(+limit>=1 && +limit<=50);
  const room=await roomForChat(req.chatRoomId,req.user.id);
  const forward=after!==undefined;
  const list=room.messages.filter(m=>forward ? m.sequence>+after : before===undefined || m.sequence<+before);
  const page=forward ? list.slice(0,+limit) : list.slice(-limit);
  const hasMore=list.length>page.length;
  const cursor=forward ? page.at(-1)?.sequence : page[0]?.sequence;
  res.json({data:await presentMessages(page),pagination:{hasMore,nextCursor:hasMore?cursor:null},
    meta:{chatVersion:room.chatVersion,emojis,oldestSequence:room.messages[0]?.sequence??null}});
});

async function write(req,res,action,input) {
  const roomId=String(req.chatRoomId);
  const {message,changed}=await changeMessage(req.chatRoomId,req.user.id,action,input);
  if (changed) await chatChanged({roomId,action,messageId:String(message._id)});
  const [data]=await presentMessages([message]);
  res.status(action==="SEND" && changed?201:200).json({data});
}
router.post("/",async(req,res)=>{
  const {clientId,text,replyTo}=req.body??{};
  check(typeof clientId==="string" && /^[\w-]{8,100}$/.test(clientId),"clientId không hợp lệ");
  check(typeof text==="string" && text.trim().length>=1 && text.trim().length<=500,
    "Tin nhắn phải có từ 1 đến 500 ký tự");
  return write(req,res,"SEND",{clientId,text:text.trim(),replyTo:replyTo==null?null:id(replyTo),
    ...socialFields(req.body,text.trim())});
});
router.post("/typing",async(req,res)=>{
  await roomForChat(req.chatRoomId,req.user.id,false);
  await chatChanged({roomId:String(req.chatRoomId),actor:req.user.id,until:Date.now()+4000});
  res.sendStatus(204);
});
router.put("/:messageId/reaction",(req,res)=>{
  const emoji=req.body?.emoji;
  check(emojis.includes(emoji),"Cảm xúc không hợp lệ");
  return write(req,res,"REACTION",{messageId:id(req.params.messageId),emoji});
});
router.delete("/:messageId/reaction",(req,res)=>write(req,res,"REACTION",{messageId:id(req.params.messageId)}));
router.delete("/:messageId",(req,res)=>write(req,res,"DELETE",{messageId:id(req.params.messageId)}));
router.use(errors);
export default router;
