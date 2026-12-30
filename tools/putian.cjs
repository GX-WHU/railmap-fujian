"use strict";
// Independent cross-check of the published Putian graphics, schedule and evidence.
// Both outputs are optional companions. No network or browser is needed.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const root=path.join(__dirname,".."),read=f=>fs.readFileSync(path.join(root,f),"utf8");
const json=f=>JSON.parse(read(f));
const ctx={Path2D:class{moveTo(){} lineTo(){} closePath(){}}};
ctx.window=ctx;vm.createContext(ctx);
const run=s=>vm.runInContext(s,ctx),load=f=>run(read("web/"+f+".js"));
for(const f of ["engine","scene","geography","rail","yard-layouts","platform-ui","passages","yard-motion"])load(f);
const {Railway,PlatformPlan,PassagePlan,YardMotion,makeGeography,trackLines,hms,hhmm}=run(
  "({Railway,PlatformPlan,PassagePlan,YardMotion,makeGeography,trackLines,hms,hhmm})");
const site=ctx.GEO.sites.莆田,layout=ctx.YARD_LAYOUTS.莆田;
assert.equal(site[1],"PTS");
assert.equal(site[5],1879551033);
const pts=json("sources/yard-osm.json").stations.莆田;
assert.deepEqual(pts.platforms.map(p=>p.faces),[[1],[2,3],[4,5],[6,7],[8,9],[10]]);
assert.equal(pts.tracks.length,20);
assert.deepEqual(pts.tracks.filter(r=>r.service==="yard").map(r=>r.id),Array.from(layout.storage.ways));
assert.deepEqual(Array.from(layout.rows,r=>r.face||(r.main?"M":"T")),
  ["1","T","2","3","M","M","4","5","T","T","6","7","M","M","8","9","10"]);
const reference=json("sources/platform-crh.json").莆田.rows;
assert.equal(reference.length,294);
const labels={compass:"车次罗盘",panorama:"铁路全景",railgo:"RailGo 补录",gtfs:"GTFS"};
const table=[["回放日","行程ID","行程车次","到达或通过车号","开出车号","性质","始发站","终到站","上一站","下一站",
 "计划到达","计划开出","推算通过","站场推算","进出或通过区间线路推算","参考站台面号","面号依据","匹配说明","计划来源","区间票表旁证","到达旁证地址","开出旁证地址","GTFS分歧","行程始发日","站台来源"]];
