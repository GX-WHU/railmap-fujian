"use strict";
const ReplayUpdate=(()=>{
  const DAY=86400;
  const signature=t=>t.stops.map(s=>s[0]).join("|");
  const timings=t=>JSON.stringify(t.stops.map(s=>s.slice(0,3)));
  const offsetSeconds=(date,day)=>(Date.parse(day)-Date.parse(date))/1000;
  const clean=n=>typeof n==="string"?n.replace(/\s/g,""):"";
  const trainNo=/^[A-Z0-9]{1,12}$/;
  const validName=name=>name.length>0&&name.length<48&&!/[<>"'&\x00-\x1F]/.test(name);
  const hasCall=t=>t.stops.some(s=>s[3]);
  const coastal=new Set(["宁波|深圳北","台州西|深圳北","潮汕|杭州东"]);
  function sourceRows(feeds,date,local,report,extra){
    const found=new Map(),invalid=new Set();
    function insert(day,tid,codes,seq,source,bc=[]){
      if(!seq.some(s=>local.has(s[0]))&&!seq.some((s,i)=>i&&coastal.has(seq[i-1][0]+"|"+s[0])))return;
      const delta=offsetSeconds(date,day),id=day+"_"+tid;
      if(!/^[a-zA-Z0-9-]+$/.test(tid)||!codes.every(c=>trainNo.test(c))||seq.length<2){
        invalid.add(id);return;
      }
      let last=-Infinity;
      const stops=[];
      for(let k=0;k<seq.length;k++){
        const [n,ar,dep]=seq[k];
        const a=k===0?null:ar,b=k===seq.length-1?null:dep;
        const begin=a??b,end=b??a;
        if(!validName(n)||!Number.isInteger(begin)||!Number.isInteger(end)||begin<0||end<begin||
           end>7200||begin<=last||(!k&&begin>=1440)){
          invalid.add(id);return;
        }
        last=end;
        const inside=local.has(n)&&begin*60+delta<DAY&&end*60+delta>=0;
        stops.push([n,a===null?null:a*60+delta,b===null?null:b*60+delta,Number(inside),codes.includes(bc?.[k])?bc[k]:null]);
      }
      if(stops.at(-1)[1]<0||stops[0][2]>=DAY)return;
      const tr={id,day,codes,stops,src:source};
      const old=found.get(id);
      if(old){
        if(timings(old)!==timings(tr)){
          const calls=t=>t.stops.filter(s=>s[3]).map(s=>s.slice(0,3));
          if(JSON.stringify(calls(old))!==JSON.stringify(calls(tr))){
            report.alternatives.push({id,primary:old.src,other:tr.src,selected:calls(old),alternate:calls(tr)});
          }
          report.differences++;
        }
        if(date==="2026-12-27"&&id==="2026-12-27_58000G204607"&&source==="panorama"&&
           tr.stops.length===20&&tr.stops.some(s=>s[0]==="漯河西"&&s[1]===57000&&s[2]===57120)){
          report.revised.push({id,reason:"国铁检索共 20 站，采用铁路全景的漯河西停站",alternate:old.stops.map(s=>s.slice(0,3)),url:"https://train.qunar.com/train/timetable/G2046?date=2026-12-25"});
          found.set(id,tr);
        }
        if(old.codes.every(c=>codes.includes(c)))old.codes=codes;
        if(source!==old.src)report.both.add(id);
      }else found.set(id,tr);
    }
    for(const {day,block,ids} of feeds.compass?.lists||[]){
      for(const t of block.trains){
        if(!ids.has(t.n))continue;
        const seq=t.s.map(([key,a,b])=>[clean(block.stations[key]?.[0]),a,b]);
        insert(day,t.n,[...new Set([t.c,...(t.a||[])])],seq,"compass",t.bc);
      }
    }
    for(const p of [feeds.panorama,feeds.earlier]){
      if(!p)continue;
      const valid=new Set(Array.from({length:5},(_,i)=>{
        const day=DailyFeed.add(date,-i);
        if(p===feeds.earlier&&(!i||feeds.panorama?.days.includes(day)))return -1;
        return p.days.indexOf(day);
      }).filter(i=>i>=0));
      for(const [id,c,joint,,ds,s] of p.trains){
        const active=ds.filter(d=>valid.has(d));
        if(!active.length)continue;
        const seq=[];
        for(let j=0;j<s.length;j+=5)seq.push([clean(p.stations[s[j]]?.[0]),s[j+1],s[j+2]]);
        for(const i of active)insert(p.days[i],id,[...new Set([c,...(joint?joint.split("/"):[])])],seq,"panorama");
      }
    }
    report.supplements=[];
    for(const row of [...(datedAdditions[date]||[]),...extra]){
      const existing=found.get(row.day+"_"+row.id);
      if(existing){
        if(date!=="2026-12-27"||row.id!=="57000V475801")continue;
        report.revised.push({id:existing.id,reason:"三元西停靠存在分歧，按同日逐车资料复核",alternate:existing.stops.map(s=>s.slice(0,3)),url:row.url});
        found.delete(existing.id);
      }
      if([...found.values()].some(t=>t.day===row.day&&t.codes.some(c=>row.codes.includes(c))))continue;
      insert(row.day,row.id,row.codes,row.stops,"railgo",row.bc);
      if(found.has(row.day+"_"+row.id))report.supplements.push(row.url);
    }
    report.invalid=[...invalid].filter(k=>!found.has(k));
    return found;
  }

  function build(feeds,date,base,asof,extra=[]){
    const exact=base.rail.date===date;
    const report={differences:0,alternatives:[],invalid:[],issues:[],retained:[],published:{},codeSources:{},
      calendar:[],revised:[],both:new Set(),single:[],review:[],missingDays:[]};
    const sources=exact?{...base.rail.sources}:{};
    for(const [k,f] of Object.entries(feeds)){
      if(!f)continue;
      sources[k]="https://github.com/"+f.repo+"/tree/"+f.sha+(k==="compass"?"/data":"/web/data");
      report.published[k]=f.generated;
      if(f.fixed)(report.fixedSources??=[]).push(k);
    }
    const days=new Set([...(feeds.panorama?.days||[]),...(feeds.earlier?.days||[])]);
    for(const l of feeds.compass?.lists||[]){
      days.add(l.day);
      report.calendar.push({day:l.day,departures:l.ids.size,listed:l.block.trains.filter(t=>l.ids.has(t.n)).length});
    }
    for(let i=0;i<5;i++){
      const d=DailyFeed.add(date,-i);
      if(!days.has(d))report.missingDays.push(d);
    }
    const local=new Set(Object.keys(window.YARD_LAYOUTS));
    const found=sourceRows(feeds,date,local,report,extra);
    const both=report.both;delete report.both;
    if(!days.has(date)||[...found.values()].filter(hasCall).length<450||report.invalid.length)
      throw Error("当日清单不全或存在异常行程 "+report.invalid.slice(0,3).join("、")+"，未保存。");
    if(exact){
      // Keep the reviewed original when a rolling window no longer carries a
      // cross-midnight service, an exclusion, or a date-specific supplement.
      const original=base.rail.trains.filter(t=>!t.pass);
      const indexed=new Map(original.map(t=>[t.id,t]));
      const excluded=new Set(base.rail.pending.flatMap(p=>p.code.split("/")));
      for(const t of original){
        const r=found.get(t.id);
        if(!r||!hasCall(r))report.retained.push(t.id);
        else if(timings(r)!==timings(t))report.revised.push({id:t.id,reason:"保留经核对的预设时刻",alternate:r.stops.map(s=>s.slice(0,3))});
      }
      const extras=[...found.values()].filter(t=>hasCall(t)&&!indexed.has(t.id)&&!t.codes.some(c=>excluded.has(c))&&
        !original.some(r=>r.day===t.day&&r.codes.some(c=>t.codes.includes(c))&&timings(t)===timings(r)));
      if(extras.length)throw Error(extras[0].codes[0]+" 与原版开行清单不符，请先核实新增行程。");
      if(report.retained.length>Math.max(25,original.length*.08))throw Error("与预设版重合的行程过少，已停止更新。");
      report.matched=original.length-report.retained.length;
      report.onlineSources=sources;
      return {schema:1,region:"fujian",updated:new Date().toISOString(),...structuredClone(base),report};
    }
    if(!feeds.compass||!feeds.panorama||report.missingDays.length)
      throw Error("来源不足或跨日始发清单缺失，未保存。");
    const excluded=dailyProofs.exclusions[date]||{},pending=[];
    const trains=[],references=new Map(),template=DailyPlan.prepare(base,date);
    const counts=Object.fromEntries(Object.keys(base.rail.counts).map(n=>[n,0]));
    for(const t of found.values()){
      const primaryCode=t.id.slice(13,-2).replace(/^0+/,"");
      const skip=t.day===date&&[primaryCode,...t.codes].find(c=>Object.hasOwn(excluded,c));
      if(skip){
        pending.push({id:t.id,day:t.day,src:t.src,code:[...new Set([skip,...t.codes])].join("/"),
          from:t.stops[0][0],to:t.stops.at(-1)[0],reason:excluded[skip],stops:t.stops});
        continue;
      }
      const proof=dailyProofs.codes[t.id];
      if(proof&&proof.bc.length===t.stops.length&&t.codes.every(c=>proof.codes.includes(c))){
        t.codes=proof.codes.slice();
        t.stops.forEach((s,k)=>{s[4]=proof.bc[k];});
        report.codeSources[t.id]=proof.url;
      }
      const {records,faces}=template(t);
      if(!DailyPlan.path(t,date,faces)){
        if(hasCall(t))throw Error(t.id+" 未能匹配停站区间。");
        continue;
      }
      if(!both.has(t.id))report.single.push(t.id);
      for(const [n,,,inside] of t.stops)if(inside)counts[n]++;
      references.set(t.id,records);trains.push(t);
    }
    if(date==="2026-12-27")sources.gtfs="https://github.com/wensimehrp/chinese-railway-gtfs/releases/tag/gtfs-20261226-081537";
    if(report.supplements.length||Object.keys(report.codeSources).length)sources.railgo="https://api.railgo.dev/";
    trains.sort((a,b)=>a.paths[0][0][1]-b.paths[0][0][1]||a.id.localeCompare(b.id));
    const rail={date,asof,counts,sources,notice:base.rail.notice,trains,pending,through:trains.filter(t=>t.pass).length,
      transit:trains.filter(t=>t.transit).length};
    const platforms=DailyPlan.platforms(date,base,trains,references);
    report.todayFaces=Object.values(platforms.stations).reduce((sum,st)=>sum+
      st.rows.filter(r=>r.quality==="reference"&&r.note.startsWith("Open CRH Tracker · "+date)).length,0);
    report.matched=trains.length-report.single.length;
    return {schema:1,region:"fujian",updated:new Date().toISOString(),rail,platforms,report};
  }
  return {build,sourceRows};
})();
