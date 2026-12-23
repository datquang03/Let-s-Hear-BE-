import {historyModels} from "../config/database-manager.js";
import Song from "../model/song.model.js";

const sum=rows=>rows.reduce((a,b)=>a+b,0);
export async function countHistory(filter) {
  return sum(await Promise.all((await historyModels()).map(m=>m.countDocuments(filter))));
}

// Merge sorted cursors without buffering every skipped page of every partition.
export async function recentHistory(filter,limit,skip=0) {
  const query=m=>m.find(filter).select("song listenedAt listenedDuration")
    .sort({listenedAt:-1,_id:-1}).lean();
  const models=await historyModels();
  if (models.length===1) return query(models[0]).skip(skip).limit(limit);
  const cursors=models.map(m=>query(m).limit(skip+limit).cursor({batchSize:Math.min(limit,200)}));
  const result=[];
  try {
    const heads=await Promise.all(cursors.map(c=>c.next()));
    while (result.length<limit) {
      let best=-1;
      for (const [i,row] of heads.entries()) {
        if (!row) continue;
        const prev=heads[best];
        if (!prev || row.listenedAt>prev.listenedAt ||
            (+row.listenedAt===+prev.listenedAt && String(row._id)>String(prev._id))) best=i;
      }
      if (best<0) break;
      if (skip>0) skip--;
      else result.push(heads[best]);
      if (result.length<limit) heads[best]=await cursors[best].next();
    }
    return result;
  } finally { await Promise.allSettled(cursors.map(c=>c.close())); }
}

// Combine per-key totals before ranking, capping plays or counting distinct users.
export async function groupedHistory(match,key) {
  const groups=new Map();
  await Promise.all((await historyModels()).map(async model=>{
    const cursor=model.aggregate([{$match:match},{$group:{_id:key,listens:{$sum:1},
      seconds:{$sum:"$listenedDuration"},last:{$max:"$listenedAt"}}}]).cursor({batchSize:500});
    for await (const row of cursor) {
      const id=JSON.stringify(row._id);
      const current=groups.get(id);
      if (!current) groups.set(id,row);
      else {
        current.listens+=row.listens;
        current.seconds+=row.seconds;
        if (row.last>current.last) current.last=row.last;
      }
    }
  }));
  return [...groups.values()];
}

export async function songCounts(ids) {
  const rows=await groupedHistory({song:{$in:ids}},"$song");
  return rows.map(row=>({_id:row._id,totalListens:row.listens}));
}

async function catalog(ids,filter,fields) {
  const rows=new Map();
  for (let i=0;i<ids.length;i+=500) {
    const songs=await Song.find({...filter,_id:{$in:ids.slice(i,i+500)}}).select(fields).lean();
    for (const song of songs) rows.set(String(song._id),song);
  }
  return rows;
}

export async function personalInsights(user,limit) {
  const rows=await groupedHistory({user},"$song");
  const songs=await catalog(rows.map(r=>r._id),{isDeleted:{$ne:true}},"genre");
  const genres=new Map(), entries=[];
  for (const row of rows) {
    const song=songs.get(String(row._id));
    if (!song) continue;
    entries.push({song,userListens:row.listens,lastListenedAt:row.last});
    if (song.genre) {
      const key=song.genre.normalize("NFC").toLocaleLowerCase("vi");
      const group=genres.get(key)??{genre:song.genre,userListens:0};
      group.userListens+=row.listens;
      genres.set(key,group);
    }
  }
  const recent=(a,b)=>b.lastListenedAt-a.lastListenedAt || String(a.song._id).localeCompare(String(b.song._id));
  const recentlyPlayed=entries.sort(recent).slice(0,limit);
  const mostPlayed=entries.sort((a,b)=>b.userListens-a.userListens || recent(a,b)).slice(0,limit);
  const cards=[...recentlyPlayed,...mostPlayed];
  const full=await catalog(cards.map(r=>r.song._id),{isDeleted:{$ne:true}},"");
  for (const row of new Set(cards)) row.song=full.get(String(row.song._id));
  const topGenres=[...genres.values()].sort((a,b)=>b.userListens-a.userListens ||
    a.genre.localeCompare(b.genre,"vi")).slice(0,limit);
  return [{recentlyPlayed:recentlyPlayed.filter(r=>r.song),mostPlayed:mostPlayed.filter(r=>r.song),topGenres}];
}

export async function combinedChart(match,boundary,genre) {
  const rows=await groupedHistory(match,{song:"$song",user:"$user",current:{$gte:["$listenedAt",boundary]}});
  const groups=new Map();
  for (const {_id:{song,current},listens} of rows) {
    const key=String(song)+current;
    const row=groups.get(key)??{song,current,listeners:0,score:0,plays:0};
    row.listeners++;
    row.plays+=listens;
    row.score+=3+Math.min(5,listens);
    groups.set(key,row);
  }
  const tracks=await catalog([...groups.values()].map(r=>r.song),{isDeleted:{$ne:true}},"genre");
  return [...groups.values()].filter(row=>{
    const track=tracks.get(String(row.song));
    return track && (!genre || track.genre?.localeCompare(genre,"vi",{sensitivity:"accent"})===0);
  }).sort((a,b)=>b.score-a.score || b.listeners-a.listeners || String(a.song).localeCompare(String(b.song)));
}

export async function combinedStats(from,to,limit,timezone) {
  const match={listenedAt:{$gte:from,$lt:to}};
  const [users,hours,tracks]=await Promise.all([
    groupedHistory(match,{date:{$dateToString:{format:"%Y-%m-%d",date:"$listenedAt",timezone}},user:"$user"}),
    groupedHistory(match,{$hour:{date:"$listenedAt",timezone}}),
    groupedHistory(match,"$song"),
  ]);
  const summary={listens:0,listenedSeconds:0,uniqueListeners:0,repeatListeners:0};
  const daily=new Map(),listeners=new Map(),genres=new Map();
  for (const {_id:{date,user},listens,seconds} of users) {
    const day=daily.get(date)??{date,listens:0,listenedSeconds:0,uniqueListeners:0};
    day.uniqueListeners++;
    for (const target of [day,summary]) {
      target.listens+=listens;
      target.listenedSeconds+=seconds;
    }
    daily.set(date,day);
    listeners.set(String(user),(listeners.get(String(user))??0)+listens);
  }
  summary.uniqueListeners=listeners.size;
  summary.repeatListeners=[...listeners.values()].filter(n=>n>=2).length;
  const songs=await catalog(tracks.map(r=>r._id),{},"title artist coverImage genre");
  const topSongs=tracks.sort((a,b)=>b.listens-a.listens || String(a._id).localeCompare(String(b._id)))
    .slice(0,limit).map(({_id,listens,seconds})=>({songId:_id,song:songs.get(String(_id))??null,listens,listenedSeconds:seconds}));
  for (const row of tracks) {
    const genre=songs.get(String(row._id))?.genre;
    if (!genre) continue;
    const group=genres.get(genre)??{genre,listens:0,listenedSeconds:0};
    group.listens+=row.listens;
    group.listenedSeconds+=row.seconds;
    genres.set(genre,group);
  }
  const topGenres=[...genres.values()].sort((a,b)=>b.listens-a.listens || (a.genre<b.genre?-1:1)).slice(0,limit);
  const hourly=hours.map(({_id,listens,seconds})=>({hour:_id,listens,listenedSeconds:seconds}));
  return [{summary:[summary],daily:[...daily.values()],hourly,topSongs,topGenres}];
}
