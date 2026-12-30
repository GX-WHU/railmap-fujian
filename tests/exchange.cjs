"use strict";
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const zlib=require("node:zlib");
const exchange=require("../web/exchange.js"),coords=require("../web/stop-coords.js");
const {prepare}=require("../tools/export_open.cjs");

function parse(text){
  const records=[];
  let cell="",quoted=false,cells=[];
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(c==='"'){
      if(quoted&&text[i+1]==='"'){cell+='"';i++;}
      else quoted=!quoted;
    }else if(!quoted&&c===","){cells.push(cell);cell="";}
    else if(!quoted&&c==="\r"){
      assert.equal(text[++i],"\n");
      cells.push(cell);records.push(cells);cells=[];cell="";
    }else cell+=c;
  }
  assert(!quoted&&!cells.length&&!cell);
  const keys=records.shift();
  assert.equal(keys.length,new Set(keys).size);
  return records.map(values=>{
    assert.equal(values.length,keys.length);
    return Object.fromEntries(keys.map((k,i)=>[k,values[i]]));
  });
}

// 逐项校验中央目录、文件偏移、CRC 和实际表格内容，不依赖导出器内部函数。
function unzip(bytes){
  const input=Buffer.from(bytes),files={};
  const u16=i=>input.readUInt16LE(i),u32=i=>input.readUInt32LE(i);
  const end=input.lastIndexOf(Buffer.from("504b0506","hex"));
  assert.equal(end+22+u16(end+20),input.length);
  assert.equal(u16(end+10),6);
  let pos=u32(end+16);
  assert.equal(pos+u32(end+12),end);
  for(let i=0;i<6;i++){
    assert.equal(u32(pos),0x02014b50);
    const local=u32(pos+42),n=u16(pos+28),size=u32(pos+24);
    const name=input.toString("utf8",pos+46,pos+46+n);
    assert.equal(u32(local),0x04034b50);
    assert.equal(u16(local+8),0);
    assert.equal(u32(local+18),size);
    assert.equal(u32(local+22),size);
    assert.equal(input.toString("utf8",local+30,local+30+n),name);
    const start=local+30+n+u16(local+28);
    const data=input.subarray(start,start+size);
    assert.equal(u32(pos+16),u32(local+14));
    if(zlib.crc32)assert.equal(zlib.crc32(data),u32(local+14));
    assert(!files[name]);
    files[name]=parse(data.toString("utf8"));
    pos+=46+n+u16(pos+30)+u16(pos+32);
  }
  assert.equal(pos,end);
  return files;
}

function checkFeed(rail,bytes){
  const files=unzip(bytes);
  const keyed=(file,key)=>{
    const rows=files[file+".txt"];
    const index=new Map(rows.map(r=>[r[key],r]));
    assert.equal(index.size,rows.length);
    return index;
  };
  const stops=keyed("stops","stop_id"),trips=keyed("trips","trip_id"),routes=keyed("routes","route_id"),
    services=keyed("calendar_dates","service_id"),agencies=keyed("agency","agency_id");
  assert.equal(agencies.size,1);
  for(const r of agencies.values())assert.equal(r.agency_timezone,"Asia/Shanghai");
  for(const stop of stops.values())assert.deepEqual([+stop.stop_lon,+stop.stop_lat],coords[stop.stop_name]);
  assert.equal(trips.size,rail.trains.length);
  let index=0;
  for(const tr of rail.trains){
    const trip=trips.get(tr.id),service=services.get(trip.service_id),route=routes.get(trip.route_id);
    assert.equal(service.date,tr.day.replaceAll("-",""));
    assert.equal(service.exception_type,"1");
    assert.equal(trip.trip_short_name,tr.name);
    assert.equal(trip.trip_headsign,tr.end);
    assert.equal(route.route_type,"2");
    assert.equal(route.agency_id,"CR");
    assert.equal(route.route_short_name,tr.name);
    assert.equal(route.route_long_name,tr.start+"—"+tr.end);
    const shift=(Date.parse(rail.data.date)-Date.parse(tr.day))/1000;
    const seconds=text=>text.split(":").reduce((v,n)=>60*v+Number(n),0);
    let last=-1,previous;
    for(const [k,[name,a,b]] of tr.stops.entries()){
      const row=files["stop_times.txt"][index++];
      assert.equal(row.trip_id,tr.id);
      assert.equal(+row.stop_sequence,k+1);
      assert.equal(stops.get(row.stop_id).stop_name,name);
      assert.equal(seconds(row.arrival_time),(a??b)+shift);
      assert.equal(seconds(row.departure_time),(b??a)+shift);
      assert.equal(row.drop_off_type,k===0?"1":"0");
      assert.equal(row.pickup_type,k===tr.stops.length-1?"1":"0");
      assert(/^\d\d:[0-5]\d:[0-5]\d$/.test(row.arrival_time));
      assert(/^\d\d:[0-5]\d:[0-5]\d$/.test(row.departure_time));
      assert(last<seconds(row.arrival_time)&&seconds(row.arrival_time)<=seconds(row.departure_time));
      // 排查坐标错位、同名异址等造成的不合理站间速度。
      const [lon,lat]=coords[name];
      if(previous){
        const [x,y]=previous,km=111*Math.hypot((x-lon)*Math.cos((y+lat)*Math.PI/360),y-lat);
        assert(km*3600/(seconds(row.arrival_time)-last)<360,tr.id+" "+name+" 站间速度异常");
      }
      previous=[lon,lat];
      last=seconds(row.departure_time);
    }
  }
  assert.equal(index,files["stop_times.txt"].length);
  assert(files["stop_times.txt"].some(x=>+x.arrival_time.slice(0,2)>=48));
  return [trips.size,stops.size,index];
}

