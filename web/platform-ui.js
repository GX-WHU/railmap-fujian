"use strict";
const laneName=p=>!p?"待核":p.startsWith("模拟")?laneShort(p):p+" 台";
const laneShort=p=>p?.replace("模拟","M");
// Use the tangent of the actual route at the station to identify an approach.
// Opposite signs indicate that the train returns on the side it came from.
function yardDirections(c){
  const legs=c.tr.sections;
  const inbound=legs.find(s=>s.dest===c.name&&s.b===c.a);
  const outbound=legs.find(s=>s.n===c.name&&!s.at&&s.a===c.b);
  function end(s,entering){
    if(!s)return 0;
    const pts=s.edge.pts;
    const atEnd=entering!==s.reverse;
    const [x,y]=pts[atEnd?pts.length-1:0];
    for(let i=1;i<pts.length;i++){
      const [a,b]=pts[atEnd?pts.length-1-i:i];
      if(Math.hypot(a-x,b-y)<.85&&i<pts.length-1)continue;
      return Math.abs(a-x)>Math.abs(b-y)?Math.sign(a-x):Math.sign(b-y);
    }
    return 0;
  }
  const arrive=-end(inbound,true),depart=end(outbound,false);
  return {arrive:arrive||depart||1,depart:depart||arrive||1};
}
function yardEnds(name){return window.YARD_LAYOUTS?.[name]?.ends||["西 / 北","东 / 南"];}
function yardGroups(groups,faces){
  return groups.map(([name,range])=>{
    const [a,b]=range.match(/\d+/g)?.map(Number)||[];
    return {name,faces:faces.filter(f=>+f>=a&&+f<=(b||a))};
  }).filter(g=>g.faces.length);
}
class PlatformPlan {
  constructor(rail,bundle){
    this.date=rail.data.date;
    this.stations={};this.index=new Map();this.records=[];
    for(const name of rail.stations){
      const {lanes=[],rows=[],dimensions={},groups=[],scaleSource}=bundle.stations[name]||{};
      // The same physical cross-section applies on all replay dates. A lane
      // observed only in the timetable is never used to invent a new track.
      const section=window.YARD_LAYOUTS?.[name];
      const physical=section?.rows||[];
      const fixed=physical.map(r=>r.face).filter(Boolean);
      const extras=lanes.map(String).filter(f=>!fixed.includes(f));
      const faces=fixed.concat(extras);
      const assigned=new Map(faces.map(f=>[f,[]]));
      const bands=yardGroups(section?.groups||groups,faces);
      const models=faces.filter(f=>f.startsWith("模拟"));
      if(bands.length&&models.length)bands.push({name:"模拟",faces:models});
      const layout={faces,groups:bands,scaleSource,dimensions,section,physical,extras,
        platforms:section?.platforms||[]};
      const calls=rows.map(row=>{
        const {id,k,a,b,note,quality,source}=row;
        const tr=rail.byId.get(id),s=tr?.stops[k],key=id+"|"+k;
        if(!s?.[3]||s[0]!==name||a!==s[1]||b!==s[2]||this.index.has(key))throw Error(name+" 站次不符 "+key);
        const face=String(row.p),level=quality==="estimate"?"model":"reference";
        const c={name,tr,k,code:rail.eventCode(tr,k,b==null?"arr":"dep"),inbound:rail.eventCode(tr,k,"arr"),
          key,a,b,time:a??b,from:row.start,until:row.end,face,level,similar:quality==="similar",
          reason:note,ref:source?[{source,platform:face}]:[]};
        const lane=assigned.get(face);
        if(!lane||lane.at(-1)?.until>c.from||c.from>=c.until)throw Error(name+" 站台冲突 "+key);
        lane.push(c);this.index.set(key,c);this.records.push(c);
        return c;
      }).sort((a,b)=>a.time-b.time);
      if(calls.length!==rail.byStation[name].calls.length)throw Error(name+" 缺失站台记录");
      this.stations[name]={name,layout,calls,assigned,dated:0,pending:0,
        referenced:calls.filter(c=>c.level==="reference").length,similar:calls.filter(c=>c.similar).length};
    }
  }
  get(tr,k){return this.index.get(tr.id+"|"+k);}
  static field(l,face){return l.groups.find(g=>g.name!=="模拟"&&g.faces.includes(face))?.name||"";}
  static at(c,t,only=false){
    if(only&&c.level==="model")return false;
    if(only&&(c.a==null||c.b==null))return Math.floor(t)===c.time;
    return c.from<=t&&t<c.until;
  }
  static window(c,only=false){return only&&(c.a==null||c.b==null)?[c.time,c.time+1]:[c.from,c.until];}
  static timeLabel(c){return c.a==null?"始发":c.b==null?"终到":"经停";}
  static label(c){return c.similar?"相近":c.level==="model"?"面号待核":"参考";}
}

