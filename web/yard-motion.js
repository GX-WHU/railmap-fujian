"use strict";
// Every pose is a function of the replay clock, including after a seek or a speed change.
const YardMotion=(()=>{
  const {yardDirections, yardEnds}=window;
  const plan=PlatformPlan;
  const cache=new WeakMap();
  const byTime=(a,b)=>a.start-b.start;
  const passLabel=kind=>kind==="inside"?"站内":kind==="outside"?"站外":"附近";
  const passTitle=kind=>typeof PassagePlan!=="undefined"?PassagePlan.kindLabel[kind]:
    kind==="inside"?"站内通过":kind==="outside"?"站外绕行":"附近待核";
  function passColor(kind,light){
    if(kind==="inside")return light?"#813f9e":"#dfafff";
    if(kind==="outside")return light?"#4c57ad":"#afbbff";
    return light?"#536474":"#b1c2d1";
  }
  function schedule(station,bypass){
    const passRows=station.passRows;
    const saved=cache.get(station);
    if(saved&&saved.passRows===passRows)return saved;
    const moves=[],starts=[],minutes=new Map(),lanes=new Map();
    // Passing trains use their own directional lanes. Preserve clipped fractional
    // times from the route model even when two trains pass in the same second.
    for(const row of passRows||[]){
      lanes.set(row.key,row.items);
      for(const b of row.items){
        moves.push({b,face:row.key,arrive:b.dir,depart:b.dir,start:b.start,end:b.end});
      }
    }
    for(const [face,list] of station.assigned){
      const lane=list.map(c=>{
        const {arrive,depart}=yardDirections(c);
        const buffer=Math.min(90,(c.until-c.from)*.36);
        const stop=c.a??c.from+buffer,leave=c.b??c.until-buffer;
        // Do not show a train at both ends of a very short journey.
        const prev=c.tr.stops[c.k-1]?.[2],next=c.tr.stops[c.k+1]?.[1];
        const approach=c.a===null?buffer:Math.min(90,(stop-(prev??stop-180))*.5);
        const exit=c.b===null?buffer:Math.min(90,((next??leave+180)-leave)*.5);
        return {face,c,arrive,depart,stop,leave,start:stop-approach,end:leave+exit};
      });
      lane.forEach((v,i)=>{
        const prev=lane[i-1];
        if(prev&&prev.end>v.start){
          // Adjacent movements on one track share the available gap.
          prev.end=v.start=(prev.leave+v.stop)/2;
        }
        moves.push(v);
      });
    }
    moves.sort(byTime);
    for(const v of moves){
      if(v.b)starts.push({start:v.start,v});
      else {
        if(v.c.a!==null)starts.push({start:v.start,v});
        if(v.c.b!==null)starts.push({start:v.leave,v});
      }
      for(let m=Math.max(0,Math.floor(v.start/60));m*60<Math.min(86400,v.end);m++){
        if(!minutes.has(m))minutes.set(m,[]);
        minutes.get(m).push(v);
      }
    }
    const result={moves,starts:starts.filter(e=>e.start>=0&&e.start<86400).sort(byTime),minutes,
      passRows,lanes,passes:station.passages||[],bypass};
    cache.set(station,result);
    return result;
  }
  // Cruise at the edge, brake to a standstill at the stopping point.
  const run=u=>u*u*(1.6-.6*u);
  function pose(v,t,only=false){
    if(t<v.start||t>=v.end)return null;
    const {c,b,stop,leave,arrive,depart}=v;
    if(b){
      if(only)return null;
      const dt=t-b.t;
      const offset=dt===0?0:depart*dt/(dt<0?b.t-v.start:v.end-b.t);
      return {v,phase:"通过",direction:depart,offset,code:b.code};
    }
    if(only&&(c.level==="model"||!plan.at(c,t,true)))return null;
    if(!only&&t<stop){
      const u=(stop-t)/(stop-v.start);
      return {v,phase:c.a===null?"调入":"进站",direction:arrive,offset:-arrive*run(u),code:c.inbound};
    }
    if(!only&&t>=leave){
      const u=(t-leave)/(v.end-leave);
      return {v,phase:c.b===null?"调出":"出站",direction:depart,offset:depart*run(u),code:c.code};
    }
    return {v,phase:"停靠",direction:depart,offset:0,code:c.code};
  }
  function frames(schedule,t,only){
    const visible=[];
    for(const move of schedule.minutes.get(Math.floor(t/60))||[]){
      const p=pose(move,t,only);
      if(p)visible.push(p);
    }
    return visible;
  }
  // Direction arrows are a separate layer. Reuse an independent running
  // line only for the matching corridor. Never borrow a platform face.
  const rowCache=new WeakMap();
  function rows(station,only=false){
    const passes=station.passRows||[];
    const old=rowCache.get(station);
    if(old&&old.passes===passes)return only?old.sourced:old.tracks;
    const {physical,extras}=station.layout;
    const pending=new Set(passes);
    const tracks=physical.map((r,index)=>{
      const lane=r.via&&passes.find(p=>pending.has(p)&&p.kind==="inside"&&p.line===r.via&&p.dir===r.dir);
      if(lane)pending.delete(lane);
      return {...r,...lane,physical:true,index};
    });
    const depot=station.layout.section?.storage;
    if(depot)tracks.splice(depot.after,0,...depot.ways.map((way,k)=>({storage:true,way,k})));
    for(const pass of pending)tracks.push({...pass,aux:true});
    for(const face of extras)tracks.push({face,aux:true,model:face.startsWith("模拟")});
    const sourced=tracks.filter(r=>!r.model);
    rowCache.set(station,{passes,tracks,sourced});
    return only?sourced:tracks;
  }
  function grid(station,h,mini,only=false){
    const tracks=rows(station,only);
    const header=mini?22:41;
    const row=Math.min(mini?40:58,(h-header-(mini?6:10))/Math.max(1,tracks.length+.5));
    const top=header+Math.max(0,(h-header-(mini?6:10)-row*tracks.length)/2);
    return {tracks,row,top,mid:i=>top+row*(i+.5)};
  }
  function straight(left,right,y){
    const path=new Path2D(),length=right-left;
    path.moveTo(left,y);path.lineTo(right,y);
    return {point:s=>[left+s,y],center:length/2,length,path,y};
  }
  function color(c,light){
    if(c.level==="model")return light?"#32659f":"#96c5ff";
    if(c.similar)return light?"#995217":"#ffbb72";
    return light?"#006e69":"#45cfba";
  }
  return {schedule,pose,frames,rows,grid,straight,yardEnds,color,passLabel,passTitle,passColor};
})();
if(typeof module!=="undefined")module.exports=YardMotion;