const sandbox=vm.createContext({
  TextEncoder,Path2D:class{moveTo(){}lineTo(){}closePath(){}},
  document:{documentElement:{dataset:{theme:"light"}}}
});
sandbox.window=sandbox;
function script(name){
  const file=path.resolve(__dirname,"../web/"+name+".js");
  vm.runInContext(readFileSync(file,"utf8"),sandbox,{filename:file});
}
for(const file of ["engine","scene","geography","rail","construction","yard-layouts","platform-ui","passages","snapshot","stop-coords","exchange"])
  script(file);
const {GEO,Snapshot,PassagePlan,Railway,makeGeography,PlatformPlan,RailExchange}=vm.runInContext(
  "({GEO,Snapshot,PassagePlan,Railway,makeGeography,PlatformPlan,RailExchange})",sandbox);

function checkMap(geojson,geometry,rail,plan){
  const doc=JSON.parse(geojson),all=doc.features;
  assert.equal(doc.type,"FeatureCollection");assert.equal(doc.date,rail.data.date);
  assert.equal(new Set(all.map(f=>f.id)).size,all.length);
  const byType=type=>all.filter(f=>f.geometry.type===type);
  const nodes=byType("Point"),paths=byType("LineString"),tracks=byType("MultiLineString");
  const lines=paths.filter(f=>f.properties.kind==="edge"),works=paths.filter(f=>f.properties.kind==="construction");
  assert.deepEqual([nodes.length,lines.length,tracks.length,works.length,all.length],[368,286,96,6,756]);
  const sources=new Map(sandbox.RAIL_WORKS.map(w=>[w.id,w]));
  assert.equal(sources.size,works.length);
  for(const {id,geometry:{coordinates:pts},properties:p} of works){
    const way=sources.get(p.osmId);
    assert.equal(id,"construction:"+way.id);
    assert.equal(p.status,"在建");assert.equal(p.style,6);
    assert.equal(p.name,way.name);assert.equal(p.source,"https://www.openstreetmap.org/way/"+way.id);
    assert(!("parts" in p||"forward" in p||"reverse" in p));
    assert.deepEqual(pts.flat(),[...way.coords]);
    if(way.join){
      const track=GEO.parts[way.join][2];
      assert(track.some((x,i)=>i%2===0&&x===pts[0][0]&&track[i+1]===pts[0][1]));
    }
    assert(pts.length>=2&&pts.every(([x,y])=>x>114&&x<122&&y>22&&y<30));
  }
  for(const {geometry:{coordinates:xy},properties:p} of nodes){
    assert.deepEqual(xy,[...GEO.nodes[p.name]]);
    assert.equal(p.calls,rail.byStation[p.name]?.calls.length??null);
    if(p.code){
      assert.deepEqual(xy,coords[p.name]);
      for(const [key,kind] of [["passes","inside"],["bypasses","outside"],["near","near"]])
        assert.equal(p[key],plan.stations[p.name].passages.filter(r=>r.kind===kind).length);
    }else assert.equal(p.passes,null);
  }
  const ids=new Set();
  for(const {geometry:{coordinates:paths},properties:p} of tracks){
    assert.equal(paths.length,p.parts.length);
    for(const [i,pts] of paths.entries()){
      const part=p.parts[i],[style,name,raw]=GEO.parts[part];
      ids.add(part);
      assert.equal(p.style,style);assert.equal(p.name,name);
      assert(pts.length>=2);assert.deepEqual(pts.flat(),[...raw]);
      assert(pts.every(([x,y])=>x>114&&x<122&&y>22&&y<30));
    }
  }
  assert.equal(ids.size,GEO.parts.length-1);
  const counts=GEO.edges.map(()=>[0,0]);
  for(const tr of rail.trains)for(const s of tr.sections)
    if(!s.at&&s.b>0&&s.a<86400)counts[s.edge.i][s.reverse?1:0]++;
  for(const [i,{geometry:{coordinates:pts},properties:p}] of lines.entries()){
    assert.deepEqual([p.forward,p.reverse],[...counts[i]]);
    const route=geometry.edges[i];
    assert.deepEqual(p.parts,[...route.data.parts]);
    // 原始站心只是标注。导出折线必须从第一段轨道起，至最后一段轨道止。
    const end=(part,first)=>{
      const raw=GEO.parts[Math.abs(part)][2];
      return [...((part>0)===first?raw.slice(0,2):raw.slice(-2))];
    };
    assert.deepEqual(pts[0],end(p.parts[0],true));
    assert.deepEqual(pts.at(-1),end(p.parts.at(-1),false));
    assert.equal(pts.length,route.railEnd-route.railStart+1);
    let meters=0;
    for(const [j,[x,y]] of pts.entries()){
      const [u,v]=route.pts[route.railStart+j];
      assert(Math.hypot((x-118.22)*100-u,(25.92-y)*111.2-v)<1e-6);
      if(j)meters+=Math.hypot((x-pts[j-1][0])*100000,(y-pts[j-1][1])*111200);
    }
    // 区段公里数由量化前的轨道计算，五位小数坐标会引入米级误差。
    assert(Math.abs(meters-p.meters)<5,"折线长度异常 "+i);
  }
}

