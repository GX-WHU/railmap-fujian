"use strict";
// Independently compare browser records and civil timestamps against the source files.
const assert = require("node:assert/strict");
const vm = require("node:vm");
const path = require("node:path");
const fs = require("node:fs");
const {performance} = require("node:perf_hooks");
const root = path.resolve(__dirname,"..");
const read = (...parts)=>fs.readFileSync(path.join(root,...parts),"utf8");
const crh = JSON.parse(read("sources","platform-crh.json"));
const emu = JSON.parse(read("sources","platform-boards.json"));
const files = ["2026-11-22","2026-12-25","2027-01-01"];
for(const day of files){
  const schedule=JSON.parse(read("data",day,"timetable.json"));
  const start=Date.parse(day+"T00:00:00+08:00");
  const asSeconds = value=>value===null ? null : (Date.parse(value)-start)/1000;
  const expected=new Map();
  for(const tr of schedule.trains){
    tr.stops.forEach((s,k)=>{
      if(!s.in_scope)return;
      const key=tr.id+"|"+k;
      assert(!expected.has(key));
      expected.set(key,[s.station,tr.codes.join("/"),asSeconds(s.arrive),asSeconds(s.depart)]);
    });
  }
  const script=read("web","platform-"+day+".js"), view={window:{}};
  const now=performance.now();
  vm.runInNewContext(script,view);
  const elapsed=performance.now()-now;
  const bundle=view.window.PLATFORMS;
  assert.equal(bundle.date,day);
  assert.deepEqual(Object.keys(bundle.stations).sort(),Object.keys(schedule.station_counts).sort());
  const totals={};
  let total=0,lanes=0,active=0,referenced=0,estimated=0;
  for(const [name,station] of Object.entries(bundle.stations)){
    assert.equal(station.rows.length,schedule.station_counts[name]||0);
    const laneEnds=new Map(station.lanes.map(p=>[p,0]));
    assert.equal(laneEnds.size,station.lanes.length);
    let head=-1;
    for(const row of station.rows){
      const {id,k,a,b,p,start,end,code,source,quality,note}=row;
      const key=id+"|"+k;
      assert.deepEqual([name,code,a,b],expected.get(key),key);
      expected.delete(key);
      assert(start>=0 && end<=86400 && end>start && start>=head);
      head=start;
      assert(laneEnds.get(p)<=start,"Lane overlap "+name+" "+p+" "+code);
      laneEnds.set(p,end);
      if(a!==null)assert.equal(start,Math.max(0,a));
      if(b!==null && a!==b)assert.equal(end,Math.min(86400,b));
      assert(["reference","similar","estimate"].includes(quality));
      assert(note.length>0);
      if(quality==="estimate"){
        assert(/^模拟[1-9]\d*$/.test(p));
        assert(!source);
        estimated++;
      }else{
        assert(/^[1-9]\d?$/.test(p));
        const entry=[crh[name],emu[name]].find(s=>s?.url===source);
        assert(entry,"Unknown station source "+name+" "+source);
        assert(entry.rows.some(r=>r[5]===p),"No source for "+name+" "+p);
        referenced++;
      }
      totals[quality]=(totals[quality]||0)+1;
      total++;
    }
    active+=Number(station.rows.length>0);
    lanes+=laneEnds.size;
  }
  assert.equal(expected.size,0);
  assert.deepEqual({...bundle.counts},totals);
  console.log(day,{total,referenced,estimated,active,lanes,bytes:Buffer.byteLength(script),parseMs:elapsed.toFixed(1)});
}
