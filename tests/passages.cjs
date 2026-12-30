"use strict";
// Run without Playwright. --export also regenerates the offline review sheets.
const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,"..");
const read=f=>fs.readFileSync(path.join(root,f),"utf8");
const ctx={Path2D:class{moveTo(){}lineTo(){}closePath(){}},document:{documentElement:{dataset:{theme:"light"}}}};
ctx.window=ctx;
vm.createContext(ctx);
const run=s=>vm.runInContext(s,ctx);
const load=f=>run(read("web/"+f+".js"));
for(const f of ["engine","scene","geography","rail","yard-layouts","platform-ui","passages","yard-motion"])load(f);
const {Railway,PlatformPlan,PassagePlan,YardMotion,geoPosition,makeGeography,hms}=run("({Railway,PlatformPlan,PassagePlan,YardMotion,geoPosition,makeGeography,hms})");
const serial=rows=>"\ufeff"+rows.map(row=>row.map(val=>'"'+String(val).replaceAll('"','""')+'"').join(",")).join("\r\n")+"\r\n";
for(const [day,expected] of [
  ["2026-11-22",[3714,105,5,9,3,4106]],["2026-12-25",[3480,107,5,2,0,4051]],["2027-01-01",[3700,106,5,3,3,4079]]
]){
  load("data-"+day);load("platform-"+day);
  const rail=new Railway(ctx.RAIL),plan=new PlatformPlan(rail,ctx.PLATFORMS),geo=makeGeography(ctx.GEO,rail,{labels:[]});
  const before=rail.events.length;
  PassagePlan.attach(plan,geo,rail);
  const rows=[["日期","站名","行程ID","车次","区间车号","推算时刻","类型","邻近线路","距站点约米","区间起点","区间终点","区间路径索引","轨道片段","计划来源","客运范围","缩短动画"]];
  const seen=new Set(),counts={inside:0,outside:0,near:0};
  const transit=JSON.parse(read("data/"+day+"/transit.json"));
  for(const tr of rail.trains.filter(r=>r.transit)){
    const original=transit.find(t=>t.id===tr.id);
    assert(original);
    assert(!tr.calls.length&&!tr.stops.some(s=>ctx.GEO.sites[s[0]]?.[1]));
    assert.equal(tr.sections.length,1);
    const s=tr.sections[0],i=original.transit_index;
    assert(tr.stops[i][2]<s.a&&tr.stops[i+1][1]>s.b&&s.b>0&&s.a<86400);
    assert.equal(s.edge.data.line.join(""),"杭深线");
  }
  for(const [name,st] of Object.entries(plan.stations)){
    if(!geo.sites[name][1])continue;
    const yard=YardMotion.schedule(st);
    assert.equal(YardMotion.schedule(st),yard);
    assert.equal(yard.moves.filter(v=>!!v.c).length,st.calls.length);
    assert.equal(yard.moves.filter(v=>!!v.b).length,st.passages.length);
    assert.equal(st.assigned.size,st.layout.faces.length);
    const drawn=YardMotion.rows(st);
    assert.equal(drawn.filter(r=>r.physical).length,st.layout.physical.length);
    assert.deepEqual(drawn.filter(r=>r.face).map(r=>r.face),st.layout.faces);
    assert.deepEqual(drawn.filter(r=>r.pass).map(r=>r.key).sort(),st.passRows.map(r=>r.key).sort());
    assert.equal(st.passRows.reduce((n,r)=>n+r.items.length,0),st.passages.length);
    for(const row of st.passRows){
      let end=0;
      assert(!st.assigned.has(row.key));
      for(const b of row.items){
        assert(b.start>=end&&b.start<b.t&&b.t<b.end&&b.end<=86400);
        assert.equal(b.face,row.key);assert.equal(b.dir,row.dir);assert.equal(b.kind,row.kind);
        end=b.end;
      }
    }
    let last=0;
    for(const b of st.passages){
      const {s,tr,t,kind}=b;
      assert(!seen.has(b.key));seen.add(b.key);counts[kind]++;
      assert(t>=last&&t>=0&&t<86400&&t>s.a&&t<s.b);last=t;
      assert(!s.at&&s.n!==name&&s.dest!==name);
      assert(!tr.calls.some(c=>c.name===name&&(c.a??c.b)<=t&&t<=(c.b??c.a)));
      const move=yard.moves.find(v=>v.b===b);
      const pose=YardMotion.pose(move,t);
      assert.equal(pose.offset,0);assert.equal(pose.phase,"通过");
      assert(YardMotion.frames(yard,t,false).some(x=>x.v===move));
      assert.equal(YardMotion.pose(move,t,true),null);
      assert.equal(YardMotion.pose(move,b.end),null);
      assert(YardMotion.pose(move,(b.start+t)/2).offset*b.dir<0);
      assert(YardMotion.pose(move,(b.end+t)/2).offset*b.dir>0);
      const point=rail.locate(tr,t);
      assert.equal(point.s,s);
      const [x,y]=geoPosition(geo.nodes,point),[u,v]=geo.nodes[name];
      assert(Math.abs(Math.hypot(u-x,v-y)*1000-b.meters)<.6);
      if(b.outside){
        assert.equal(({延平:"南平北联络线",福州南:"杭福联络线",厦门北:"鹰厦线"})[name],b.line);
        assert(b.meters>4000);
      }else assert(b.meters<=150);
      if(b.inside)assert.equal(ctx.GEO.parts[b.part][1],b.line);
      rows.push([day,name,tr.id,tr.name,b.code,hms(t),PassagePlan.kindLabel[kind],b.line,b.meters,b.from,b.to,s.edgeId,b.part,tr.src,
                 tr.transit?"省际过境":tr.pass?"跨日边界":tr.src==="railgo"?"元旦补录":"当日有福建停站",b.short?"是":"否"]);
    }
  }
  assert.deepEqual([...Object.values(counts),rail.data.transit,rail.data.through-rail.data.transit,plan.records.length],expected);
  const pts=plan.stations.莆田.passages;
  assert(pts.every(b=>b.inside&&!b.s.edge.data.line.includes("东吴支线")));
  assert.equal(pts.filter(b=>b.s.edge.data.line.includes("永莆线")).length,4);
  assert.equal(rail.events.length,before);
  assert.equal(plan.stations.长乐南.calls.length,0);
  assert(plan.stations.长乐南.passages.length>40);
  assert.equal(plan.stations.延平.passages.filter(b=>b.outside).length,8);
  assert(!plan.stations.闽清北.passages.some(b=>b.line==="峰福线"));
  if(day==="2027-01-01"){
    const has=(n,code,kind)=>plan.stations[n].passages.some(b=>b.tr.codes.includes(code)&&b.kind===kind);
    assert(has("延平","T5072","inside"));assert(has("延平","T1642","outside"));
    assert(has("福州南","G899","inside"));assert(has("福州南","G900","inside"));
    assert(has("厦门北","K2376","inside"));assert(has("厦门北","K2403","outside"));
    assert(has("宁德","V4748","inside"));assert(has("莆田","K2409","inside"));
    assert(!has("厦门北","K933","inside"));
  }
  if(day==="2027-01-01"){
    const baseFile="data/"+day+"/逐站通过推算-同期.csv";
    const base=rows.filter(row=>row[13]!=="railgo");
    assert.equal(base.length-1,3745);
    if(process.argv.includes("--export"))fs.writeFileSync(path.join(root,baseFile),serial(base));
    assert.equal(read(baseFile)===serial(base),true,baseFile+" is outdated");
  }
  const file="data/"+day+"/逐站通过推算.csv";
  if(process.argv.includes("--export"))fs.writeFileSync(path.join(root,file),serial(rows));
  assert.equal(read(file)===serial(rows),true,file+" is outdated");
  console.log(day,counts,"stations",new Set(rows.slice(1).map(r=>r[1])).size,"passages",seen.size);
}

