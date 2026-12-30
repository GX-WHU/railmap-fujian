"use strict";
// Equirectangular, kilometres. Geometry is shared across all maps and all trains.
const project=([lon,lat])=>[(lon-118.22)*100,(25.92-lat)*111.2];
const trackLines=s=>s.reverse?s.edge.data.line.slice().reverse():s.edge.data.line;
const LINE_ALIAS={"甬广高速线":"福厦高铁","杭深线":"温福 · 福厦 · 厦深铁路","合福高速线":"合福高铁","龙龙高速线":"龙岩至武平","南龙线":"南三龙铁路","龙漳线":"龙厦铁路","昌福线":"向莆铁路","永莆线":"向莆铁路","建化线":"浦梅铁路","清冠线":"浦梅铁路","福平线":"福平铁路","雪肖线":"湄洲湾南岸","漳泉线":"漳泉肖铁路"};
const ink=(i,light)=>light?["#115e9d","#09857c","#7060ae","#697e90","#688498","#9fa9ae","#d07a2e","#8e7973"][i]:
  ["#63c5ff","#42c7b1","#bc9cf8","#8295af","#7296ab","#576a80","#f2b164","#b69283"][i];
function shape(pts,area=false){
  const path=new Path2D();
  let x1=Infinity,x2=-Infinity,y1=Infinity,y2=-Infinity;
  for(const [x,y] of pts){
    if(x1===Infinity)path.moveTo(x,y);else path.lineTo(x,y);
    x1=Math.min(x1,x);x2=Math.max(x2,x);y1=Math.min(y1,y);y2=Math.max(y2,y);
  }
  if(area)path.closePath();
  return {path,x1,x2,y1,y2};
}
function coordsList(a){
  const out=[];
  for(let i=0;i<a.length;i+=2)out.push(project([a[i],a[i+1]]));
  return out;
}
// Only join ends that share a point in the source. Never snap tracks by distance.
// Level 0 retains all passenger paths. Level 1 adds named sidings, level 2 the yard detail.
// Within a group of sidings, prune a spanning forest back to the points where visible
// rail enters the group. This keeps the connections even when yard detail is hidden.
const trackLevelCache=new WeakMap();
function trackDetail(db){
  if(trackLevelCache.has(db))return trackLevelCache.get(db);
  const levels=new Uint8Array(db.parts.length),service=[];
  const idAt=new Map();
  function vertex(a,i){
    const key=Math.round(a[i]*1e5)*1e7+Math.round(a[i+1]*1e5);
    if(!idAt.has(key))idAt.set(key,idAt.size);
    return idAt.get(key);
  }
  const ends=db.parts.map((row,i)=>{
    if(!row||row[0]>5)return null;
    const [kind,name,xy]=row,a=vertex(xy,0),b=vertex(xy,xy.length-2);
    if(kind===5){
      levels[i]=name?1:2;
      let d=0;
      for(let k=2;k<xy.length;k+=2)d+=Math.hypot((xy[k]-xy[k-2])*100,(xy[k+1]-xy[k-1])*111.2);
      service.push({i,a,b,d});
    }
    return [a,b];
  });
  for(const edge of db.edges)for(const id of edge.parts)levels[Math.abs(id)]=0;
  service.sort((x,y)=>x.d-y.d||x.i-y.i);
  const n=idAt.size;
  for(const level of [0,1]){
    const parent=Int32Array.from({length:n},(_,i)=>i);
    const fixed=new Uint8Array(n),degree=new Uint16Array(n),last=new Uint32Array(n);
    for(let i=1;i<ends.length;i++)if(ends[i]&&levels[i]<=level){
      const [a,b]=ends[i];fixed[a]++;fixed[b]++;
    }
    function find(x){
      while(parent[x]!==x){parent[x]=parent[parent[x]];x=parent[x];}
      return x;
    }
    // Interior junctions of an already connected line need no redundant
    // yard route. Keep its open ends independent so they still reach the next line.
    for(let i=1;i<ends.length;i++)if(ends[i]&&levels[i]<=level){
      const [a,b]=ends[i];
      if(fixed[a]>1&&fixed[b]>1)parent[find(a)]=find(b);
    }
    const keep=new Set(),leaves=[];
    for(const {i,a,b} of service){
      if(levels[i]<=level)continue;
      const u=find(a),v=find(b);
      if(u===v)continue;
      parent[u]=v;
      degree[a]++;degree[b]++;
      last[a]^=i;last[b]^=i;
      keep.add(i);
    }
    for(let j=0;j<n;j++)if(degree[j]===1&&!fixed[j])leaves.push(j);
    while(leaves.length){
      const u=leaves.pop();
      if(degree[u]!==1)continue;
      const id=last[u],[a,b]=ends[id],v=u===a?b:a;
      keep.delete(id);degree[u]=0;
      last[v]^=id;
      if(--degree[v]===1&&!fixed[v])leaves.push(v);
    }
    for(const id of keep)levels[id]=level;
  }
  trackLevelCache.set(db,levels);
  return levels;
}
function makeGeography(db,rail,land){
  const levels=trackDetail(db);
  const works=(window.RAIL_WORKS||[]).map(({id,name,coords,join})=>({id,name,join,kind:6,...shape(coordsList(coords))}));
  const access=new Set(works.map(r=>r.join).filter(Boolean));
  const nodes=Object.fromEntries(Object.entries(db.nodes).map(([n,p])=>[n,project(p)]));
  const lines=new Map(),tracks=[],layers={};
  const parts=db.parts.map((r,i)=>{
    if(!i)return null;
    const [kind,name,raw]=r,pts=coordsList(raw);
    const rec={kind,name,detail:levels[i],access:access.has(i),...shape(pts)};
    tracks.push(rec);
    if(name&&kind<=5){
      if(!lines.has(name))lines.set(name,{name,kind,items:[],trains:new Set()});
      const l=lines.get(name);l.kind=Math.min(l.kind,kind);l.items.push(rec);
    }
    return pts;
  });
  for(const key of ["water","coast","green","major","road","border","province","river"]){
    layers[key]=(land[key]||[]).map(row=>shape(coordsList(row),["coast","green","water"].includes(key)));
  }
  // Mark a passenger station at an actual approach point. Keep its surveyed
  // coordinates in nodes for distance queries, timetable calculations and GIS.
  const pins={...nodes},nearest=new Map();
  function pin(name,p){
    const q=nodes[name],d=Math.hypot(q[0]-p[0],q[1]-p[1]);
    if(d<(nearest.get(name)??Infinity)){nearest.set(name,d);pins[name]=p;}
  }
  const edges=db.edges.map((data,i)=>{
    const pts=[nodes[data.a]],sum=[0],partAt=[0];
    let part=0;
    function add(p){
      const q=pts.at(-1),d=Math.hypot(p[0]-q[0],p[1]-q[1]);
      if(d<.00001)return;
      pts.push(p);sum.push(sum.at(-1)+d);partAt.push(part);
    }
    let railStart=-1;
    for(const j of data.parts){
      part=Math.abs(j);
      const ps=parts[part];
      if(!ps||db.parts[part][0]>5)throw Error("区间含无效轨道 "+i+" / "+part);
      const first=j>0?ps[0]:ps.at(-1),prev=pts.at(-1);
      if(railStart<0){
        add(first);railStart=pts.length-1;
      }else if(first[0]!==prev[0]||first[1]!==prev[1]){
        throw Error(data.a+"至"+data.b+" 轨道未衔接，片段 "+j);
      }
      if(j>0)ps.forEach(add);else for(let k=ps.length-1;k>=0;k--)add(ps[k]);
    }
    const railEnd=pts.length-1;
    if(railStart<0||railEnd<=railStart)throw Error("空轨道区间 "+i);
    pin(data.a,pts[railStart]);pin(data.b,pts[railEnd]);
    // Station offsets stay on the time axis only, not in the drawn track.
    part=0;add(nodes[data.b]);
    return {i,data,pts,railStart,railEnd,partAt:Uint32Array.from(partAt),lengths:Float64Array.from(sum),
      length:sum.at(-1),...shape(pts.slice(railStart,railEnd+1))};
  });
  for(const tr of rail.trains)for(const s of tr.sections){
    if(s.at)continue;
    s.edge=edges[s.edgeId];s.reverse=s.edge.data.b===s.n;
    if(s.edge.data[s.reverse?"a":"b"]!==s.dest||s.edge.data[s.reverse?"b":"a"]!==s.n)throw Error(tr.name+" 轨道不连通");
    if(!tr.pass)for(const name of s.edge.data.line)lines.get(name)?.trains.add(tr);
  }
  const order=rail.stations.slice().sort((a,b)=>Number(HUBS.has(b))-Number(HUBS.has(a))||rail.data.counts[b]-rail.data.counts[a]);
  return {nodes,pins,edges,layers,tracks,works,lines,labels:land.labels,order,sites:db.sites};
}
function geoPosition(nodes,p,onRail=false){
  const {s}=p;
  if(s.at)return [...nodes[s.n],0];
  const {pts,lengths,length}=s.edge;
  let at=length*(s.reverse?1-p.f:p.f),a=0,b=pts.length-1;
  if(onRail){
    // Absorb the two small station offsets within the approach. Projections used
    // for through trains are at least 1 km from a terminal and remain unchanged.
    a=s.edge.railStart;b=s.edge.railEnd;
    const ramp=Math.min(.9,length*.4);
    if(at<ramp)at=lengths[a]+at*(ramp-lengths[a])/ramp;
    else if(length-at<ramp)at=lengths[b]-(length-at)*(ramp-(length-lengths[b]))/ramp;
    at=clamp(at,lengths[a],lengths[b]);
  }
  while(b-a>1){
    const k=(a+b)>>1;
    if(lengths[k]<at)a=k;else b=k;
  }
  const frac=clamp((at-lengths[a])/(lengths[b]-lengths[a]),0,1);
  const [x,y]=pts[a],dx=pts[b][0]-x,dy=pts[b][1]-y;
  return [x+dx*frac,y+dy*frac,Math.atan2(dy,dx)+(s.reverse?Math.PI:0)];
}
// Record the physical piece at the projection, not just the line names
// somewhere on this (potentially very long) section.
function trackProjections(geo,name,radius){
  const [x,y]=geo.nodes[name];
  const near=new Map();
  for(const edge of geo.edges){
    if(edge.data.a===name||edge.data.b===name||
      x<edge.x1-radius||x>edge.x2+radius||y<edge.y1-radius||y>edge.y2+radius)continue;
    let best=radius*radius,at=null,j=0;
    const pts=edge.pts,d=edge.lengths;
    for(let i=1;i<pts.length;i++){
      const [ax,ay]=pts[i-1],dx=pts[i][0]-ax,dy=pts[i][1]-ay;
      const u=clamp(((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy),0,1);
      const ds=(x-ax-u*dx)**2+(y-ay-u*dy)**2;
      if(ds<best){best=ds;j=i;at=d[i-1]+(d[i]-d[i-1])*u;}
    }
    if(at>1&&edge.length-at>1){
      let a=j-1,b=j;
      while(a>0&&at-d[a]<.35)a--;
      while(b+1<pts.length&&d[b]-at<.35)b++;
      const dx=pts[b][0]-pts[a][0],dy=pts[b][1]-pts[a][1],part=edge.partAt[j];
      near.set(edge,{r:at/edge.length,distance:Math.sqrt(best),part,
        line:geo.tracks[part-1]?.name||"",dir:Math.sign(Math.abs(dx)>Math.abs(dy)?dx:dy)||1});
    }
  }
  return near;
}
function crossings(rail,near,includeThrough){
  const result=[];
  for(const tr of rail.trains){
    if(tr.pass&&!includeThrough)continue;
    for(const s of tr.sections){
      if(s.at||s.b<=0||s.a>=86400||!near.has(s.edge))continue;
      const p=near.get(s.edge),r=p.r,target=s.reverse?1-r:r;
      // Invert the same easing curve as the map, including starts at the map edge.
      let lo=0,hi=1;
      for(let z=0;z<24;z++){
        const f=(lo+hi)*.5;
        if(motion(f,s.start,s.end,rampFor(tr))<target)lo=f;else hi=f;
      }
      const t=s.a+(s.b-s.a)*(lo+hi)*.5;
      if(t>=0&&t<86400)result.push({tr,s,t,p});
    }
  }
  return result.sort((a,b)=>a.t-b.t);
}
function nearbyPasses(geo,rail,name){
  return crossings(rail,trackProjections(geo,name,.15),false);
}
const HUBS=new Set(["福州","福州南","泉州","厦门北","厦门","漳州","龙岩","莆田","宁德","三明北","南平市","延平"]);
const SIDE={福州:[-1,-1],福州南:[1,1],厦门:[-1,1],厦门北:[1,0],泉州:[-1,-1],泉州东:[1,0],莆田:[1,0],三明北:[-1,-1],漳州:[-1,0],龙岩:[-1,0],宁德:[1,0],南平市:[1,0],延平:[1,-1]};
class GeoScene extends Scene{
  constructor(el,rail,opts,geometry,land,shared=null){
    super(el,rail,opts);
    this.geometry=shared?shared.geometry:geometry;
    this.nodes=this.geometry.pins;
    this.stopEnds=new Map();
    this.geo=el.id!=="scene";
    this.background=el.querySelector("canvas");
    this.station="";this.selected=null;this.line=null;
    if(shared){
      this.mini=true;
      this.canvas=el.querySelector("canvas:last-of-type");
      this.ctx=this.canvas.getContext("2d");
    }
  }
  pos(p){return geoPosition(this.nodes,p,true);}
  select(n,tr){
    this.station=n;this.selected=tr;this.stopEnds.clear();
    this.nodes=this.geometry.pins;
    if(tr){
      this.nodes={...this.nodes};
      for(const s of tr.sections)if(!s.at){
        const e=s.edge;
        for(const [name,idx] of [[e.data.a,e.railStart],[e.data.b,e.railEnd]]){
          if(!this.geometry.sites[name])continue;
          if(!this.stopEnds.has(name))this.stopEnds.set(name,[]);
          this.stopEnds.get(name).push(e.pts[idx]);
        }
      }
      for(const [name,ends] of this.stopEnds){
        const p=ends[0],q=ends.at(-1);
        this.nodes[name]=[(p[0]+q[0])/2,(p[1]+q[1])/2];
      }
    }
    this.invalidate();
  }
  invalidate(){this.cache=null;}
  reset(){this.center(0,0,1);}
  all(){this.reset();}
  fitBounds(items){
    if(!items.length)return;
    let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
    for(const item of items){
      l=Math.min(l,item.x1);t=Math.min(t,item.y1);
      r=Math.max(r,item.x2);b=Math.max(b,item.y2);
    }
    const size=clamp(Math.min((this.w-86)/(r-l||1),(this.h-165)/(b-t||1))/this.fit,1,45);
    this.center((l+r)/2,(t+b)/2-14/(size*this.fit),size);
  }
  fitJourney(tr){this.fitBounds(tr.sections.filter(s=>!s.at).map(s=>s.edge));}
  resize(){
    const w=this.canvas.clientWidth,h=this.canvas.clientHeight;
    if(!w||!h)return;
    const ratio=Math.min(2,devicePixelRatio||1);
    this.canvas.width=Math.round(w*ratio);this.canvas.height=Math.round(h*ratio);
    this.ctx.setTransform(this.canvas.width/w,0,0,this.canvas.height/h,0,0);
    const old=this.fit;
    this.w=w;this.h=h;
    this.fit=Math.max(.2,Math.min((w-40)/470,(h-76)/512));
    if(old){this.dx*=this.fit/old;this.dy*=this.fit/old;}
    this.invalidate();this.transform();
  }
  transform(){
    if(!this.fit)return;
    const w=this.w,h=this.h,k=this.k=this.fit*this.scale;
    this.dx=clamp(this.dx,-250*k,250*k);this.dy=clamp(this.dy,-265*k,265*k);
    const x=this.left=w/2+this.dx,y=this.top=h/2+this.dy;
    if(!this.mini)document.getElementById("cities").hidden=!!this.line||!!this.selected||this.scale>1.06;
    const old=this.cache,mx=Math.round(w*.12),my=Math.round(h*.15);
    const o=this.opts,flags=[o.names,o.minor,o.sites,o.roads,o.places,o.sidings,o.works,o.old,isLight(),this.line].join("-");
    if(!old||old.k!==k||old.flags!==flags||Math.abs(x-old.x)>=mx-1||Math.abs(y-old.y)>=my-1){
      this.cache={x,y,k,flags};
      this.drawMap(w+2*mx,h+2*my,x+mx,y+my,k);
    }
    const ox=x-this.cache.x-mx,oy=y-this.cache.y-my;
    this.background.style.transform="translate3d("+ox+"px,"+oy+"px,0)";
    this.stationBoxes=[];this.block=[];
    for(const {box:[l,t,r,b],name} of this.localBoxes){
      const box=[l+ox,t+oy,r+ox,b+oy];
      this.block.push(box);if(name)this.stationBoxes.push({name,box});
    }
    if(this.geo){
      const km=[.1,.2,.5,1,2,5,10,20,50,100,200].filter(d=>d*k<91).pop()||.1;
      const scale=document.getElementById("ruler");
      scale.style.width=km*k+"px";scale.textContent=km<1?km*1000+" 米":km+" 公里";
    }
  }
  drawMap(w,h,x,y,k){
    const bg=this.background,dpr=Math.min(devicePixelRatio||1,2,Math.max(1,3700/w));
    const {tracks,works,layers,labels,order,sites}=this.geometry;
    const light=isLight(),opts=this.opts,geo=this.geo;
    bg.width=Math.ceil(dpr*w);bg.height=Math.ceil(dpr*h);
    bg.style.width=w+"px";bg.style.height=h+"px";
    const c=bg.getContext("2d",{alpha:false});
    c.setTransform(bg.width/w,0,0,bg.height/h,0,0);
    c.fillStyle=geo?(light?"#dceff8":"#102a40"):(light?"#f8fafc":"#0a1625");
    c.fillRect(0,0,w,h);
    c.save();c.translate(x,y);c.scale(k,k);c.lineJoin="round";c.lineCap="round";
    const x0=-x/k,x1=(w-x)/k,y0=-y/k,y1=(h-y)/k;
    const visible=r=>r.x2>=x0&&r.x1<=x1&&r.y2>=y0&&r.y1<=y1;
    function draw(path,color,width=0){
      if(width){c.lineWidth=width/k;c.strokeStyle=color;c.stroke(path);}
      else{c.fillStyle=color;c.fill(path,"evenodd");}
    }
    function layer(key,color,width=0){
      const p=new Path2D();
      for(const r of layers[key])if(visible(r))p.addPath(r.path);
      draw(p,color,width);
    }
    if(geo){
      layer("coast",light?"#fafaf6":"#162536");
      layer("green",light?"#e8f2e6":"#16332f");
      layer("water",light?"#c1e2f5":"#153750");
      layer("river",light?"#bcdeef":"#20455e",clamp(k*.26,.85,4));
      if(opts.roads&&k>1.75){
        if(k>4.5)layer("road",light?"#e4e5de":"#273c4d",clamp(.18*k,.6,3.7));
        layer("major",light?"#e4deca":"#3b4350",clamp(.24*k,1,5));
      }
      c.setLineDash([4/k,4/k]);layer("border",light?"#b5c7c7":"#405365",.85);c.setLineDash([]);
      layer("province",light?"#91aaad":"#577187",1.25);
    }
    const groups=Array.from({length:8},()=>new Path2D()),highlight=new Path2D();
    for(const r of tracks){
      if(!visible(r))continue;
      if(this.line&&this.line===r.name&&r.kind<=5)highlight.addPath(r.path);
      if(r.kind===5&&r.detail>(!opts.sidings?0:k<8?1:2)&&!(opts.works&&r.access))continue;
      if(r.kind===6&&!opts.works||r.kind===7&&!opts.old)continue;
      groups[r.kind].addPath(r.path);
    }
    if(opts.works)for(const r of works)if(visible(r))groups[6].addPath(r.path);
    const wide=clamp((geo?1.5:2.5)+k*.22,1.6,4.2);
    if(this.line||this.selected)c.globalAlpha=.47;
    const weight=i=>i>=4?Math.max(1,wide*.52):i===3?wide*.69:i===0?wide*1.27:wide;
    // Paint casings first. A white casing on a later layer used to erase
    // adjoining sidings and leave visible holes at mixed-class junctions.
    for(let i=3;i>=0;i--)draw(groups[i],light?"#ffffffdd":"#142537",weight(i)+1.9);
    for(let i=7;i>=0;i--){
      if(i>5)c.setLineDash([4/k,3/k]);else c.setLineDash([]);
      draw(groups[i],ink(i,light),weight(i));
    }
    c.setLineDash([]);c.globalAlpha=1;
    if(this.selected)for(const s of this.selected.sections)if(!s.at&&visible(s.edge))highlight.addPath(s.edge.path);
    if(this.selected||this.line){
      draw(highlight,light?"#ac4a04":"#ff9b32",wide+3);
      draw(highlight,light?"#ffaf33":"#ffdf82",wide+.9);
    }
    c.restore();
    const out=this.localBoxes=[],boxes=[];
    const collides=b=>boxes.some(a=>a[0]<b[2]&&a[2]>b[0]&&a[1]<b[3]&&a[3]>b[1]);
    const candidates=[];
    const put=(name,box)=>{boxes.push(box);out.push({name,box});};
    const sorted=[...new Set([this.station,...(this.selected?.calls||[]).map(r=>r.name),...order])];
    for(const n of sorted){
      if(!n||this.freightStations?.has(n))continue;
      const [xx,yy]=this.nodes[n],u=x+xx*k,v=y+yy*k;
      if(u< -80||v< -40||u>w+80||v>h+40)continue;
      const count=this.rail.data.counts[n],hub=HUBS.has(n),chosen=n===this.station;
      const extra=!sites[n][1],onLine=this.line&&sites[n][4].includes(this.line);
      const stopping=this.selected?.calls.some(r=>r.name===n);
      const priority=chosen||stopping||onLine&&(!extra||k>=3);
      if(!priority&&sites[n][3].startsWith("旧")&&!opts.old)continue;
      if(!priority&&sites[n][3].startsWith("在建")&&!opts.works)continue;
      if(!priority&&!count&&(extra?!opts.sites||k<3:!opts.minor||k<1.45))continue;
      const r=chosen?6:hub||priority?4.3:!count?2.35:k<2?2.6:3.8;
      const col=chosen?(light?"#007f72":"#52e5ca"):priority?"#c86311":light?"#183f5a":"#a8d3ee";
      if(chosen){
        c.beginPath();c.arc(u,v,12,0,7);c.fillStyle="#10b4a02a";c.fill();c.strokeStyle=col;c.lineWidth=1.5;c.stroke();
      }
      c.beginPath();
      // The two approaches to the same stop may use different parallel
      // tracks. Show a single station symbol spanning them, never a new rail.
      const ends=this.stopEnds.get(n);
      const dx=ends?(ends.at(-1)[0]-ends[0][0])*k:0,dy=ends?(ends.at(-1)[1]-ends[0][1])*k:0;
      const span=Math.hypot(dx,dy);
      if(count&&span>2){
        c.save();c.translate(u,v);c.rotate(Math.atan2(dy,dx));
        c.roundRect(-span/2-r,-r,span+2*r,2*r,r);c.restore();
      }else if(count)c.arc(u,v,r,0,7);else c.rect(u-r,v-r,2*r,2*r);
      const separate=count&&span>12;
      c.fillStyle=light?"white":"#0c1d2b";c.fill();
      c.strokeStyle=count||chosen?col:light?"#82919b":"#7895ac";c.lineWidth=hub||priority?2:1.3;
      if(separate){
        // An extended stop symbol is deliberately distinct from either rail.
        c.save();c.setLineDash([3,2]);c.lineWidth=1.3;
        c.strokeStyle=light?"#3c6582":"#b1cde0";c.stroke();c.restore();
        for(const side of [-.5,.5]){
          c.beginPath();c.arc(u+dx*side,v+dy*side,r,0,2*Math.PI);c.fill();c.stroke();
        }
      }else c.stroke();
      const rx=r+2+Math.abs(dx)/2,ry=r+2+Math.abs(dy)/2;
      put(n,[u-rx,v-ry,u+rx,v+ry]);
      if(!chosen&&(!opts.names||(!priority&&((extra&&k<6)||(!hub&&k<1.8&&count<65)||(!hub&&k<.88)))))continue;
      candidates.push({n,u,v,chosen,hub,priority,col,extra,separate,rx,ry});
    }
    c.textBaseline="middle";c.textAlign="center";c.lineJoin="round";
    for(const {n,u,v,chosen,hub,priority,col,extra,separate,rx,ry} of candidates){
      const [sx,sy]=SIDE[n]||[1,0],size=chosen?15:hub?13.5:extra?11.5:12.5;
      const bold=chosen||hub||priority;
      c.font=(bold?"600 ":"500 ")+size+'px "Microsoft YaHei UI",sans-serif';
      const ww=c.measureText(n).width+(chosen?14:4),hh=size+(chosen?9:4);
      const directions=[[sx,sy],[-sx,sy],[1,0],[-1,0],[0,1],[0,-1],[-1,-1],[1,1],[-1,1],[1,-1]];
      if(hub)directions.push([1.35,0],[-1.35,0],[0,1.45],[0,-1.45]);
      if(separate){
        const horiz=(ww*.5+rx+5)/(ww*.5+11),vert=(hh*.5+ry+9)/(hh*.5+9);
        directions.unshift([0,-vert],[0,vert],[horiz,0],[-horiz,0]);
      }
      for(const [dx,dy] of directions){
        const bx=u+dx*(ww*.5+(hub||priority?11:9)),by=v+dy*(hh*.5+9);
        const box=[bx-ww/2-2,by-hh/2-1,bx+ww/2+2,by+hh/2+1];
        if(collides(box)&&!chosen)continue;
        if(chosen){
          c.beginPath();c.roundRect(bx-ww/2,by-hh/2,ww,hh,5);
          c.fillStyle="#00796d";c.fill();c.strokeStyle="#fff";c.lineWidth=1.6;c.stroke();
          c.fillStyle="#fff";
        }else{
          c.strokeStyle=light?"#fffffffa":"#0c1a28";c.lineWidth=3.8;c.strokeText(n,bx,by);
          c.fillStyle=extra?(light?"#657581":"#a1b4cc"):col;
        }
        c.fillText(n,bx,by);put(n,box);break;
      }
    }
    if(opts.places&&geo){
      for(const [name,lon,lat,kind] of labels){
        if(k<1.9&&kind!=="city"||kind==="peak"&&k<5||kind==="county"&&k<3.3)continue;
        const [xx,yy]=project([lon,lat]),u=x+xx*k,v=y+yy*k;
        if(u<-45||u>w+45||v<0||v>h)continue;
        const water=kind==="water";
        c.font='12px "Microsoft YaHei UI",sans-serif';
        const half=c.measureText(name).width/2+4,box=[u-half,v-9,u+half,v+9];
        if(collides(box))continue;
        c.fillStyle=water?(light?"#4580a0":"#67a3c8"):(light?"#87979a":"#7e98a8");
        c.fillText(name,u,v);put(null,box);
      }
    }
  }
}

