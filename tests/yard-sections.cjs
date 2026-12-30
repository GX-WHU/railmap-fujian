"use strict";
// Check the compiled drawing independently from the Python section parser.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const read=p=>fs.readFileSync(path.resolve(__dirname,"..",p),"utf8");
const src=n=>JSON.parse(read("sources/"+n+".json"));
const raw={...src("yard-south"),...src("yard-north")},names=Object.keys(src("stations"));
const v={Path2D:class{moveTo(){}lineTo(){}closePath(){}},document:{documentElement:{dataset:{theme:"light"}}}};
v.window=v;vm.createContext(v);
const run=s=>vm.runInContext(s,v);
const load=name=>run(read("web/"+name+".js"));
for(const f of ["engine","scene","geography","rail","yard-layouts","platform-ui","passages","yard-motion"])load(f);
const {Railway,PlatformPlan,PassagePlan,YardMotion,makeGeography}=run("({Railway,PlatformPlan,PassagePlan,YardMotion,makeGeography})");
const sections=v.YARD_LAYOUTS;
assert.equal(names.length,97);
assert.deepEqual(Object.keys(sections),names);
let total=0,edges=0,full=0;
const geometry={};
for(const n of names){
  const s=sections[n],{rows,platforms}=s;
  if(!raw[n].layout){
    assert.equal(rows.length+platforms.length,0,n);
    continue;
  }
  full++;total+=rows.length;
  assert.equal(rows.length,raw[n].t,n);
  assert.equal(platforms.length,raw[n].p,n);
  const touched=new Set(),faces=new Set(),slots=[];
  for(const p of platforms){
    assert(p.at>=0&&p.at<=rows.length,n);
    assert([1,2].includes(p.edges.length));
    const offset=p.at+(p.paired ? .14*p.edges[0] : 0);
    assert(slots.every(i=>Math.abs(i-offset)>.22),n+" overlapping platforms");
    slots.push(offset);
    for(const side of p.edges){
      const j=p.at-(side<0?1:0);
      assert(!touched.has(j)&&rows[j]&&(rows[j].face||rows[j].unknown),n);
      touched.add(j);edges++;
    }
  }
  for(const [i,r] of rows.entries()){
    if(r.face){assert(!faces.has(r.face)&&/^[1-9]\d*$/.test(r.face));faces.add(r.face);}
    if(!touched.has(i))assert(!r.face&&!r.unknown&&typeof r.main==="boolean",n);
    if(r.via)assert(r.main&&!r.face&&[-1,1].includes(r.dir),n);
  }
  assert.equal(rows.filter(r=>r.face||r.unknown).length,touched.size);
  geometry[n]=JSON.stringify(rows);
}
const cross=src("yard-osm").stations;
for(const n of ["福州","福州南","厦门北","延平西","泉州","连江","长乐","古田会址","上杭","三明","三明北","宁德"]){
  const s=sections[n];
  assert.equal(s.rows.length,cross[n].tracks.length,n);
}
// Check exact independent main-line positions on the major corridors.
for(const [n,idx] of Object.entries({福州:[1,10],福州南:[5,6,21,22],厦门北:[5,6,18,19],泉州:[3,4],延平:[2,3],三明北:[1,2,7,8,13]})){
  const found=Array.from(sections[n].rows,(r,i)=>r.main?i:-1).filter(i=>i!==-1);
  assert.deepEqual(found,idx,n);
}
assert.equal(sections.延平.platforms.map(p=>p.edges.length).join(","),"2,2");
assert.equal(sections.福州南.platforms.filter(p=>p.paired).length,2);
assert.equal(sections.三明北.platforms[1].at,4);
assert.equal(sections.安溪东.missing,"4");
assert.equal(sections.长汀南.missing,"3、4");
assert.equal(sections.古田会址.rows.map(r=>r.track).join(","),"3,Ⅰ,Ⅱ,4,6,8");
assert.equal(sections.漳州东.rows.map(r=>r.track||"-").join(","),"1,2,3,-,-,-,-,-");
assert.equal(sections.漳州东.rows.filter(r=>r.unknown).length,2);
assert.equal(sections.蛟洋.status,"位置待核");
assert.equal(cross.蛟洋.detached.length,3);
for(const n of ["周宁","松溪"]){
  const s=sections[n];
  assert.equal(s.status,"局部参考",n);
  assert.equal(s.observed,"1、2",n);
  assert.equal(s.missing,"",n);
  assert.equal(s.platforms.map(p=>p.at).join(","),"0,4",n);
  assert.equal(s.rows.map(r=>r.face||"-").join(","),"1,-,-,2",n);
  assert(s.rows.every(r=>!r.main&&!r.track&&!r.via),n);
}
assert.equal(full,87);
assert.equal(total,542);
assert.equal(edges,315);
console.log({names:names.length,drawn:full,tracks:total,edges});
for(const day of ["2026-11-22","2026-12-25","2027-01-01"]){
  load("data-"+day);load("platform-"+day);
  const rail=new Railway(v.RAIL),plan=new PlatformPlan(rail,v.PLATFORMS),geo=makeGeography(v.GEO,rail,{labels:[]});
  PassagePlan.attach(plan,geo,rail);
  let reused=0,aux=0,stops=0;
  for(const n of names){
    const s=plan.stations[n],rows=YardMotion.rows(s),sec=sections[n];
    const visible=YardMotion.rows(s,true);
    assert.deepEqual(visible,rows.filter(r=>!r.model),n);
    assert.strictEqual(YardMotion.grid(s,720,false,true).tracks,visible);
    const physical=rows.filter(r=>r.physical);
    assert.equal(physical.length,sec.rows.length,n);
    if(geometry[n])assert.equal(JSON.stringify(s.layout.physical),geometry[n]);
    const faces=new Map(rows.filter(r=>r.face).map(r=>[r.face,r]));
    for(const c of s.calls){
      const row=faces.get(c.face);
      assert(row&&!row.pass,n);
      if(c.level==="model"||sec.missing.split("、").includes(c.face))assert(row.aux,n);
      else assert(row.physical,n);
      stops++;
    }
    for(const r of rows.filter(r=>r.pass)){
      if(r.physical){
        assert(r.main&&!r.face&&r.kind==="inside",n);
        for(const b of r.items)assert(b.line===r.via&&b.dir===sec.rows[r.index].dir,n);
        reused+=r.items.length;
      }else{assert(r.aux);aux+=r.items.length;}
    }
    assert.equal(rows.filter(r=>r.pass).length,s.passRows.length,n);
    for(const [height,mini] of [[Math.max(rows.length*24+65,480),false],[Math.max(254,(sec.rows.length+(sec.storage?.ways.length||0)+s.layout.extras.length+6)*11+32),true]]){
      const g=YardMotion.grid(s,height,mini);
      assert(g.row>=(mini?9:23)&&g.top>=0&&g.top+g.row*rows.length<=height,n);
    }
  }
  assert.equal(stops,plan.records.length);
  console.log(day,{stops,reused,aux});
}
