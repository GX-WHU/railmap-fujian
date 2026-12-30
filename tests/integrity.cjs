"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
const ROOT=path.resolve(__dirname,"..");
const file=f=>fs.readFileSync(path.join(ROOT,f),"utf8");
const e={Path2D:class{moveTo(){}lineTo(){}closePath(){}},window:{},document:{documentElement:{dataset:{theme:"light"}}}};
vm.createContext(e);
for(const f of ["engine","scene","geography","rail","yard-layouts","platform-ui"])vm.runInContext(file("web/"+f+".js"),e);
const {Railway,PlatformPlan,makeGeography,geoPosition,TYPES}=vm.runInContext("({Railway,PlatformPlan,makeGeography,geoPosition,TYPES})",e);
const geo=e.window.GEO;
assert.equal(Object.keys(geo.sites).length,357);
assert.equal(Object.values(geo.sites).filter(s=>s[1]).length,97);
assert.equal(new Set(Object.values(geo.sites).map(s=>s[0]).filter(Boolean)).size,9);
const nearbyPasses=vm.runInContext("nearbyPasses",e);
let calls=0,legs=0;
for(const edge of geo.edges){
  let last;
  for(const k of edge.parts){
    const xy=geo.parts[Math.abs(k)][2],start=k>0?xy.slice(0,2):xy.slice(-2);
    if(last)assert.deepEqual(last,start,edge.a+" - "+edge.b);
    last=k>0?xy.slice(-2):xy.slice(0,2);
  }
}
for(const [day,n,stops,arrivals,departures] of [["2026-11-22",618,4106,3753,3748],["2026-12-25",603,4051,3709,3700],["2027-01-01",634,4079,3719,3715]]){
  for(const f of ["data","platform"])vm.runInContext(file("web/"+f+"-"+day+".js"),e);
  const rail=new Railway(e.window.RAIL),plan=new PlatformPlan(rail,e.window.PLATFORMS);
  const geometry=makeGeography(geo,rail,{labels:[]});
  const raw=JSON.parse(file("data/"+day+"/timetable.json"));
  const zero=Date.parse(day+"T00:00:00+08:00");
  const sec=iso=>iso==null?null:(Date.parse(iso)-zero)/1000;
  assert.equal(rail.data.date,day);
  assert.equal(raw.trains.length,n);
  assert.equal(rail.byId.size,n+rail.data.through);
  assert.equal(rail.events.filter(v=>v.kind==="arr").length,arrivals);
  assert.equal(rail.events.length,arrivals+departures);
  assert.equal(rail.bins.reduce((a,b)=>a+b,0),rail.events.length);
  assert.equal(plan.records.length,stops);
  assert.equal(rail.stations.filter(n=>rail.byStation[n].calls.length).length,79);
  for(const t of raw.trains){
    const tr=rail.byId.get(t.id);
    assert.equal(tr.stops.length,t.stops.length);
    assert.equal(tr.name,t.codes.join("/"));
    assert.equal(tr.day,t.service_date);
    for(const [k,v] of t.stops.entries()){
      const [s,a,b,inScope]=tr.stops[k];
      assert.equal(s,v.station);assert.equal(a,sec(v.arrive));assert.equal(b,sec(v.depart));assert.equal(!!inScope,v.in_scope);
      if(!inScope)continue;
      calls++;
      const entry=plan.get(tr,k);
      assert.equal(entry.name,s);
      for(const tm of [a,b]){
        if(tm==null||tm<0||tm>=86400)continue;
        const p=rail.locate(tr,tm);
        assert(p,tr.name+" "+s+" @"+tm);
        const pos=geoPosition(geometry.nodes,p),q=geometry.nodes[s];
        assert(Math.hypot(pos[0]-q[0],pos[1]-q[1])<.001,tr.name+" "+s);
      }
    }
  }
  for(const tr of rail.trains){
    let cursor=tr.from;
    for(const s of tr.sections){
      assert.equal(s.a,cursor);cursor=s.b;
      if(s.at)continue;
      assert(s.b>s.a);
      const edge=s.edge;
      assert(edge.data.km*3600/(s.b-s.a)<355,tr.name+" "+s.n+"–"+s.dest);
      assert(Math.abs(edge.length-edge.data.km)<1.1,tr.name+" "+s.n+"–"+s.dest);
      for(const id of edge.data.parts)assert(geo.parts[Math.abs(id)][0]<6);
      for(const f of [0,.25,.5,.75,1])assert(geoPosition(geometry.nodes,{s,f}).every(Number.isFinite));
      legs++;
    }
    assert.equal(cursor,tr.to);
  }
  let passCount=0;
  for(const name of rail.stations){
    if(/^(旧|在建|滨海快线)/.test(geo.sites[name][3]))continue;
    const list=nearbyPasses(geometry,rail,name);
    const [x,y]=geometry.nodes[name];
    for(const {tr,t,s} of list){
      assert(t>=0&&t<86400&&!tr.pass&&!s.at&&name!==s.n&&name!==s.dest);
      const p=rail.locate(tr,t);
      assert(p.s===s);
      const [a,b]=geoPosition(geometry.nodes,p);
      assert(Math.hypot(a-x,b-y)<.1501);
      passCount++;
    }
    if(name==="福清西")assert(list.length>10);
  }
  console.log("nearby estimates",passCount);
  const opts={through:true,types:new Set(TYPES.map(x=>x.key))};
  const diff=new Int16Array(86401);
  for(const tr of rail.trains){
    diff[Math.max(0,tr.from)]++;
    diff[Math.min(86400,tr.to+Number(!!tr.sections.at(-1).at))]--;
  }
  let cnt=0,peak=0;
  for(let t=0;t<86400;t++){
    cnt+=diff[t];
    const active=rail.active(t,opts);
    assert.equal(active.length,cnt,day+" "+t);
    peak=Math.max(peak,cnt);
  }
  if(day==="2027-01-01"){
    const tr=rail.byCode.get("K4455")[0];
    assert.equal(rail.locate(tr,0).s.n,"漳州");
    assert(rail.byCode.has("K6527")&&rail.byCode.has("G59"));
    assert.equal(rail.byStation.福州.calls.length,315);
    assert.equal(rail.byStation.厦门北.calls.length,368);
  }
  console.log(day,n,stops,arrivals,departures,"max active",peak);
}
console.log({calls,legs,tracks:geo.parts.length-1,seconds:259200});

