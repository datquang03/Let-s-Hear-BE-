import {createHash,randomUUID} from "node:crypto";
import {Room} from "../model/v3.model.js";
import {check} from "../routes/social-utils.js";
import {Types} from "mongoose";

const hash=value=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const projection={poll:1,now:"$$NOW"};
const live={closing:null,$expr:{$gt:["$expires","$$NOW"]}};
const scope=(req)=>({...live,_id:req.liveRoomId,members:new Types.ObjectId(req.user.id)});
const missing="Không tìm thấy phòng";
const open="OPEN",closed="CLOSED";

export function snapshot(room,user) {
  if (!room.poll) return null;
  const {pollId,question,options,endsAt,status,revision,votes}=room.poll;
  const choices=Object.values(votes);
  return {roomId:String(room._id),pollId,question,endsAt,status,revision,serverTime:+room.now,
    options:options.map(({id,label})=>({id,label,count:choices.filter(v=>v===id).length})),
    ...(user && {myOptionId:votes[user]??null})};
}

async function finish(filter,notify) {
  const room=await Room.collection.findOneAndUpdate({...filter,"poll.status":open,
    $expr:{$and:[live.$expr,{$lte:["$poll.endsAt","$$NOW"]}]}},
    {$set:{"poll.status":closed},$inc:{"poll.revision":1}},{projection,returnDocument:"after"});
  if (room) await notify("poll",snapshot(room));
  return room;
}

export async function sweepPolls(notify) {
  const rooms=await Room.collection.find({"poll.status":open,"poll.endsAt":{$lte:new Date()},
    closing:null,expires:{$gt:new Date()}},{projection:{_id:1},limit:100}).toArray();
  for (const {_id} of rooms) await finish({_id,closing:null},notify);
}

async function current(filter,notify,extra={}) {
  for (let i=0;i<4;i++) {
    const room=await Room.collection.findOne(filter,{projection:{...projection,...extra}});
    check(room,missing,404);
    if (room.poll?.status!==open || room.poll.endsAt>room.now) return room;
    await finish(filter,notify);
  }
  check(false,"Hãy thử lại",409,"POLL_BUSY");
}

export function pollHandlers(notify) {
  async function get(req,res) {
    res.json({data:snapshot(await current(scope(req),notify),req.user.id)});
  }

  async function create(req,res) {
    const {clientId,question,options,durationSeconds}=req.body??{};
    const valid=(s,n)=>typeof s==="string" && s.trim().length && s.trim().length<=n;
    check(typeof clientId==="string" && /^[\w-]{8,100}$/.test(clientId) && valid(question,200) &&
      Array.isArray(options) && options.length>=2 && options.length<=4 && options.every(s=>valid(s,80)) &&
      Number.isInteger(durationSeconds) && durationSeconds>=15 && durationSeconds<=60,
      "Bình chọn không hợp lệ",400,"INVALID_POLL");
    const labels=options.map(s=>s.trim().normalize("NFC"));
    check(new Set(labels.map(s=>s.toLowerCase())).size===labels.length,"Lựa chọn trùng",400,"INVALID_POLL");
    const user=req.user.id,host=new Types.ObjectId(user);
    const key="pollKeys."+hash([user,clientId]);
    const digest=hash([question.trim(),labels,durationSeconds]);
    const filter=scope(req);
    for (let attempt=0;attempt<3;attempt++) {
      const prior=await current(filter,notify,{host:1,[key]:1});
      check(host.equals(prior.host),"Chỉ chủ phòng được mở bình chọn",403,"POLL_HOST_ONLY");
      const old=prior.pollKeys?.[key.slice(9)];
      if (old) {
        check(old.digest===digest && old.pollId===prior.poll?.pollId,"Mã đã dùng",409,"POLL_ID_CONFLICT");
        return res.json({data:snapshot(prior,user)});
      }
      check(prior.poll?.status!==open,"Đã có bình chọn đang mở",409,"POLL_OPEN");
      const pollId=randomUUID();
      const poll={pollId,question:question.trim(),options:labels.map((label,i)=>({id:String(i+1),label})),
        status:open,votes:{}};
      const room=await Room.collection.findOneAndUpdate({...filter,host,[key]:{$exists:false},
        "poll.status":{$ne:open}},[{$set:{[key]:{$literal:{digest,pollId}},
          poll:{$mergeObjects:[{$literal:poll},{endsAt:{$add:["$$NOW",durationSeconds*1000]},
            revision:{$add:[{$ifNull:["$poll.revision",0]},1]}}]}}}],{projection,returnDocument:"after"});
      if (room) {
        await notify("poll",snapshot(room));
        return res.status(201).json({data:snapshot(room,user)});
      }
    }
    check(false,"Hãy thử lại",409,"POLL_BUSY");
  }

  async function vote(req,res) {
    const user=req.user.id,option=req.method==="DELETE"?null:req.body?.optionId;
    const remove=req.method==="DELETE";
    check(remove || typeof option==="string" && /^[1-4]$/.test(option),"Sai lựa chọn",400,"INVALID_OPTION");
    const path="poll.votes."+user;
    const filter=scope(req);
    const pollId=req.params.pollId;
    const room=await Room.collection.findOneAndUpdate({...filter,"poll.pollId":pollId,"poll.status":open,
      $expr:{$and:[live.$expr,{$gt:["$poll.endsAt","$$NOW"]}]},
      ...(remove?{[path]:{$exists:true}}:{"poll.options.id":option,[path]:{$ne:option}})},
      {$inc:{"poll.revision":1},[remove?"$unset":"$set"]:{[path]:remove?1:option}},
      {projection,returnDocument:"after"});
    if (room) await notify("poll",snapshot(room));
    const result=room??await current(filter,notify);
    check(result.poll?.pollId===pollId,"Không tìm thấy bình chọn",404,"POLL_NOT_FOUND");
    check(result.poll.status===open,"Đã hết giờ",409,"POLL_ENDED");
    check(remove || result.poll.options.some(o=>o.id===option),"Sai lựa chọn",400,"INVALID_OPTION");
    res.json({data:snapshot(result,user)});
  }
  return {create,get,vote};
}
