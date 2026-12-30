"use strict";
// 纯数据接口。浏览器负责下载，Node 可以直接将返回值写入文件。
(function(root){
  const commonJS=typeof module==="object"&&module.exports;
  const env=()=>typeof window==="object"?window:root;
  const encoder=new TextEncoder();
  const DAY=86400;
  const dateMs=day=>{
    const n=Date.parse(day+"T00:00:00Z");
    if(!Number.isFinite(n)||new Date(n).toISOString().slice(0,10)!==day)throw Error("日期无效 "+day);
    return n;
  };
  const point=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&
    p[0]>=70&&p[0]<=136&&p[1]>=15&&p[1]<=56; // 覆盖本项目全程停站，拒绝经纬颠倒和零坐标。
  function field(value){
    const s=String(value??"");
    return /[",\r\n]/.test(s)?'"'+s.replaceAll('"','""')+'"':s;
  }
  const row=values=>values.map(field).join(",")+"\r\n";
  const pad=n=>String(n).padStart(2,"0");
  // GTFS 小时从始发日零点连续计数，跨夜、跨两夜均不折回 00。
  const clock=t=>[Math.floor(t/3600),Math.floor(t/60)%60,t%60].map(pad).join(":");

  // ZIP 的 STORE 模式无需压缩库，固定时间字段保证同一版的导出可逐字节比对。
  const crcTable=Uint32Array.from({length:256},(_,i)=>{
    for(let bit=0;bit<8;bit++)i=(i>>>1)^((i&1)?0xedb88320:0);
    return i;
  });
  function crc32(bytes){
    let crc=0xffffffff;
    for(const b of bytes)crc=(crc>>>8)^crcTable[(crc^b)&255];
    return (crc^0xffffffff)>>>0;
  }
  function zip(files,notice){
    const entries=Object.entries(files).map(([name,rows])=>({
      name:encoder.encode(name),bytes:encoder.encode(rows.map(row).join(""))
    }));
    const comment=encoder.encode(notice);
    const length=entries.reduce((n,e)=>n+76+2*e.name.length+e.bytes.length,22+comment.length);
    if(length>0xffffffff||comment.length>65535)throw Error("数据超出 ZIP 格式上限");
    const out=new Uint8Array(length),view=new DataView(out.buffer);
    let pos=0;
    const u16=n=>{view.setUint16(pos,n,true);pos+=2;};
    const u32=n=>{view.setUint32(pos,n,true);pos+=4;};
    const put=data=>{out.set(data,pos);pos+=data.length;};
    function header(e){
      u16(20);u16(0x800);u16(0);u16(0);u16(0x21);
      u32(e.crc);u32(e.bytes.length);u32(e.bytes.length);u16(e.name.length);u16(0);
    }
    for(const e of entries){
      e.offset=pos;e.crc=crc32(e.bytes);
      u32(0x04034b50);header(e);put(e.name);put(e.bytes);
    }
    const start=pos;
    for(const e of entries){
      u32(0x02014b50);u16(20);header(e);u16(0);u16(0);u16(0);u32(0);u32(e.offset);put(e.name);
    }
    const size=pos-start;
    u32(0x06054b50);u16(0);u16(0);u16(entries.length);u16(entries.length);
    u32(size);u32(start);u16(comment.length);put(comment);
    return out;
  }

  function gtfs(rail,coords=env().STOP_COORDS||(commonJS&&require("./stop-coords.js")),{onlyCalls=false}={}){
    if(!coords)throw Error("缺少车站坐标表");
    const midnight=dateMs(rail.data.date);
    const stations=new Map(),routes=new Map(),dates=new Set(),ids=new Set(),missing=new Set();
    const times=[["trip_id","arrival_time","departure_time","stop_id","stop_sequence","pickup_type","drop_off_type"]];
    const trips=[["route_id","service_id","trip_id","trip_headsign","trip_short_name"]];

    function station(name){
      if(typeof name!=="string"||!name.trim())throw Error("客运站名为空");
      if(stations.has(name))return stations.get(name)[0];
      const xy=coords[name];
      if(!point(xy)){missing.add(name);return "";}
      // 由站名生成稳定 ID，避免同一车站多电报码或更新后排序改变。
      const id="s"+Array.from(name,c=>c.codePointAt(0).toString(16)).join("_");
      stations.set(name,[id,name,xy[1],xy[0]]);
      return id;
    }
    for(const tr of rail.trains){
      if(onlyCalls&&tr.pass)continue;
      if(!tr.id||ids.has(tr.id)||tr.stops.length<2)throw Error("行程重复或不完整 "+tr.id);
      ids.add(tr.id);
      const code=tr.codes.join("/");
      const offset=(midnight-dateMs(tr.day))/1000,day=tr.day.replaceAll("-","");
      const route="CR_"+tr.codes.join("_");
      dates.add(day);
      if(!routes.has(route))routes.set(route,[route,"CR",code,tr.start+"—"+tr.end,2]);
      trips.push([route,"d"+day,tr.id,tr.end,code]);
      let last=-1;
      tr.stops.forEach(([name,arr,dep],i)=>{
        const first=i===0,terminal=i===tr.stops.length-1;
        if((arr==null)!==first||(dep==null)!==terminal)throw Error("缺少到发时刻 "+tr.id+" "+name);
        const a=(arr??dep)+offset,b=(dep??arr)+offset;
        if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||a<=last||b<a||first&&a>=DAY)
          throw Error("始发日期或全程时序错误 "+tr.id+" "+name);
        last=b;
        times.push([tr.id,clock(a),clock(b),station(name),i+1,terminal?1:0,first?1:0]);
      });
    }
    if(!ids.size)throw Error("没有可导出的客运行程");
    if(missing.size)throw Error("缺少有效的车站坐标："+[...missing].join("、"));
    return zip({
      "agency.txt":[["agency_id","agency_name","agency_url","agency_timezone","agency_lang"],
        ["CR","中国国家铁路集团有限公司","https://www.12306.cn/","Asia/Shanghai","zh-CN"]],
      "stops.txt":[["stop_id","stop_name","stop_lat","stop_lon"],...stations.values()],
      "routes.txt":[["route_id","agency_id","route_short_name","route_long_name","route_type"],...routes.values()],
      "trips.txt":trips,
      "stop_times.txt":times,
      "calendar_dates.txt":[["service_id","date","exception_type"],...[...dates].sort().map(d=>["d"+d,d,1])]
    },["福建铁路 "+rail.data.date+" 客运计划节选，非官方发布。",rail.data.notice,
       ...Object.values(rail.data.sources||{}),
       "站点坐标由 Jeremy Gao / wensimehrp 的 GTFS 提取、合并及补充，CC BY 4.0。",
       "https://github.com/wensimehrp/chinese-railway-gtfs/releases/tag/gtfs-20261226-081537",
       "https://creativecommons.org/licenses/by/4.0/",
       "© OpenStreetMap contributors https://www.openstreetmap.org/copyright"].filter(Boolean).join("\n"));
  }

  function checkPlan(rail,plan){
    if(plan?.date!==rail.data.date||plan.records.some(c=>rail.byId.get(c.tr.id)!==c.tr))
      throw Error("站台方案与运行图不匹配");
  }

  // 与地图共用有向片段编号。读取原始经纬度，避免将屏幕投影坐标写入 GIS。
  function geojson(rail,geo=env().GEO,plan,works=env().RAIL_WORKS){
    if(!geo?.parts&&geo?.sites===env().GEO?.sites)geo=env().GEO;
    if(!geo?.parts||!geo.nodes||!geo.edges)throw Error("请先加载 WGS84 轨道数据");
    if(!Array.isArray(works))throw Error("请先加载在建铁路补充数据");
    if(plan)checkPlan(rail,plan);
    const features=[];
    function add(id,type,coordinates,properties){
      features.push({type:"Feature",id,geometry:{type,coordinates},properties});
    }
    for(const [name,xy] of Object.entries(geo.nodes)){
      if(!point(xy))throw Error("节点坐标错误 "+name);
      const site=geo.sites[name],station=rail.byStation[name],events=plan?.stations[name]?.passages;
      const [city,code,,category,lines,osmId,source]=site||[];
      const count=kind=>events?.filter(p=>p.kind===kind).length??null;
      add("node:"+name,"Point",xy,{name,kind:!site?"boundary":category==="线路所"?"junction":"station",
        category,city,code,lines,osmId,source,calls:station?.calls.length??null,
        passes:count("inside"),bypasses:count("outside"),near:count("near")});
    }

    function unpack(raw,label){
      const coords=[];
      for(let j=0;j<raw.length;j+=2)coords.push([raw[j],raw[j+1]]);
      if(coords.length<2||!coords.every(point))throw Error("轨道片段坐标错误 "+label);
      return coords;
    }
    // 按线路及图层归组，保留全部正线、联络线、站线和未用于当日回放的轨道。
    const groups=new Map(),parts=geo.parts.map((part,i)=>{
      if(!i)return null;
      const [style,name,raw]=part,coords=unpack(raw,i);
      const key=style+":"+name;
      if(!groups.has(key))groups.set(key,{style,name,indices:[],paths:[]});
      const group=groups.get(key);
      group.paths.push(coords);group.indices.push(i);
      return coords;
    });
    for(const [key,{style,name,indices,paths}] of groups)
      add("track:"+key,"MultiLineString",paths,{name,kind:"track",style,parts:indices});

    // 补充的 OSM way 不参与客车选路或片段编号。每条单列以保留源对象。
    const workIds=new Set();
    for(const {id,name,coords} of works){
      if(!Number.isSafeInteger(id)||id<=0||workIds.has(id))throw Error("在建铁路编号异常 "+id);
      workIds.add(id);
      add("construction:"+id,"LineString",unpack(coords,id),{name,kind:"construction",style:6,
        status:"在建",osmId:id,source:"https://www.openstreetmap.org/way/"+id});
    }

    const counts=geo.edges.map(()=>[0,0]);
    for(const tr of rail.trains)for(const s of tr.sections){
      if(s.at||s.b<=0||s.a>=DAY)continue;
      const e=geo.edges[s.edgeId],reverse=e?.b===s.n;
      if(!e||e[reverse?"a":"b"]!==s.dest||e[reverse?"b":"a"]!==s.n)
        throw Error("运行区段与轨道不符 "+tr.id);
      counts[s.edgeId][reverse?1:0]++;
    }
    const same=(p,q)=>p[0]===q[0]&&p[1]===q[1];
    geo.edges.forEach(({a,b,line,km,parts:route},i)=>{
      // 站点坐标用于标注，不是轨道顶点。仅按有向片段拼接，任何断点均需回源修复。
      const pts=[];
      function append(p){
        const q=pts.at(-1);
        if(!q||!same(p,q))pts.push(p);
      }
      for(const part of route){
        const path=parts[Math.abs(part)];
        if(!Number.isInteger(part)||!path)throw Error("缺少轨道片段 "+part);
        if(pts.length&&!same(pts.at(-1),part>0?path[0]:path.at(-1)))
          throw Error("轨道片段不连续 "+a+"—"+b+" 区段 "+i+" 片段 "+part);
        if(part>0)path.forEach(append);
        else for(let j=path.length-1;j>=0;j--)append(path[j]);
      }
      if(!geo.nodes[a]||!geo.nodes[b]||pts.length<2||!(km>0))throw Error("区段数据错误 "+a+"—"+b);
      add("edge:"+i,"LineString",pts,{from:a,to:b,kind:"edge",name:line.join("/"),lines:line,
        parts:route,meters:Math.round(km*1000),forward:counts[i][0],reverse:counts[i][1]});
    });
    return JSON.stringify({type:"FeatureCollection",date:rail.data.date,
      credit:"© OpenStreetMap contributors https://www.openstreetmap.org/copyright (ODbL 1.0)",
      source:"https://download.geofabrik.de/asia/china/fujian/fujian-261225.osm.pbf",features});
  }

  function csv(rail,plan){
    checkPlan(rail,plan);
    const entries=[],date=rail.data.date,base=dateMs(date);
    const stamp=t=>t==null?"":new Date(base+Math.floor(t)*1000).toISOString().slice(0,19)+"+08:00";
    const header=["展示日期","行程ID","始发日期","全程车次","车站","类型","全程站序","到达车次","开车车次","通过车次",
      "计划到达","计划开车","推算通过","站场","站台面","对应股道","站台依据","占用开始","占用结束","占用时间依据",
      "模拟通道","来自节点","去往节点","邻近线路","距站点约米","轨道片段","计划来源","备注","站台参考链接"];
    const kinds={inside:"站内通过",outside:"站外绕行",near:"附近待核"};
    function emit(t,tr,name,kind,values){
      // 外部更新表的文本按字面量打开，避免表格程序将其解析为公式。
      const fields={展示日期:date,行程ID:tr.id,始发日期:tr.day,全程车次:tr.name,车站:name,类型:kind,计划来源:tr.src,...values};
      const clean=header.map(key=>{
        const v=fields[key];
        return typeof v==="string"&&/^\s*[=+\-@]/.test(v)?"'"+v:v;
      });
      entries.push({t,key:tr.key,text:row(clean)});
    }
    for(const c of plan.records){
      const layout=plan.stations[c.name].layout,assigned=c.level!=="model";
      const position=assigned?{
        站场:plan.constructor.field(layout,c.face),站台面:c.face,对应股道:layout.physical.find(r=>r.face===c.face)?.track,
        占用开始:stamp(c.from),占用结束:stamp(c.until),占用时间依据:c.a==null||c.b==null?"整备推算":"计划停站",
        站台参考链接:c.ref.map(r=>r.source).join(" | ")
      }:{模拟通道:c.face};
      emit(c.time,c.tr,c.name,plan.constructor.timeLabel(c),{
        全程站序:c.k+1,到达车次:c.a==null?"":c.inbound,开车车次:c.b==null?"":c.code,
        计划到达:stamp(c.a),计划开车:stamp(c.b),站台依据:plan.constructor.label(c),备注:c.reason,...position
      });
    }
    for(const station of Object.values(plan.stations)){
      if(station.layout.section&&!station.passages)throw Error("请先关联通过记录 "+station.name);
      for(const p of station.passages||[]){
        if(!(p.t>=0&&p.t<DAY)||rail.byId.get(p.tr.id)!==p.tr||!kinds[p.kind]||station.name!==p.name)
          throw Error("通过记录与运行图不匹配 "+station.name);
        emit(p.t,p.tr,p.name,kinds[p.kind],{通过车次:p.code,推算通过:stamp(p.t),来自节点:p.from,
          去往节点:p.to,邻近线路:p.line,距站点约米:p.meters,轨道片段:p.part,备注:"通过时间与位置为推算值"});
      }
    }
    entries.sort((a,b)=>a.t-b.t||a.key-b.key);
    return "\ufeff"+row(header)+entries.map(e=>e.text).join("");
  }

  const api={gtfs,geojson,csv};
  if(commonJS)module.exports=api;
  else env().RailExchange=api;
})(globalThis);
