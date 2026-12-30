"use strict";
// Only the track under the projection can establish a passage. A train can
// use a junction several kilometres from a station with a similar name.
const PassagePlan=(()=>{
  const routes={
    杭深线:"福鼎 太姥山 霞浦 福安 宁德 罗源 连江 福州南 福清 涵江 莆田 仙游 惠安 泉州 晋江 厦门北 角美 漳州 漳浦 云霄 诏安",
    甬广高速线:"福州南 福清西 莆田 泉港 泉州东 泉州南 厦门北 漳州",
    合福高速线:"武夷山北 南平市 建瓯西 延平 古田北 闽清北",
    福平线:"长乐 长乐东 长乐南",福樟联络线:"福州南",龙漳线:"龙岩 龙山镇 南靖 漳州",
    赣瑞龙线:"长汀南 冠豸山南 古田会址 龙岩",龙龙高速线:"古田会址 上杭",
    昌福线:"建宁县北 泰宁 将乐 三明北 尤溪 永泰",南龙线:"延平西 三明北 三明 永安南 双洋 漳平西 雁石南 龙岩",
    兴泉线:"宁化 清流 明溪 三元西 永安南 大田北 德化 永春 安溪东 南安北",
    清冠线:"清流 杨源 冠豸山",建化线:"水茜 建宁南",衢宁线:"松溪 政和 建瓯东 屏南 周宁 支提山 宁德",
    峰福线:"武夷山 建阳 建瓯 延平东 古田 闽清",鹰厦线:"厦门高崎"
  };
  const corridors=new Map(Object.entries(routes).map(([k,names])=>[k,new Set(names.split(" "))]));
  const outside={
    延平:{line:"南平北联络线",approach:["南龙线","南平北联络线","合福高速线"],min:4,max:4.8},
    福州南:{line:"杭福联络线",approach:["福州联络线","杭福联络线","杭深线"],min:5,max:6,via:"福州"},
    厦门北:{line:"鹰厦线",approach:["厦门北联络线","鹰厦线","杭深线"],min:7,max:8,via:"厦门"}
  };
  const kindLabel={inside:"站内通过",outside:"站外绕行",near:"附近待核"};
  function classify(name,edge,p){
    const rule=outside[name];
    if(p.distance<.15){
      if(corridors.get(p.line)?.has(name))return "inside";
      return "near";
    }
    if(!rule||p.line!==rule.line||p.distance<rule.min||p.distance>rule.max)return null;
    if(rule.via&&edge.data.a!==rule.via&&edge.data.b!==rule.via)return null;
    const signature=rule.approach.join("/");
    const lines=edge.data.line;
    if(lines.join("/").includes(signature)||lines.slice().reverse().join("/").includes(signature))return "outside";
    return null;
  }
  function compute(name,geo,rail){
    const candidates=trackProjections(geo,name,outside[name]?.max||.15);
    for(const [edge,p] of candidates){
      p.kind=classify(name,edge,p);
      if(!p.kind)candidates.delete(edge);
    }
    const passages=[],passRows=[],groups=new Map();
    if(!candidates.size)return {passages,passRows};
    for(const {tr,s,t,p} of crossings(rail,candidates,true)){
      const kind=p.kind,line=p.line||"未标名轨道",dir=s.reverse?-p.dir:p.dir;
      const b={name,tr,s,t,dir,line,kind,outside:kind==="outside",inside:kind==="inside",
        key:tr.id+"|"+s.a+"|"+name,part:p.part,meters:Math.round(1000*p.distance),
        code:s.code,from:s.n,to:s.dest,start:Math.max(s.a,t-30,0),end:Math.min(s.b,t+30,86400),short:false};
      const group=kind+"|"+line+"|"+dir;
      if(!groups.has(group))groups.set(group,[]);
      const lanes=groups.get(group);
      // Tied predictions are displayed on separate schematic lanes. The time
      // at the centre is never moved to make the animation fit.
      let row=lanes.find(r=>t-r.items.at(-1).t>2);
      if(!row){
        const key="pass:"+passRows.length;
        row={key,kind,dir,line,outside:b.outside,items:[],pass:line+" · "+kindLabel[kind]+(dir>0?" →":" ←")};
        lanes.push(row);passRows.push(row);
      }
      b.face=row.key;
      const prev=row.items.at(-1);
      if(prev&&prev.end>b.start){
        prev.end=b.start=(prev.t+t)/2;
        prev.short=b.short=true;
      }
      passages.push(b);
      row.items.push(b);
    }
    const order={inside:0,outside:1,near:2};
    passRows.sort((a,b)=>order[a.kind]-order[b.kind]||a.line.localeCompare(b.line,"zh")||b.dir-a.dir);
    return {passages,passRows};
  }
  function attach(plan,geo,rail){
    // Avoid projecting all station/route pairs at page load or on each frame.
    for(const [name,station] of Object.entries(plan.stations)){
      if(!geo.sites[name]?.[1])continue;
      let cache;
      const get=()=>cache??=compute(name,geo,rail);
      Object.defineProperties(station,{
        passages:{get:()=>get().passages},passRows:{get:()=>get().passRows}
      });
    }
  }
  return {attach,compute,kindLabel};
})();