class YardStage {
  constructor(canvas,station,bypass,mini=false){
    this.canvas=canvas;
    this.ctx=canvas.getContext("2d");
    this.station=station;
    this.schedule=YardMotion.schedule(station,bypass);
    this.mini=mini;
    this.back=document.createElement("canvas");
    this.hits=[];
    this.paths=new Map();
    this.cars=new Map();
  }
  layout(w,h,scale,light,only=false){
    const {station,mini,canvas,back}=this,l=station.layout;
    this.w=w;this.h=h;this.scale=scale;this.light=light;this.only=only;
    canvas.width=back.width=Math.ceil(w*scale);
    canvas.height=back.height=Math.ceil(h*scale);
    const g=back.getContext("2d");
    g.setTransform(scale,0,0,scale,0,0);
    this.ctx.setTransform(scale,0,0,scale,0,0);
    this.cars.clear();this.paths.clear();this.last=null;
    const {row,top,tracks,mid}=YardMotion.grid(station,h,mini,only);
    this.row=row;
    const compact=w<410||mini;
    const left=this.left=mini?25:43,right=this.right=w-(mini?8:14),run=right-left;
    const ink=light?"#264358":"#c6d8e8",soft=light?"#577182":"#a1b8cb";
    const bg=light?"#fbfcfd":"#101e2c",edge=light?"#dfe7eb":"#2d4053",header=light?"#f0f5f7":"#182c40";
    g.fillStyle=bg;g.fillRect(0,0,w,h);
    g.fillStyle=header;g.fillRect(0,0,w,mini?19:35);
    const write=(str,x,y,size,align="center",color=soft,bold=false)=>{
      g.font=(bold?"600 ":"400 ")+size+'px "Segoe UI","Microsoft YaHei UI",sans-serif';
      g.textAlign=align;g.textBaseline="middle";g.fillStyle=color;g.fillText(str,x,y);
    };
    const [west,east]=YardMotion.yardEnds(station.name);
    const hy=mini?10:18,fs=mini?10:compact?11:12;
    write("‹ "+west,left+2,hy,fs,"left");
    write(east+" ›",right-2,hy,fs,"right");
    if(!mini)write("台面",21,hy,12);
    if(run>335)write(station.name+"站",(left+right)/2,hy,fs,"center",ink,true);
    const faceY=this.faceY=new Map();
    const rail=mini?1.55:3.6;
    const railInk=light?"#7e96a6":"#718a9f";
    const amber=light?"#be8225":"#f1c16b";
    const depot=l.section?.storage,extra=depot?.ways.length||0;
    const seam=l.physical.length+extra;
    this.passLabels=[];
    tracks.forEach((r,i)=>{
      const y=mid(i);
      if(r.storage){
        // The storage sidings end at buffers on the northeast side. The
        // southwest ladder is omitted, as are other station throat switches.
        const base=light?"#7c694b":"#d7bf99";
        g.fillStyle=light?"#f7f3eb":"#302c26";g.fillRect(0,y-row*.5,w,row+.25);
        const cap=left+run*(.24+r.k*.025);
        g.strokeStyle=base;g.lineWidth=mini?1.6:3.2;
        g.beginPath();g.moveTo(cap,y);g.lineTo(right,y);g.stroke();
        if(!mini){
          g.strokeStyle=light?"#f7f3eb":"#302c26";g.lineWidth=1.55;g.stroke();
        }
        const spread=Math.min(row*.26,mini?3:6);
        g.strokeStyle=base;g.lineWidth=mini?1.4:2.7;
        g.beginPath();g.moveTo(cap,y-spread);g.lineTo(cap,y+spread);g.stroke();
        if(r.k===1)write("存车",mini?19:35,y,mini?9:12,"center",base,true);
        return;
      }
      const tint=r.pass?YardMotion.passColor(r.kind,light):r.aux?(light?"#32659f":"#96c5ff"):null;
      const line=YardMotion.straight(left,right,y);
      line.tint=tint;line.aux=r.aux;
      this.paths.set(r.key||r.face||"track:"+i,line);
      if(r.face)faceY.set(r.face,y);
      if(r.aux||r.pass){
        g.fillStyle=tint+(r.aux?"10":"08");g.fillRect(0,y-row*.5,w,row);
      }
      if(i===seam&&i){
        g.fillStyle=edge;g.fillRect(0,y-row*.5,w,1.5);
      }
      const tag=r.pass?(mini?YardMotion.passLabel(r.kind).at(-1):YardMotion.passLabel(r.kind))+(r.dir>0?"→":"←"):
        r.face?laneShort(r.face):r.unknown?"?":r.main?"正":mini?"—":"无台";
      write(tag,mini?11:21,y,mini?Math.min(row-.4,10):r.face?13:11,"center",tint||(r.face?ink:soft),true);
      // Solid double rails are reserved for actual tracks. Unplaced timetable
      // entries use dashed guides, so they cannot change the yard's track count.
      g.save();
      if(r.aux){
        g.strokeStyle=tint+"82";g.lineWidth=1.1;g.setLineDash([5,5]);g.stroke(line.path);
      }else{
        g.strokeStyle=r.main?(light?"#596f82":"#9ab3c7"):railInk;
        g.lineWidth=rail;g.stroke(line.path);
        if(!mini){
          g.strokeStyle=bg;g.lineWidth=rail-1.8;g.stroke(line.path);
          g.beginPath();g.strokeStyle=railInk;g.lineWidth=.65;
          for(let x=left+4;x<right;x+=10){g.moveTo(x,y-2.8);g.lineTo(x,y+2.8);}
          g.stroke();
        }
      }
      g.restore();
      if(r.pass||r.aux||r.track){
        const msg=r.pass?(r.track?r.track+" 道 · ":"")+r.pass:r.aux?r.model?"计划停站 · 面号待核":"面号有记录 · 位置待核":r.track+" 道";
        if(!mini||r.pass)this.passLabels.push({line,text:msg,y,color:tint||soft});
      }
    });
    // Platform position is specified at a track boundary. Mark only the
    // boarding edge on a side platform, and both edges on an island.
    for(const p of l.platforms){
      const at=p.at+(depot&&p.at>depot.after?extra:0);
      const y=top+(at+(p.paired ? .14*p.edges[0] : 0))*row;
      const ph=Math.min(mini?5.5:16,row*(p.paired ? .19 : .32));
      const x=left+.205*run,width=.59*run;
      g.beginPath();g.roundRect(x,y-ph/2,width,ph,Math.min(3,ph/2));
      g.fillStyle=light?"#cddce3":"#486276";g.fill();
      g.fillStyle=amber;
      for(const d of p.edges)g.fillRect(x+2,y+d*(ph/2-Math.min(1.8,ph*.22))-.6,width-4,1.2);
      if(!mini&&ph>=12){
        const faces=p.edges.map(d=>tracks[at+(d<0?-1:0)]?.face||"?");
        write(faces.join(" / "),(left+right)/2,y,10,"center",light?"#314f62":"#f0f7fa",true);
      }
    }
    if(!mini&&run>275){
      for(const group of l.groups){
        const ys=group.faces.map(f=>faceY.get(f)).filter(y=>y!=null);
        if(!ys.length||group.name==="模拟")continue;
        const x=left+run*.07,y=(ys[0]+ys.at(-1))/2;
        g.fillStyle=header;g.beginPath();g.roundRect(x-22,y-8,44,16,3);g.fill();
        write(group.name,x,y,10.5,"center",soft,true);
      }
    }
    // Keep captions clear of platforms even at the smallest row height.
    for(const {text,y,color,line} of this.passLabels){
      const size=mini?Math.min(row-1,10):11;
      const width=Math.min(run-4,text.length*size+16);
      const height=Math.min(row*.63,size+5);
      const x=(left+right-width)/2;
      line.caption=[x,y-height/2,width,height];
      g.fillStyle=bg;g.fillRect(...line.caption);
      write(text,(left+right)/2,y,size,"center",color);
    }
    if(!tracks.length)write("站场资料待核 · 无当日客运记录",w/2,h/2,fs);
    else if(!seam&&!mini&&top>83)write("站台位置待核 · 以下只列车次记录",w/2,top-22,12);
    g.fillStyle=edge;g.fillRect(w-1,0,1,h);
  }
  draw(t,only=false){
    const {canvas,mini,ctx}=this;
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h)return;
    const scale=Math.min(2,devicePixelRatio||1),light=isLight();
    if(w!==this.w||h!==this.h||scale!==this.scale||light!==this.light||only!==this.only)this.layout(w,h,scale,light,only);
    const visible=YardMotion.frames(this.schedule,t,only);
    const moving=visible.some(p=>p.phase!=="停靠");
    const key=moving?null:visible.map(p=>p.v.c.key).join("/");
    if(!moving&&key===this.last)return;
    this.last=key;
    ctx.drawImage(this.back,0,0,w,h);
    this.hits=[];
    ctx.save();
    ctx.beginPath();ctx.rect(this.left,mini?19:35,this.right-this.left,h);ctx.clip();
    for(const p of visible)if(p.phase!=="停靠"||this.paths.get(p.v.face)?.caption){
      const line=this.paths.get(p.v.face);
      if(line.caption){
        ctx.fillStyle=light?"#fbfcfd":"#101e2c";ctx.fillRect(...line.caption);
      }
      if(line.aux)ctx.setLineDash([5,5]);
      ctx.strokeStyle=(line.tint||YardMotion.color(p.v.c,light))+"88";
      ctx.lineWidth=line.aux?1.5:mini?2.4:4;ctx.stroke(line.path);
      if(line.aux)ctx.setLineDash([]);
    }
    for(const pose of visible)this.train(pose);
    ctx.restore();
    for(const {v} of visible){
      if(!v.c||!PlatformPlan.at(v.c,t,only))continue;
      const y=this.faceY.get(v.face);
      const hw=mini?9:16,hh=mini?Math.min((this.row-.5)/2,7):10;
      const x=mini?11:21;
      ctx.fillStyle=YardMotion.color(v.c,light);
      ctx.beginPath();ctx.roundRect(x-hw,y-hh,2*hw,2*hh,3);ctx.fill();
      ctx.fillStyle=light?"white":"#061b2b";
      ctx.font='600 '+(mini?Math.min(this.row-.6,10):13)+'px "Segoe UI",sans-serif';
      ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillText(laneShort(v.face),x,y);
    }
  }
  hit(x,y){
    return this.hits.findLast(v=>x>=v.x&&x<=v.x+v.w&&y>=v.y&&y<=v.y+v.h);
  }

  train(pose){
    const {v}=pose;
    const color=this.paths.get(v.face).tint||YardMotion.color(v.c,this.light);
    StockPaint.train(this,pose,.59,color);
  }
}
