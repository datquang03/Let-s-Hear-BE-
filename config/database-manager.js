import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import History from "../model/listeningHistory.model.js";

const route = "listening-history-v1";
const registry = () => mongoose.connection.db.collection("database_routes");
const pools = new Map();
let active = [], pending, verified;
const unavailable = () => Object.assign(new Error("Không thể kết nối đầy đủ lịch sử nghe"), {
  name:"HistoryUnavailable", httpStatus:503, apiCode:"HISTORY_UNAVAILABLE",
});

async function manifest() {
  const row=await registry().findOne({_id:route});
  if (row && (!Array.isArray(row.ids) || !row.ids.length || new Set(row.ids).size!==row.ids.length)) throw unavailable();
  return row?.ids ?? [];
}

async function open(slot) {
  const uri=process.env["MONGO_URI_"+slot]?.trim();
  if (!uri) throw unavailable();
  if (!pools.has(slot)) {
    const connection=mongoose.createConnection(uri,{autoIndex:false,autoCreate:false,
      serverSelectionTimeoutMS:5000,maxPoolSize:5,readPreference:"primary",bufferCommands:false});
    pools.set(slot,connection.asPromise().then(db=>({
      db, model:db.model(History.modelName,History.schema,History.collection.name)
    })).catch(async()=>{
      pools.delete(slot);
      await connection.destroy().catch(()=>{});
      throw unavailable();
    }));
  }
  return pools.get(slot);
}

const marker=db=>db.db.collection("database_routes");
async function verify(slot,id) {
  const {db,model}=await open(slot);
  const identity=await marker(db).findOne({_id:"history-partition"});
  if (identity?.id!==id || identity.slot!==slot) throw unavailable();
  return model;
}

// Run only from the maintenance CLI while all application writers are stopped.
export async function registerPartition(slot) {
  if (!Number.isSafeInteger(slot) || slot<2) throw Error("Invalid slot");
  const ids=await manifest();
  await Promise.all(ids.map((id,i)=>verify(i+2,id)));
  if (slot<=ids.length+1) return;
  if (slot!==ids.length+2) throw Error("Register slots in sequence");
  const {db,model}=await open(slot);
  const source=mongoose.connection;
  if (db.name===source.name && db.host===source.host && db.port===source.port)
    throw Error("Destination is the primary database");
  const meta=marker(db);
  const previous=await meta.findOne({_id:"history-partition"});
  const owner=await registry().findOneAndUpdate({_id:"history-owner"},
    {$setOnInsert:{id:randomUUID()}},{upsert:true,returnDocument:"after"});
  if (await meta.findOne({_id:"history-owner"})) throw Error("Destination cannot be a core database");
  if (previous && (previous.owner!==owner.id || previous.slot!==slot))
    throw Error("Destination already registered elsewhere");
  if (await model.collection.findOne({},{projection:{_id:1}})) throw Error("Destination history must be empty");
  await model.createIndexes();
  const identity=await meta.findOneAndUpdate({_id:"history-partition",owner:owner.id,slot},
    {$setOnInsert:{id:randomUUID()}},{upsert:true,returnDocument:"after"});
  const result=await registry().updateOne({_id:route,...(ids.length?{ids}:{ids:{$exists:false}})},
    {$set:{ids:[...ids,identity.id]}},{upsert:!ids.length});
  if (!result.matchedCount && !result.upsertedCount) throw Error("Concurrent registration");
}

export function initDatabases() {
  pending??=(async()=>{
    active=await manifest();
  })().catch(()=>{pending=undefined;throw unavailable();});
  return pending;
}

export const partitioned=()=>active.length>0;
export async function historyModels() {
  await initDatabases();
  verified??=Promise.all(active.map((id,i)=>verify(i+2,id)))
    .catch(()=>{verified=undefined;throw unavailable();});
  return [History,...await verified];
}

export async function recordListen(entry) {
  // Reject stale writers after cutover, including instances with missing config.
  const ids=await manifest();
  if (ids.length!==active.length || ids.some((id,i)=>active[i]!==id)) throw unavailable();
  const {user,song,playbackId}=entry;
  const models=await historyModels();
  const existing=await Promise.all(models.slice(0,-1).map(m=>m.exists({user,song,playbackId})));
  if (existing.some(Boolean)) return true;
  try {
    await models.at(-1).create(entry);
    return false;
  } catch (error) {
    if (error.code===11000) return true;
    throw error;
  }
}

export async function databaseStatus() {
  await initDatabases();
  return Promise.all([null,...active].map(async(id,i,all)=>{
    const info={slot:i+1,role:i===0?"core":"history",historyWriter:i===all.length-1};
    try {
      const model=i===0?History:await verify(i+1,id);
      await model.db.db.command({ping:1});
      const stats=await model.db.db.command({dbStats:1}).catch(()=>null);
      return {...info,online:true,dataBytes:stats?.dataSize??null,indexBytes:stats?.indexSize??null};
    } catch { return {...info,online:false}; }
  }));
}

export async function closePartitions() {
  await Promise.all([...pools.values()].map(async pool=>(await pool).db.destroy()));
  pools.clear();
  pending=undefined;
  verified=undefined;
  active=[];
}
