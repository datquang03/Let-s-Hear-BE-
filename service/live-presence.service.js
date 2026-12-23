import { setTimeout as delay } from "node:timers/promises";
import { Presence } from "../model/live-room.model.js";
import { Room } from "../model/v3.model.js";
import { check } from "../routes/social-utils.js";

export const states = ["connected","muted","paused","playing"];
export const leaseMs = 65000;
const missing = "Không tìm thấy phòng";

function aggregate(members, leases) {
  return members.map(userId=>{
    let state="unknown", expiresAt=null;
    for (const entry of leases) {
      if (entry.user!==userId) continue;
      if (states.indexOf(entry.state)>states.indexOf(state) ||
          (entry.state===state && entry.until>expiresAt)) {
        state=entry.state;
        expiresAt=entry.until;
      }
    }
    return {userId,state,expiresAt};
  });
}

function statusKey(rows) {
  return rows.map(r=>r.userId+":"+r.state).join(",");
}

// serial guards all writes, revision changes only on a visible transition.
export async function presenceSnapshot(roomId, change, notify) {
  for (let attempt=0; attempt<32; attempt++) {
    if (attempt) await delay(Math.min(25,attempt*2));
    const old = await Presence.findById(roomId).lean();
    const room = await Room.findOne({_id:roomId,closing:null,expires:{$gt:new Date()}}).select("members expires").lean();
    if (!room) {
      if (old) await Presence.deleteOne({_id:roomId});
      check(!change?.user,missing,404);
      return null;
    }
    const members = room.members.map(String);
    const now = Date.now();
    if (change?.user) check(members.includes(change.user),missing,404);
    const prior = old?.leases ?? [];
    const leases = prior.filter(entry=>{
      if (entry.until<=now || !members.includes(entry.user)) return false;
      if (change?.removeKey) return entry.key!==change.removeKey;
      if (change?.removeUser) return entry.user!==change.removeUser;
      return !(change?.tab && entry.user===change.user && entry.key===change.key && entry.tab===change.tab);
    });
    if (change?.state) {
      check(leases.filter(x=>x.user===change.user).length<10,"Quá nhiều phiên nghe",429,"PRESENCE_TAB_LIMIT");
      const until = new Date(Math.min(now+leaseMs,change.authExpiry,room.expires.getTime()));
      check(until>now,"Phiên đã hết hạn",401);
      leases.push({user:change.user,tab:change.tab,key:change.key,state:change.state,until});
    }
    const rows=aggregate(members,leases);
    const previousMembers=old?.members ?? members;
    const changed=statusKey(rows)!==statusKey(aggregate(previousMembers,prior)) ||
      (!!change?.state && statusKey(rows)!==statusKey(aggregate(previousMembers,prior.filter(e=>e.until>now))));
    const revision=changed ? Math.max(now,(old?.revision ?? 0)+1) : old?.revision ?? 0;
    const snapshot={roomId:String(roomId),revision,serverTime:now,members:rows};
    if (!changed && !change?.state && prior.length===leases.length) return snapshot;
    const due=leases.length ? new Date(Math.min(...leases.map(e=>e.until.getTime()))) : null;
    const record={leases,members,revision,due,expires:room.expires,serial:(old?.serial ?? 0)+1};
    if (old) {
      const result=await Presence.updateOne({_id:roomId,serial:old.serial},{$set:record});
      if (!result.matchedCount) continue;
    } else {
      try { await Presence.create({_id:roomId,...record}); }
      catch (err) { if (err.code===11000) continue; throw err; }
    }
    if (change?.state && !await Room.exists({_id:roomId,members:change.user,closing:null,expires:{$gt:new Date()}})) {
      await presenceSnapshot(roomId,{removeUser:change.user},notify);
      check(false,missing,404);
    }
    if (changed) await notify(snapshot);
    return snapshot;
  }
  check(false,"Trạng thái phòng đang thay đổi",409,"PRESENCE_BUSY");
}

export async function clearSessionPresence(key,notify) {
  const rooms=await Presence.distinct("_id",{"leases.key":key});
  await Promise.all(rooms.map(roomId=>presenceSnapshot(roomId,{removeKey:key},notify)));
}

export async function sweepPresence(notify) {
  const expired=await Presence.find({due:{$type:"date",$lte:new Date()}}).sort({due:1}).limit(50).select("_id").lean();
  for (const room of expired) await presenceSnapshot(room._id,null,notify);
}