function checkCSV(csv,rail,plan,expected){
  assert.equal(csv[0],"\ufeff");
  const date=rail.data.date,midnight=Date.parse(date+"T00:00:00+08:00");
  const rows=parse(csv.slice(1));
  const kinds=["站内通过","站外绕行","附近待核"];
  const counts=kinds.map(kind=>rows.filter(row=>row.类型===kind).length);
  assert.deepEqual([plan.records.length,...counts],expected);
  assert.equal(rows.length,expected.reduce((a,b)=>a+b));
  const events=[...plan.records,...Object.values(plan.stations).flatMap(st=>st.passages||[])];
  events.sort((a,b)=>(a.time??a.t)-(b.time??b.t)||a.tr.key-b.tr.key);
  assert.equal(events.length,rows.length);
  const stamp=(text,t)=>{
    if(t==null)return assert.equal(text,"");
    assert(text.endsWith("+08:00"));
    assert.equal(Date.parse(text),midnight+1000*Math.floor(t));
  };
  for(const [i,r] of rows.entries()){
    const c=events[i];
    assert.equal(r.展示日期,date);assert.equal(r.行程ID,c.tr.id);assert.equal(r.始发日期,c.tr.day);
    assert.equal(r.车站,c.name);assert.equal(r.全程车次,c.tr.name);
    if(c.kind){
      assert.equal(r.类型,PassagePlan.kindLabel[c.kind]);assert.equal(r.通过车次,c.code);
      assert.equal(r.站台面+r.模拟通道+r.计划到达+r.计划开车+r.占用开始+r.占用结束+r.对应股道,"");
      assert.equal(r.邻近线路,c.line);assert.equal(+r.轨道片段,c.part);
      stamp(r.推算通过,c.t);
      continue;
    }
    assert.equal(+r.全程站序,c.k+1);assert.equal(r.类型,PlatformPlan.timeLabel(c));
    assert.equal(r.到达车次,c.a==null?"":c.inbound);assert.equal(r.开车车次,c.b==null?"":c.code);
    stamp(r.计划到达,c.a);stamp(r.计划开车,c.b);assert.equal(r.推算通过,"");
    if(c.level==="model"){
      assert.equal(r.模拟通道,c.face);
      assert.equal(r.站台面+r.占用开始+r.占用结束+r.对应股道+r.站台参考链接,"");
    }else{
      assert.equal(r.站台面,c.face);assert.equal(r.站台参考链接,c.ref[0].source);
      assert.equal(r.站台依据,PlatformPlan.label(c));
      const track=plan.stations[c.name].layout.physical.find(p=>p.face===c.face)?.track;
      assert.equal(r.对应股道,String(track??""));
      stamp(r.占用开始,c.from);stamp(r.占用结束,c.until);
    }
  }
  return rows.length;
}