const packs={};
for(const [day,expected] of [["2026-11-22",[299,296,296,285,1,13,30,20]],["2026-12-25",[297,295,294,287,0,10,19,20]],["2027-01-01",[298,295,296,170,91,37,24,25]]]){
  const base="data/"+day+"/";
  const raw=json(base+"timetable.json").trains;
  const local=new Map();
  for(const t of raw)t.stops.forEach((s,i)=>{
    if(s.station==="莆田"&&s.in_scope)local.set(t.id+"|"+i,s);
  });
  const conflicts=new Map();
  for(const d of json(base+"differences.json")){
    const a=d.calls.find(r=>r[0]==="莆田"),b=d.alternate.find(r=>r[0]==="莆田");
    if(a&&JSON.stringify(a)!==JSON.stringify(b))conflicts.set(d.id,b?"GTFS "+hhmm(b[1]*60)+"–"+hhmm(b[2]*60):"GTFS 无本站停站");
  }
  load("data-"+day);load("platform-"+day);
  const rail=new Railway(ctx.RAIL),plan=new PlatformPlan(rail,ctx.PLATFORMS),geo=makeGeography(ctx.GEO,rail,{labels:[]});
  PassagePlan.attach(plan,geo,rail);
  const st=plan.stations.莆田,rows=YardMotion.rows(st);
  assert.equal(rows.filter(r=>r.storage).length,3);
  assert.equal(rows.filter(r=>r.physical).length,17);
  assert(rows.slice(10,13).every(r=>r.storage&&!r.face&&!r.pass));
  const used=new Set(),list=[],details=new Map(),field=line=>{
    assert(["杭深线","甬广高速线"].includes(line),line);
    return line==="杭深线"?"杭深场":"甬广场";
  };
  const zero=Date.parse(day+"T00:00+08:00"),sec=d=>d?(Date.parse(d)-zero)/1000:null;
  const previousEnd=new Map();
  for(const c of st.calls){
    const {tr,a,b,k,face}=c,s=local.get(c.key);
    assert(s);local.delete(c.key);
    assert.deepEqual([a,b],[sec(s.arrive),sec(s.depart)]);
    assert(!used.has(tr.id));used.add(tr.id);
    const inbound=tr.sections.find(r=>r.dest==="莆田"&&r.b===a);
    const outbound=tr.sections.find(r=>r.n==="莆田"&&!r.at&&r.a===b);
    const ins=inbound?trackLines(inbound):[],outs=outbound?trackLines(outbound):[];
    const name=field(ins.at(-1)||outs[0]);
    if(outs.length)assert.equal(field(outs[0]),name);
    const lines=[...ins,...outs].filter((s,i,arr)=>i===0||s!==arr[i-1]).join(" → ");
    assert(!lines.includes("东吴支线"));
    const model=c.level==="model",confidence=model?"未定位":c.similar?"相近":"参考";
    if(!model){
      assert.equal(PlatformPlan.field(st.layout,face),name);
      assert(reference.some(r=>r[5]===face));
      assert((previousEnd.get(face)||0)<=c.from);previousEnd.set(face,c.until);
    }
    const od=s.checks||{},alt=conflicts.get(tr.id)||"";
    const check=od.arrive&&od.depart?"到发均有":od.arrive?"仅到达":od.depart?"仅开出":"";
    if(day==="2027-01-01")assert(check);
    if(alt)assert.equal(check,"到发均有");
    const row={time:c.time,train:tr.name,start:tr.start,end:tr.end,kind:a==null?"始发":b==null?"终到":"经停",
      prev:tr.stops[k-1]?.[0]||"",next:tr.stops[k+1]?.[0]||"",arr:a==null?"":hhmm(a),dep:b==null?"":hhmm(b),
      field:name,lines,face:model?"":face,confidence,reason:c.reason,source:labels[tr.src],check,alt};
    assert(row.source);
    list.push(row);
    details.set(row,[tr.id,a==null?"":c.inbound,b==null?"":c.code,od.arrive?.source||"",od.depart?.source||"",tr.day,c.ref[0]?.source||""]);
  }
  assert.equal(local.size,0);
  for(const b of st.passages){
    const {tr,t,s}=b;
    assert(b.inside&&!used.has(tr.id));used.add(tr.id);
    assert(rows.some(r=>r.key===b.face&&r.physical&&r.via===b.line&&r.dir===b.dir));
    const lines=trackLines(s).join(" → ");assert(!lines.includes("东吴支线"));
    const row={time:Math.floor(t),train:tr.name,start:tr.start,end:tr.end,kind:"通过",prev:b.from,next:b.to,
      arr:"",dep:"",pass:hms(t),field:field(b.line),lines,face:"",confidence:"推算",
      reason:tr.transit?"省内无客运停站，按省际时刻估算":tr.pass?"跨日边界区间推算":"前后停站间按轨道和时间推算",source:labels[tr.src],check:"",alt:""};
    assert(row.source,tr.src);
    list.push(row);details.set(row,[tr.id,b.code,"","","",tr.day,""]);
  }
  list.sort((a,b)=>a.time-b.time);packs[day]=list;
  const count=f=>list.filter(f).length;
  const stats=[st.calls.length,count(r=>r.arr),count(r=>r.dep),...["参考","相近","未定位"].map(q=>count(r=>r.confidence===q)),
    ...["杭深场","甬广场"].map(q=>count(r=>r.pass&&r.field===q))];
  assert.deepEqual(stats,expected);
  if(day==="2027-01-01"){
    assert.equal(count(r=>r.check==="到发均有"),263);assert.equal(count(r=>r.alt),6);
    assert.equal(count(r=>r.source==="RailGo 补录"&&!r.pass),5);
    assert.equal(count(r=>r.source==="RailGo 补录"&&r.pass),1);
  }
  for(const r of list){
    const [id,inCode,outCode,arrURL,depURL,service,ref]=details.get(r);
    table.push([day,id,r.train,inCode,outCode,r.kind,r.start,r.end,r.prev,r.next,r.arr,r.dep,r.pass||"",r.field,
      r.lines,r.face,r.confidence,r.reason,r.source,r.check,arrURL,depURL,r.alt,service,ref]);
  }
  console.log(day,stats.join("/"),"checked",list.length,"calls and passes");
}
function emit(name,text){
  if(process.argv.includes("--export"))fs.writeFileSync(path.join(root,name),text);
  assert(read(name)===text,name+" out of date. Run node tools/putian.cjs --export");
}
emit("docs/莆田逐车核验.csv","\ufeff"+table.map(row=>row.map(x=>'"'+x.replaceAll('"','""')+'"').join(",")).join("\r\n")+"\r\n");
emit("web/putian-data.js","window.PUTIAN="+JSON.stringify(packs)+";\n");
