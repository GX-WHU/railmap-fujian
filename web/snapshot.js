"use strict";
const Snapshot=(()=>{
  // Railway appends positions, indexes and draw state to each trip. Never persist these.
  function pack(rail,platforms,updated,report={}){
    const trains=rail.data.trains.map(t=>{
      const {id,codes,day,src,stops,paths,pass,transit}=t;
      return {id,codes,day,src,stops,paths,pass,transit};
    });
    return {schema:1,region:"fujian",updated,rail:{...rail.data,trains},platforms,report};
  }
  async function baseline(date,signal){
    const day=date<"2026-11-25"?"2026-11-22":date<"2026-12-28"?"2026-12-25":"2027-01-01";
    const frame=document.createElement("iframe");
    frame.hidden=true;
    document.body.append(frame);
    try{
      await loadBundled(day,frame.contentDocument);
      signal.throwIfAborted();
      const {RAIL:rail,PLATFORMS:platforms}=frame.contentWindow;
      if(rail?.date!==day||platforms?.date!==day)throw Error("缺少本地换号和站台参考。");
      return structuredClone({rail,platforms});
    }finally{frame.remove();}
  }
  function checkLinks(packet){
    // An imported backup is data only. No markup, user-defined scripts or external script URLs.
    const inspect=(v,k,depth)=>{
      if(depth>16)throw Error("备份结构不符合要求。");
      if(v&&typeof v==="object"){
        for(const key of Object.keys(v)){
          if(["__proto__","prototype","constructor"].includes(key))throw Error("无效字段");
          inspect(v[key],key,depth+1);
        }
      }else if(typeof v==="string"){
        if(/[<>\x00]/.test(v)||v.length>4096)throw Error("备份含无效文本。");
        if(["source","calendar","timetable","planned"].includes(k)&&v&&!/^https:\/\//.test(v))
          throw Error("备份中的来源地址无效。");
      }
    };
    inspect(packet,"",0);
    for(const url of Object.values(packet.rail.sources||{})){
      if(typeof url!=="string"||!url.startsWith("https://"))throw Error("来源链接必须使用 HTTPS。");
    }
  }
  function verify(packet,imported=false){
    const {rail:data,platforms}=packet;
    const isDay=d=>/^\d{4}-\d\d-\d\d$/.test(d)&&new Date(d).toISOString().slice(0,10)===d;
    if(packet.region!=="fujian"||packet.schema!==1||!isDay(data?.date)||!isDay(data.asof)||platforms?.date!==data.date||
       !Array.isArray(data.trains)||data.trains.length>5000||data.trains.length<1||
       !platforms.stations||!packet.report||!Array.isArray(data.pending)){
      throw Error("运行图备份格式或日期无效。");
    }
    checkLinks(packet);
    const nodes=new Set(Object.keys(window.GEO.nodes)),ids=new Set(),counts={};
    const stations=Object.keys(window.GEO.sites),runs=new Set(),names=new Set();
    if(Object.keys(data.counts).length!==stations.length||stations.some(n=>!Object.hasOwn(data.counts,n)))
      throw Error("车站清单和站场资料不匹配。");
    for(const name of stations)counts[name]=0;
    let through=0;
    for(const t of data.trains){
      if(ids.has(t.id)||!isDay(t.day)||!t.id.startsWith(t.day+"_")||!/^[\w-]+$/.test(t.id)||
         typeof t.id!=="string"||!Array.isArray(t.codes)||!t.codes.length||!t.codes.every(c=>/^[A-Z0-9]+$/.test(c))||!t.paths.length||t.stops.length<2||
         t.pass&&!t.pass.split("/").every(c=>t.codes.includes(c)))throw Error("列车编号、路径或始发日异常。");
      ids.add(t.id);
      const first=(Date.parse(t.day)-Date.parse(data.date))/1000;
      if(first>0||first< -4*86400||t.stops[0][2]<first||t.stops[0][2]>=first+86400||
         !t.paths.some(p=>p.length&&p[0][1]<86400&&p.at(-1)[2]>=0))
        throw Error(t.codes[0]+" 始发日或运行区间与回放日不符。");
      const route=JSON.stringify(t.stops.map(s=>s.slice(0,3)));
      if(runs.has(route))throw Error(t.codes[0]+" 与另一个行程完全重叠。");
      runs.add(route);
      for(const c of t.codes){
        const key=t.day+"_"+c;
        if(names.has(key))throw Error(c+" 在同一始发日重复。");
        names.add(key);
      }
      let last=-Infinity,local=0;
      for(const p of t.paths){
        if(p.length<2)throw Error("列车走线为空。");
        for(const [i,[name,a,b,idx]] of p.entries()){
          if(i+1<p.length&&!Number.isInteger(idx))throw Error("路径索引缺失。");
          if(!nodes.has(name)||!Number.isInteger(a)||!Number.isInteger(b)||b<a||a<=last)
            throw Error(t.codes[0]+" 的线路节点或时序不正确。");
          last=b;
        }
      }
      last=-Infinity;
      for(const [k,[n,a,b,inScope,c,terminal]] of t.stops.entries()){
        if(typeof n!=="string"||!n||n.length>50||/^[=+@-]/.test(n)||!Number.isInteger(a??b)||!Number.isInteger(b??a)||
           (a===null)!==(k===0)||(b===null)!==(k===t.stops.length-1)||(a??b)<=last||(b??a)<(a??b)||
           (c&&!t.codes.includes(c))||(terminal&&!t.codes.includes(terminal)))
          throw Error(t.codes[0]+" 的车站到发记录不正确。");
        last=b??a;
        const called=Object.hasOwn(window.YARD_LAYOUTS,n)&&(a??b)<86400&&(b??a)>=0;
        if(called!==!!inScope)throw Error(t.codes[0]+" 的停靠日期不一致。");
        if(called){
          if(t.paths.reduce((count,p)=>count+p.filter(([name,x,y])=>name===n&&x===(a??b)&&y===(b??a)).length,0)!==1)
            throw Error(t.codes[0]+" 的停站与地图不一致。");
          local++;counts[n]++;
        }
      }
      if(Boolean(t.pass)===Boolean(local))throw Error(t.codes[0]+" 的通过标记有误。");
      if(t.pass)through++;
    }
    if(data.trains.filter(t=>t.transit).length!==data.transit||through!==data.through||stations.some(n=>counts[n]!==Number(data.counts[n])))
      throw Error("到发次数汇总不相符。");
    const keys=Object.keys(window.YARD_LAYOUTS);
    if(Object.keys(platforms.stations).length!==keys.length||keys.some(n=>!Object.hasOwn(platforms.stations,n)))
      throw Error("站场清单不匹配。");
    const levels={};
    for(const [n,st] of Object.entries(platforms.stations)){
      if(!Array.isArray(st.lanes)||new Set(st.lanes).size!==st.lanes.length||st.rows.length!==counts[n])
        throw Error(n+"站停站表不完整。");
      for(const r of st.rows){
        if(!st.lanes.includes(r.p)||!Number.isInteger(r.start)||!Number.isInteger(r.end)||r.start<0||r.end>86400||
           r.start>=r.end||typeof r.note!=="string"||!r.note||
           (r.a!=null&&r.start!==Math.max(0,r.a))||(r.b!=null&&r.a!==r.b&&r.end!==Math.min(r.b,86400))||
           (r.a==null&&(r.start<r.b-600||r.start>=r.b))||(r.b==null&&r.end>r.a+300))
          throw Error(n+"站占用时段异常。");
        if(r.quality==="estimate"){
          if(!/^模拟[1-9]\d*$/.test(r.p)||r.source)throw Error(n+"站面号待核的标记无效。");
        }else if(!["reference","similar"].includes(r.quality)||!/^[1-9]\d?$/.test(r.p)||
            r.source!=="https://crh.lihugang.top/api/v2/timetable/station/"+encodeURIComponent(n))
          throw Error(n+"站站台来源不正确。");
        levels[r.quality]=(levels[r.quality]||0)+1;
      }
    }
    if(Object.keys({...platforms.counts,...levels}).some(k=>(platforms.counts[k]||0)!==(levels[k]||0)))
      throw Error("面号统计不一致。");
    const rail=new Railway(structuredClone(data)),plan=new PlatformPlan(rail,platforms);
    const geo=makeGeography(window.GEO,rail,{labels:[]});
    PassagePlan.attach(plan,geo,rail);
    for(const t of rail.trains)for(const s of t.sections)if(!s.at){
      const speed=3600*s.edge.data.km/(s.b-s.a);
      if(!(speed>0&&speed<355))throw Error(t.codes[0]+" "+s.n+"至"+s.dest+" 速度异常。");
    }
    for(const [n,st] of Object.entries(platforms.stations))for(const r of st.rows){
      if(rail.byId.get(r.id)?.name!==r.code)throw Error(n+"站车次和站台记录不符。");
    }
    if(!data.trains.some(t=>!t.pass)||data.trains.length-through<450||Object.values(counts).filter(Boolean).length<75||
       ["福州","厦门北","福州南","莆田"].some(n=>counts[n]<150))
      throw Error("省内客运或主要车站数据异常，未保存。");
    return {rail,plan,geo};
  }
  // Match by service day and identity or alias. An extra train cannot offset a lost call.
  function protect(before,after){
    const byId=new Map(),byCode=new Map();
    for(const t of after.trains){
      byId.set(t.id,t);
      for(const c of t.codes)byCode.set(t.day+"_"+c,t);
    }
    for(const t of before.trains){
      const other=byId.get(t.id)||t.codes.map(c=>byCode.get(t.day+"_"+c)).find(Boolean);
      const calls=other?.stops.filter(s=>s[3]).map(s=>s[0])||[];
      let start=0;
      for(const [name,,,inside] of t.stops){
        if(!inside)continue;
        start=calls.indexOf(name,start)+1;
        if(!start)break;
      }
      if(!other||!t.pass&&!start)
        throw Error(t.day+" 始发的 "+t.codes[0]+" 行程或停站减少，已保留旧版。");
    }
  }
  function checkUpdate(packet,baseline,previous){
    const {rail,report}=packet;
    if(report.invalid.length||report.issues.length)
      throw Error("存在异常时刻或缺失线路，已保留原数据。");
    if(rail.date===baseline.date)protect(baseline,rail);
    else if(report.missingDays.length)
      throw Error("缺少 "+report.missingDays.join("、")+" 始发资料，无法核全跨夜行程。");
    if(previous)protect(previous.rail,rail);
    if(rail.date!==baseline.date){
      if(!Number.isFinite(Date.parse(report.published.compass))||!Number.isFinite(Date.parse(report.published.panorama))||
         !report.calendar.some(c=>c.day===rail.date)||report.calendar.some(c=>c.departures<8000||
           c.listed<c.departures*.9||c.listed>c.departures)||
         report.matched<rail.trains.length*.8)
        throw Error("两份来源相互印证的行程不足，已保留原数据。");
      for(const [n,count] of Object.entries(baseline.counts)){
        if(count>0&&rail.counts[n]<Math.max(1,Math.floor(count*.6)))throw Error(n+"站记录异常减少，已保留原数据。");
      }
    }
    report.departureCounts=[0,1,2,3,4].map(i=>rail.trains.filter(t=>!t.pass&&t.day===DailyFeed.add(rail.date,-i)).length);
    if(report.departureCounts[0]<430||report.departureCounts[1]<9||!report.departureCounts[2])
      throw Error("省内跨日车次覆盖不足，已保留原数据。");
    if(previous?.report?.published){
      for(const key of ["compass","panorama"]){
        const old=previous.report.published[key],fresh=report.published[key];
        if(old&&(!fresh||Date.parse(fresh)<Date.parse(old))&&rail.date!==baseline.date)
          throw Error("来源版本早于已保存数据，保留本地版。");
      }
    }
    return true;
  }
  // The same ordered data are reviewed offline and checked before every import or save.
  // Ignore update times, route indexes added by the UI and network progress metadata.
  function fingerprintInput({rail,platforms}){
    const cmp=([a],[b])=>a<b?-1:a>b?1:0;
    const trains=rail.trains.map(t=>[t.id,t.day,t.codes,t.src,t.stops,t.paths,t.pass,t.transit]).sort(cmp);
    const stations=Object.keys(platforms.stations).sort().map(n=>{
      const s=platforms.stations[n];
      return [n,s.lanes,s.rows.map(r=>[r.id,r.k,r.a,r.b,r.start,r.end,r.p,r.quality,r.source,r.note]).sort(cmp)];
    });
    const pending=rail.pending.map(t=>[t.code,t.from,t.to,t.reason,t.stops]).sort(cmp);
    return JSON.stringify([rail.date,trains,stations,pending]);
  }
  async function checkEvidence(packet){
    const {date,baseline}=packet.rail;
    if(baseline&&date!=="2027-01-01")throw Error("同期快照日期异常。");
    const expected=dailyProofs.coverage[date+(baseline?"#baseline":"")];
    if(!expected){
      if(pinnedDays.includes(date))throw Error("预设版核验清单缺失。");
      return false;
    }
    const input=new TextEncoder().encode(fingerprintInput(packet));
    const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",input));
    const sha=Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("");
    if(sha!==expected.sha256)throw Error("与 "+date+" 已核的车次、时刻、路径或站台清单不符，未替换原数据。");
    return true;
  }
  return {baseline,pack,verify,protect,checkUpdate,checkEvidence,fingerprintInput};
})();