for(const [day,size,events] of [
  ["2026-11-22",[630,653,8947],[4106,3714,105,5]],
  ["2026-12-25",[605,645,8664],[4051,3480,107,5]],
  ["2027-01-01",[640,684,9055],[4079,3700,106,5]]
]){
  script("data-"+day);script("platform-"+day);
  const rail=new Railway(sandbox.RAIL),plan=new PlatformPlan(rail,sandbox.PLATFORMS);
  const geometry=makeGeography(GEO,rail,{labels:[]});
  PassagePlan.attach(plan,geometry,rail);
  const feed=RailExchange.gtfs(rail),csv=RailExchange.csv(rail,plan),geojson=RailExchange.geojson(rail,GEO,plan);
  assert.deepEqual(checkFeed(rail,feed),size);
  const main=unzip(exchange.gtfs(rail,undefined,{onlyCalls:true}));
  assert.equal(main["trips.txt"].length,rail.trains.filter(t=>!t.pass).length);
  for(const row of main["trips.txt"])assert(!rail.byId.get(row.trip_id).pass);
  assert.throws(()=>exchange.gtfs(rail,{...coords,福州:null}),/福州/);
  assert.throws(()=>exchange.gtfs(rail,{...coords,福州:[26,119]}),/福州/);
  assert.throws(()=>exchange.csv(rail,{...plan,date:"2000-01-01"}),/不匹配/);
  checkMap(geojson,geometry,rail,plan);
  const n=checkCSV(csv,rail,plan,events);
  const read=name=>readFileSync(path.join(__dirname,"..","open-data",day,name));
  const backup=read("replay.json"),packet=JSON.parse(backup);
  assert.equal(packet.rail.date,day);
  assert.equal(packet.platforms.date,day);
  assert(packet.rail.trains.every(t=>!("sections" in t)&&!("calls" in t)&&!("key" in t)));
  assert.equal(JSON.stringify(Snapshot.pack(rail,sandbox.PLATFORMS,packet.updated)),String(backup));
  const files=prepare(packet);
  assert.equal(JSON.stringify(packet),String(backup));
  for(const [name,bytes] of Object.entries({"gtfs.zip":feed,"network.geojson":geojson,"platforms.csv":csv,"replay.json":backup})){
    assert(read(name).equals(Buffer.from(bytes)),name+" 浏览器与磁盘不符");
    assert(files[name].equals(Buffer.from(bytes)),name+" Node 再导出不符");
  }
  if(day==="2027-01-01"){
    const broken={...GEO,edges:GEO.edges.slice()};
    const bad=GEO.edges.findIndex(e=>e.parts.length>1);
    const parts=[...GEO.edges[bad].parts];
    parts[1]*=-1;
    broken.edges[bad]={...GEO.edges[bad],parts};
    assert.throws(()=>RailExchange.geojson(rail,broken,plan),/轨道片段不连续/);
    const way=sandbox.RAIL_WORKS[0];
    assert.throws(()=>RailExchange.geojson(rail,GEO,plan,[way,way]),/在建铁路编号/);
    assert.throws(()=>RailExchange.geojson(rail,GEO,plan,[{...way,coords:[0,0,119,26]}]),/轨道片段坐标/);
    const first=plan.records[0];
    first.reason='=1+2,"测试"\r\n下一行';
    assert(parse(exchange.csv(rail,plan).slice(1)).some(r=>r.备注==="'"+first.reason));
    const start=rail.trains[0].stops[0];
    start[2]=rail.trains[0].stops[1][1]+1;
    assert.throws(()=>exchange.gtfs(rail),/时序错误/);
  }
  console.log(day,"GTFS 行程 / 车站 / 站次",size.join(" / "),"CSV",n,"GeoJSON 与备份一致");
}
