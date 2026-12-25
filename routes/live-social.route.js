import { Router } from "express";
import { randomUUID } from "node:crypto";
import authenticate from "../middlewares/auth.middleware.js";
import { Room } from "../model/v3.model.js";
import { LiveBudget, ReactionWindow } from "../model/live-room.model.js";
import { leaseMs, presenceSnapshot, states } from "../service/live-presence.service.js";
import {pollHandlers} from "../service/room-poll.service.js";
import {recapFor} from "../service/party-recap.service.js";
import { publish, presenceChanged, roomChanged, publishMascot } from "../service/notification-socket.service.js";
import { askRay, rayConfig, resetRay } from "../service/mascot.service.js";
import { momentToleranceMs } from "../service/room-message.service.js";
import { emojis } from "../service/room-chat.service.js";
import { check, errors, id } from "./social-utils.js";

const router=Router({mergeParams:true});
const liveEmojis=["❤️","🔥","👏","🎵","😂","👍"];
const enabled=()=>process.env.LIVE_ROOM_PRESENCE!=="0";

async function limit(user,kind,max) {
  const minute=Math.floor(Date.now()/60000);
  const budget=await LiveBudget.findOneAndUpdate({_id:kind+":"+user+":"+minute},
    {$setOnInsert:{expires:new Date((minute+2)*60000)},$inc:{count:1}},
    {upsert:true,returnDocument:"after"});
  check(budget.count<=max,"Quá nhiều yêu cầu, hãy thử lại sau",429,"LIVE_RATE_LIMIT");
}

const guard=[(req,res,next)=>{res.set("Cache-Control","private, no-store"); next();},authenticate,
  async(req,res,next)=>{
    req.liveRoomId=id(req.params.roomId);
    check(!Object.keys(req.query).length);
    if (/^\/mascot\//i.test(req.path)) {
      await limit(req.user.id,"ray-request",30);
      return next();
    }
    if (/^\/(polls|recap)(\/|$)/i.test(req.path)) {
      await limit(req.user.id,"party",120);
      return next();
    }
    const reaction=req.path==="/reactions";
    await limit(req.user.id,reaction?"reaction":"presence",reaction?120:90);
    next();
  }];

function loadRoom(req) {
  return Room.findOne({_id:req.liveRoomId,members:req.user.id,closing:null,expires:{$gt:new Date()}})
    .select("members __v").slice("queue",1).lean();
}
router.get("/features",guard,async(req,res)=>{
  check(await loadRoom(req),"Không tìm thấy phòng",404);
  res.json({data:{version:4,polls:true,recap:true,presence:enabled(),transport:"rest",heartbeatMs:20000,leaseMs,states,
    mascotAI:Boolean(rayConfig()),mascotEngine:"ray-local-v4",momentToleranceMs,mentions:true,maxMentionUsers:5,liveEmojis,chatEmojis:emojis,
    socketMode:process.env.VERCEL==="1"?"change-stream":"local"}});
});

router.delete("/mascot/context",guard,async(req,res)=>{
  check(await loadRoom(req),"Không tìm thấy phòng",404);
  resetRay(req.liveRoomId,req.user.id);
  res.sendStatus(204);
});
router.post("/mascot/ask",guard,async(req,res)=>{
  try {
    res.json({data:await askRay(req,limit,publishMascot,roomChanged)});
  } catch (error) {
    if (error.httpStatus) throw error;
    const code=["TimeoutError","AbortError"].includes(error.name) ? "RAY_TIMEOUT" : "RAY_INTERNAL";
    res.status(503).json({message:"RAY tạm thời không khả dụng",code});
  }
});

router.route("/presence").get(guard,update).put(guard,update).delete(guard,update);
async function update(req,res) {
  check(enabled(),"Chưa bật trạng thái phòng",503,"PRESENCE_DISABLED");
  const change={user:req.user.id};
  if (req.method!=="GET") {
    const {tabId,state}=req.body??{};
    check(typeof tabId==="string" && /^[\w-]{1,100}$/.test(tabId),"tabId không hợp lệ");
    change.key=req.sessionKey;
    change.tab=tabId;
    if (req.method==="PUT") {
      check(states.includes(state),"Trạng thái không hợp lệ",400,"INVALID_PRESENCE");
      change.state=state;
      change.authExpiry=req.sessionExpiresAt;
    }
  }
  res.json({data:await presenceSnapshot(req.liveRoomId,change,presenceChanged)});
}

async function acceptReaction(user,room,clientId,emoji) {
  for (let retry=0;retry<16;retry++) {
    const prior=await ReactionWindow.findById(user).lean();
    const at=Date.now();
    const events=(prior?.events??[]).filter(e=>at-e.at<30000);
    const duplicate=clientId && events.find(e=>e.room===room && e.clientId===clientId);
    if (duplicate) {
      check(duplicate.emoji===emoji,"Mã cảm xúc đã được dùng",409,"REACTION_ID_CONFLICT");
      return false;
    }
    check(events.filter(e=>at-e.at<5000).length<8,"Tối đa 8 cảm xúc trong 5 giây",429,"REACTION_RATE_LIMIT");
    events.push({room,clientId,emoji,at});
    const value={events,expires:new Date(at+30000),serial:(prior?.serial??0)+1};
    if (!prior) {
      try { await ReactionWindow.create({_id:user,...value}); return true; }
      catch (error) { if (error.code!==11000) throw error; }
    } else if ((await ReactionWindow.updateOne({_id:user,serial:prior.serial},{$set:value})).matchedCount) return true;
  }
  check(false,"Quá nhiều cảm xúc cùng lúc",429,"REACTION_RATE_LIMIT");
}

router.post("/reactions",guard,async(req,res)=>{
  const {emoji,clientReactionId}=req.body??{};
  check(liveEmojis.includes(emoji),"Cảm xúc không hợp lệ",400,"INVALID_REACTION");
  if (clientReactionId!==undefined)
    check(typeof clientReactionId==="string" && /^[\w-]{1,100}$/.test(clientReactionId));
  const room=await loadRoom(req);
  check(room,"Không tìm thấy phòng",404);
  const user=req.user.id;
  if (await acceptReaction(user,String(room._id),clientReactionId,emoji)) {
    let head=room,accepted;
    for (let i=0;i<8 && !accepted;i++) {
      check(head,"Không tìm thấy phòng",404);
      const item=head.queue[0]?._id;
      accepted=await Room.collection.findOneAndUpdate({_id:head._id,members:id(user),
        "queue.0._id":item??null,closing:null,$expr:{$gt:["$expires","$$NOW"]}},
        {$inc:{["liveCounts."+(item??"empty")]:1}},
        {projection:{members:1,__v:1,queue:{$slice:1}},returnDocument:"after"});
      if (!accepted) head=await loadRoom(req);
    }
    check(accepted,"Phòng đang thay đổi",409);
    await roomChanged(accepted,accepted.members,"REACTION",{user,emoji,clientReactionId,eventId:randomUUID(),
      queueItemId:accepted.queue[0]?._id??null,serverTime:Date.now()});
  }
  res.sendStatus(204);
});
const polls=pollHandlers(publish);
router.get("/polls/current",guard,polls.get);
router.post("/polls",guard,polls.create);
router.route("/polls/:pollId/vote").put(guard,polls.vote).delete(guard,polls.vote);
router.get("/recap",guard,async(req,res)=>{
  res.json({data:await recapFor(req.liveRoomId,req.user.id,publish)});
});
router.use(errors);
export default router;
