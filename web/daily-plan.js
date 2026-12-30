"use strict";
// Mirrors the corridor choices in tools/build_replay.py. Unknown paths stop a save.
const DailyPlan=(()=>{
  function gate(outside,inside){
    if(inside==="武夷山")return "横峰向";
    if(outside==="杭州东")return inside==="厦门北"?"温州向":"上饶向";
    if(outside==="吉安"&&inside==="厦门北")return "兴国向";
    if(outside==="南昌"&&inside==="冠豸山南")return "瑞金向";
    for(const [port,names] of Object.entries(routeIndex.ports))if(names.split(" ").includes(outside))return port;
    throw Error(inside+"与"+outside+"间缺省界接入点，未保存。");
  }
  function mode(a,b,min,names,fast){
    const pair=(x,y)=>a===x&&b===y||a===y&&b===x;
    const any=s=>s.split(" ").some(n=>n===a||n===b);
    if(any("武夷山 建阳 建瓯 延平东 横峰向"))return "classic";
    if(any("平潭 长乐 长乐东")||names.includes("平潭")&&pair("福州","福州南"))return "pingtan";
    const high="福清西 泉港 泉州东 泉州南",old="泉州 晋江 仙游 惠安 涵江 福清";
    if(any(high))return "express";
    if(any(old+" 角美 三明北 永泰 尤溪 南昌向 建宁县北"))return "regular";
    if(any("上饶向")||[a,b].every(n=>"福州 闽清北 古田北 延平 建瓯西 南平市 武夷山北".split(" ").includes(n)))return "express";
    for(const [x,y,limit] of [["福州南","莆田",27],["福州","莆田",39],["莆田","厦门北",42]])
      if(pair(x,y))return min<=limit?"express":"regular";
    if(pair("厦门北","漳州")&&min>18||any("温州向"))return "regular";
    if(names.some(n=>high.split(" ").includes(n)))return "express";
    if(names.some(n=>old.split(" ").includes(n)))return "regular";
    return fast?"express":"regular";
  }
  function route(a,b,kind,code){
    const choices=routeIndex.modes[[a,b].sort().join("|")];
    if(choices){
      if(choices[kind]!==undefined)return choices[kind];
      const ids=new Set(Object.values(choices));
      if(ids.size===1)return [...ids][0];
      if(choices.regular!==undefined&&kind==="pingtan")return choices.regular;
    }
    throw Error(code+" "+a+"至"+b+" 缺少已核轨道，未保存。");
  }
  function through(t){
    const coast=routeIndex.coast;
    for(let i=1;i<t.stops.length;i++){
      const [a,,d]=t.stops[i-1],[b,r]=t.stops[i];
      if(!coast[a]||!coast[b]||coast[a][0]===coast[b][0])continue;
      const [x,pre]=coast[a],[y,post]=coast[b],id=route(x,y,"regular",t.codes[0]);
      const rate=(r-d)/(pre+post+routeIndex.km[id]);
      const start=d+Math.round(pre*rate),end=r-Math.round(post*rate);
      if(end<=0||start>=86400)return false;
      if(!(d<start&&start<end&&end<r&&3600/rate<250))throw Error("过境时分异常 "+t.id);
      t.paths=[[[x,start,start,id],[y,end,end]]];t.transit=[a,b];t.pass=t.codes.join("/");
      return true;
    }
    return false;
  }
  function path(t,date,faces){
    const names=t.stops.map(s=>s[0]),local=n=>Object.hasOwn(window.YARD_LAYOUTS,n);
    const first=names.findIndex(local),last=names.findLastIndex(local);
    if(first<0)return through(t);
    const p=t.stops.slice(first,last+1).map(([n,a,b])=>[n,a??b,b??a]);
    if(!p.every(([n])=>local(n)))throw Error(t.codes[0]+" 多次出入省界，须核对走线。");
    const head=first>0,tail=last+1<names.length;
    if((head?t.stops[first-1][2]:p[0][1])>=86400||(tail?t.stops[last+1][1]:p.at(-1)[2])<0)return false;
    if(head){const [n,,d]=t.stops[first-1];p.unshift([gate(n,names[first]),d,d]);}
    if(tail){const [n,r]=t.stops[last+1];p.push([gate(n,names[last]),r,r]);}
    const fast=t.codes[0][0]==="G"||date>"2026-12-27"&&t.codes[0][0]==="T";
    for(let i=0;i+1<p.length;i++){
      const left=p[i],right=p[i+1],a=left[0],b=right[0];
      const pos=first-Number(head)+i,leg=new Set([a,b]);
      let kind=mode(a,b,(right[1]-left[2])/60,names,fast);
      if(leg.has("福州南")&&leg.has("福州")&&kind!=="pingtan"){
        const j=pos+Number(b==="福州南"),ref=faces.get(j);
        let high=fast;
        if(j&&j<names.length-1){
          const q=j+(a==="福州南"?-1:1);
          high=mode("福州南",names[q],(t.stops[Math.max(q,j)][1]-t.stops[Math.min(q,j)][2])/60,names,fast)==="express";
        }
        if(ref?ref>12:high)kind="express-fz";
      }
      if(leg.has("厦门北")){
        const ref=faces.get(pos+Number(b==="厦门北"));
        if(ref&&["漳州","潮汕向","漳浦","云霄","诏安"].some(n=>leg.has(n)))kind=ref>10?"express":"regular";
        else if(kind==="express"&&["泉州南","泉州东","泉港","莆田","福州","福州南"].some(n=>leg.has(n))&&
                (ref?ref<=10:names.includes("厦门")))kind="express-xm";
      }
      const edge=route(a,b,kind,t.codes[0]);left.push(edge);
      const entrance=!i&&head;
      if(entrance||i===p.length-2&&tail){
        const [x,y]=routeIndex.coords[names[entrance?first-1:last+1]]||[];
        const [u,v]=window.GEO.nodes[entrance?a:b],km=routeIndex.km[edge];
        const rest=1.18*Math.hypot((x-u)*100,(y-v)*111.2);
        const duration=Math.max(1,Math.round((right[1]-left[2])*km/(km+rest)));
        if(!Number.isFinite(duration))throw Error(t.codes[0]+" 缺少省外相邻站坐标。");
        if(entrance)left[1]=left[2]=right[1]-duration;
        else right[1]=right[2]=left[2]+duration;
      }
    }
    if(p.at(-1)[2]<=0||p[0][1]>=86400)return false;
    t.paths=[p];
    if(!t.stops.some(s=>s[3]))t.pass=t.codes.join("/");
    return true;
  }
  function prepare(base,date){
    const observed=new Map();
    const keyFor=(n,code,from,to,a,b)=>[n,code,from,to,a,b].join("|");
    for(const [n,rows] of Object.entries(observedPlatforms[date]||{})){
      for(const [codes,from,to,a,b,p,stamp] of rows){
        for(const code of codes){
          const key=keyFor(n,code,from,to,a,b);
          const prev=observed.get(key);
          observed.set(key,prev===null||prev&&prev.p!==p?null:{p,stamp});
        }
      }
    }
    const byTemplate=new Map(),calls=new Map();
    for(const t of base.rail.trains){
      for(const code of t.codes){
        const key=[code,t.stops[0][0],t.stops.at(-1)[0]].join("|");
        if(!byTemplate.has(key))byTemplate.set(key,new Set());
        byTemplate.get(key).add(t);
      }
    }
    for(const st of Object.values(base.platforms.stations))for(const r of st.rows)calls.set(r.id+"|"+r.k,r);
    return t=>{
      const stops=t.stops,found=new Set();
      for(const code of t.codes){
        const key=[code,stops[0][0],stops.at(-1)[0]].join("|");
        for(const tr of byTemplate.get(key)||[])if(tr.stops.length===stops.length&&
           stops.every((s,i)=>s[0]===tr.stops[i][0]))found.add(tr);
      }
      const records=new Map(),faces=new Map();
      if(found.size===1){
        const old=[...found][0];
        if(t.codes.every(c=>old.codes.includes(c)))t.codes=old.codes.slice();
        for(let k=0;k<stops.length;k++){
          const s=stops[k],before=old.stops[k];
          if(!s[4]&&before[4]&&t.codes.includes(before[4]))s[4]=before[4];
          if(before[5]&&t.codes.includes(before[5]))s[5]=before[5];
          if(!s[3]||before[1]!==s[1]||before[2]!==s[2])continue;
          const r=calls.get(old.id+"|"+k);
          if(r&&r.quality!=="estimate"){
            records.set(k,r);
            if(r.quality==="reference")faces.set(k,+r.p);
          }
        }
      }
      for(const [k,[n,a,b,inside]] of stops.entries()){
        if(!inside)continue;
        const matches=t.codes.map(c=>observed.get(keyFor(n,c,stops[0][0],stops.at(-1)[0],a,b)))
          .filter(r=>r!==undefined);
        if(!matches.length)continue;
        if(matches.some(r=>!r||r.p!==matches[0].p)){
          records.delete(k);faces.delete(k);continue;
        }
        const {p,stamp}=matches[0];
        const prior=records.get(k)?.p;
        records.set(k,{p,current:true,quality:"reference",
          source:"https://crh.lihugang.top/api/v2/timetable/station/"+encodeURIComponent(n),
          note:"Open CRH Tracker · "+date+" 同日计划，车次、起终站和到发时刻吻合。来源更新于 "+stamp+
            "，非实际占用。"+(prior&&p!==prior?"历史参考为 "+prior+" 面。":"")});
        faces.set(k,+p);
      }
      return {records,faces};
    };
  }
  function platforms(date,base,trains,references){
    const stations={},counts={};
    for(const [name,s] of Object.entries(base.platforms.stations))stations[name]={...s,rows:[],lanes:[]};
    for(const t of trains)t.stops.forEach(([n,a,b,inside],k)=>{
      if(!inside)return;
      const start=Math.max(0,a??b-600),end=Math.min(86400,b??a+300);
      const row={id:t.id,k,code:t.codes.join("/"),a,b,start,end:end===start?Math.min(86400,end+30):end};
      const source=references.get(t.id)?.get(k);
      if(source)Object.assign(row,{p:source.p,quality:source.quality,source:source.source,
        note:source.current?source.note:"对照 "+base.rail.date+" 同车次、同站序、同到发时刻。"+source.note});
      stations[n].rows.push(row);
    });
    for(const station of Object.values(stations)){
      const groups=new Map(),lanes=new Set(),models=[];
      for(const r of station.rows)if(r.p){
        if(!groups.has(r.p))groups.set(r.p,[]);
        groups.get(r.p).push(r);
      }
      for(const group of groups.values()){
        group.sort((a,b)=>a.start-b.start);
        for(const [i,r] of group.entries()){
          const prev=group[i-1];
          if(!prev||prev.end<=r.start)continue;
          const x=prev.b??prev.a+30,y=r.a??r.b-30;
          if(x<=y){
            const cut=Math.floor((x+y)/2);
            prev.end=Math.min(prev.end,cut);r.start=Math.max(r.start,cut);
          }else for(const row of [prev,r]){row.p=null;row.note="参考面号与其他到发冲突";}
        }
      }
      station.rows.sort((x,y)=>x.start-y.start||x.id.localeCompare(y.id));
      for(const r of station.rows){
        if(!r.p){
          let i=models.findIndex(end=>end<=r.start);
          if(i<0)i=models.length;
          models[i]=r.end;r.p="模拟"+(i+1);r.quality="estimate";r.source="";
          r.note=(r.note||"未找到同车号、同站序且本站同刻的可靠面号")+"。M 行仅用于展示停站。";
        }else lanes.add(r.p);
        counts[r.quality]=(counts[r.quality]||0)+1;
      }
      station.lanes=[...[...lanes].sort((x,y)=>x-y),...models.map((_,i)=>"模拟"+(i+1))];
    }
    return {date,stations,counts};
  }
  return {path,prepare,platforms};
})();
