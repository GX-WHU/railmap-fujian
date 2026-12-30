"use strict";
// Compute the reviewed manifests without writing to the archive or accepting new data.
const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path"),assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const {preset,dates,prepare}=require("./export_open.cjs");
const root=path.resolve(__dirname,"..");
const get=file=>fs.readFileSync(path.join(root,file),"utf8");
const snapshot=vm.runInNewContext(get("web/snapshot.js")+"\nSnapshot");
function summary(packet){
  const {rail}=packet;
  return {
    journeys:rail.trains.length-rail.through,through:rail.through,
    calls:rail.trains.reduce((sum,t)=>sum+t.stops.filter(s=>s[3]).length,0),
    sha256:createHash("sha256").update(snapshot.fingerprintInput(packet)).digest("hex")
  };
}
function records(){
  const manifest={};
  for(const day of dates)manifest[day]=summary(preset(day));
  const p=preset("2027-01-01"),omitted=new Set(p.rail.trains.filter(t=>t.src==="railgo").map(t=>t.id));
  p.rail.trains=p.rail.trains.filter(t=>!omitted.has(t.id));
  for(const st of Object.values(p.platforms.stations)){
    st.rows=st.rows.filter(r=>!omitted.has(r.id));
    const faces=new Set(st.rows.map(r=>r.p));
    st.lanes=st.lanes.filter(f=>!f.startsWith("模拟")||faces.has(f));
  }
  manifest["2027-01-01#baseline"]=summary(p);
  const dir="open-data/2026-12-27/";
  const daily=JSON.parse(get(dir+"replay.json"));
  manifest["2026-12-27"]=summary(daily);
  for(const [file,bytes] of Object.entries(prepare(daily))){
    assert(bytes.equals(fs.readFileSync(path.join(root,dir,file))),"交换文件与已核版本不一致 "+file);
  }
  return manifest;
}
if(require.main===module){
  const manifest=records();
  assert.deepEqual(manifest,JSON.parse(get("sources/daily-coverage.json")));
  console.log("Reviewed editions",Object.keys(manifest));
}
module.exports={records};
