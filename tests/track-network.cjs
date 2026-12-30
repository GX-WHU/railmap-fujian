"use strict";
// Compare what is shown at each level with an independent endpoint graph.
// Every component has a canonical ID, the smallest part number in that component.
const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,"..");
const ctx=vm.createContext({Path2D:class{moveTo(){}lineTo(){}closePath(){}}});
ctx.window=ctx;
for(const n of ["engine","scene","geography","rail","construction"])
  vm.runInContext(fs.readFileSync(path.join(root,"web",n+".js"),"utf8"),ctx);
const {Railway,makeGeography}=vm.runInContext("({Railway,makeGeography})",ctx);
const db=ctx.GEO;
const rows=db.parts.slice(1).map(([kind,name,p],j)=>{
  assert(p.length>=4&&p.length%2===0&&p.every(Number.isFinite));
  let km=0;
  for(let i=2;i<p.length;i+=2)km+=Math.hypot((p[i]-p[i-2])*100,(p[i+1]-p[i-1])*111.2);
  assert(km>0);
  return {id:j+1,name,kind,km,ends:[p.slice(0,2).join(),p.slice(-2).join()]};
});
const live=rows.filter(t=>t.kind<=5),main=live.filter(t=>t.kind<5);
const used=new Set(db.edges.flatMap(t=>t.parts.map(Math.abs)));
const service=live.filter(t=>t.kind===5&&used.has(t.id));
function graph(tracks){
  const adj=new Map(),components=new Map(),label=new Map();
  for(const r of tracks)for(const point of r.ends){
    if(!adj.has(point))adj.set(point,[]);
    adj.get(point).push(r);
  }
  for(const t of tracks){
    if(label.has(t.id))continue;
    const id=t.id,group=[],todo=[t];
    components.set(id,group);
    while(todo.length){
      const r=todo.pop();
      if(label.has(r.id))continue;
      group.push(r);label.set(r.id,id);
      for(const q of r.ends)for(const a of adj.get(q))if(!label.has(a.id))todo.push(a);
    }
  }
  return {label,components,adj};
}
const full=graph(live),before=graph(main),sum=group=>group.reduce((s,t)=>s+t.km,0);
const samples=["2026-11-22","2026-12-25","2026-12-27","2027-01-01"];
let geo,total=0,turns=0,offsets=0;
const approach=[["日期","车次","行程编号","停车站","到达路径","出发路径","停站秒","两轨迹端点相距约米"]];
for(const day of samples){
  const packet=JSON.parse(fs.readFileSync(path.join(root,"open-data",day,"replay.json")));
  const rail=new Railway(packet.rail);
  geo=makeGeography(db,rail,{labels:[]});
  for(const tr of rail.trains){
    let prev;
    for(const s of tr.sections){
      if(s.at)continue;
      total++;
      if(prev){
        assert.equal(prev.dest,s.n);
        const end=(v,last)=>v.edge.pts[v.reverse===last?v.edge.railStart:v.edge.railEnd];
        const a=end(prev,true),b=end(s,false),d=Math.hypot(a[0]-b[0],a[1]-b[1])*1000;
        if(d>0){
          assert(s.a>prev.b&&tr.stops.some(([n,x,y])=>n===s.n&&prev.b===x&&s.a===y),
            "Change of track without station dwell "+tr.id+" "+s.n+" "+d);
          turns++;
          if(d>50&&s.a>=0&&prev.b<86400)approach.push([day,tr.name,tr.id,s.n,prev.edgeId,s.edgeId,s.a-prev.b,d.toFixed(2)]);
        }
      }
      prev=s;
    }
  }
}
for(const edge of geo.edges){
  offsets+=Number(edge.railStart>0)+Number(edge.railEnd+1<edge.pts.length);
  for(const i of edge.data.parts)assert.equal(geo.tracks[Math.abs(i)-1].detail,0);
}
const levels=[0,1,2].map(level=>{
  const keep=live.filter(p=>geo.tracks[p.id-1].detail<=level),g=graph(keep);
  // Retained pieces of a connected railway must remain connected, even
  // when sidings are hidden. They also must not merge formerly separate groups.
  const split=new Map(),merge=new Map();
  for(const t of keep){
    const a=full.label.get(t.id),b=g.label.get(t.id);
    if(!split.has(a))split.set(a,b);
    if(!merge.has(b))merge.set(b,a);
    assert.equal(split.get(a),b,"lost connection at "+t.id);
    assert.equal(merge.get(b),a,"spurious connection at "+t.id);
  }
  console.log("Layer",level,"parts",keep.length,"retained service",keep.length-main.length,
              "components",g.components.size);
  return g;
});
const groupId=name=>full.label.get(live.find(r=>r.name===name).id);
const national=groupId("杭深线"),metro=groupId("滨海快线");
assert.notEqual(national,metro);
const names=[...new Set(live.map(r=>r.name).filter(Boolean))].sort();
const lines=[["地图名称","在用标签轨段","其中站线和专用线","关闭站线后仍显示","被客运区间引用","同名连通组","同名端部","其中与异名或无名轨道相接","所属网络","同名轨迹累计约公里（含并行股道）"]];
for(const name of names){
  const group=live.filter(r=>r.name===name),local=graph(group);
  const ends=[...local.adj.keys()].filter(p=>local.adj.get(p).length===1);
  for(const r of group)assert.equal(full.label.get(r.id),name==="滨海快线"?metro:national,name);
  lines.push([name,group.length,group.filter(t=>t.kind===5).length,
    group.filter(t=>levels[0].label.has(t.id)).length,group.filter(t=>used.has(t.id)).length,
    local.components.size,ends.length,ends.filter(p=>full.adj.get(p).length>1).length,
    name==="滨海快线"?"滨海快线":"国铁及相连线路",sum(group).toFixed(3)]);
}
const trunk=new Set([...full.components.get(national),...full.components.get(metro)]);
const nearby=Array.from(trunk,p=>db.parts[p.id][2]);
const all=graph(rows);
const islands=[["组号","附近站点（仅定位）","代表端点经度","代表端点纬度","轨段数","站线和专用线段数","轨迹累计约公里","客运引用段数","最近端部距两大网轨道约米","计入原图旧线及在建后与两大网共组","轨段编号"]];
function endDistance(points){
  let d2=Infinity;
  for(const q of points){
    const [x,y]=q.split(",").map(Number);
    for(const p of nearby)for(let i=2;i<p.length;i+=2){
      const u=(p[i-2]-x)*100000,v=(p[i-1]-y)*111200;
      const dx=(p[i]-p[i-2])*100000,dy=(p[i+1]-p[i-1])*111200;
      const f=Math.min(1,Math.max(0,-(u*dx+v*dy)/(dx*dx+dy*dy||1)));
      d2=Math.min(d2,(u+dx*f)**2+(v+dy*f)**2);
    }
  }
  return Math.sqrt(d2).toFixed(1);
}
for(const [id,group] of [...full.components].sort((a,b)=>sum(b[1])-sum(a[1]))){
  if(id===national||id===metro)continue;
  const [x,y]=group[0].ends[0].split(",").map(Number);
  const d=([u,v])=>Math.hypot((u-x)*100,(v-y)*111.2);
  const site=Object.keys(db.sites).sort((a,b)=>d(db.nodes[a])-d(db.nodes[b]))[0];
  assert(group.every(p=>!p.name&&!used.has(p.id)));
  const tips=Array.from(graph(group).adj).filter(([,refs])=>refs.length===1).map(([p])=>p);
  const join=[national,metro].some(j=>all.label.get(j)===all.label.get(id));
  islands.push([id,site,x,y,group.length,group.filter(r=>r.kind===5).length,sum(group).toFixed(3),0,
    tips.length?endDistance(tips):"闭合",join?"是":"否",
    group.map(t=>t.id).sort((a,b)=>a-b).join(" ")]);
}
function csv(name,data){
  const file=path.join(root,"docs",name+".csv");
  const text="\ufeff"+data.map(r=>r.join(",")+"\r\n").join("");
  if(process.argv.includes("--export"))fs.writeFileSync(file,text);
  else assert.equal(fs.readFileSync(file,"utf8"),text,name);
}
assert.equal(names.length,63);
assert.equal(geo.edges.length,286);
const corrupt=structuredClone(db);
corrupt.edges[0].parts[1]*=-1;
assert.throws(()=>makeGeography(corrupt,{trains:[],stations:[]},{labels:[]}),/轨道未衔接/);
csv("逐线连通核验",lines);csv("独立轨道组",islands);csv("同站到发轨迹复核",approach);
console.log({base:rows.length,active:live.length,main:main.length,used:used.size, before:before.components.size,
  full:full.components.size,groups:full.components.get(national).length,binhai:full.components.get(metro).length,
  islands:islands.length-1,sidings:service.length,km:sum(service),total,turns,over50:approach.length-1,offsets});
