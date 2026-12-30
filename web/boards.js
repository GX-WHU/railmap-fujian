"use strict";
// Small maps share the main renderer's exact paths and compiled land geometry.
class StationMap extends GeoScene {
  constructor(el,shared,name,opts){
    super(el,shared.rail,opts,null,null,shared);
    this.station=name;
  }
  layout(){
    const w=this.el.clientWidth,h=this.el.clientHeight,dpr=Math.min(devicePixelRatio||1,2);
    if(!w||!h||this.w===w&&this.h===h&&this.dpr===dpr&&this.light===isLight())return;
    this.light=isLight();
    this.w=w;this.h=h;this.dpr=dpr;
    this.canvas.width=Math.ceil(w*dpr);this.canvas.height=Math.ceil(h*dpr);
    this.ctx.setTransform(this.canvas.width/w,0,0,this.canvas.height/h,0,0);
    const [x,y]=this.nodes[this.station],k=this.k=clamp(Math.min(w/53,h/24),3.8,9);
    this.left=w/2-x*k;this.top=h/2-y*k;
    this.drawMap(w,h,this.left,this.top,k);
    this.block=this.localBoxes.map(b=>b.box);
    this.stationBoxes=this.localBoxes.filter(b=>b.name);
  }
}
function makeBoards({rail,plan,geo,bypass,$,ico,esc,modal,showEvent,showStation,showTrain,showPass,showYard,paint,clock}){
  const grid=$("boardGrid"),page=$("boardsPage"),storage="fujian-station-boards-v1";
  const stationNames=rail.stations.filter(n=>window.GEO.sites[n][1]);
  const defaults=MAJOR.filter(n=>rail.stations.includes(n));
  const boardOpts={names:true,labels:true,minor:true,through:false,places:false,roads:true,types:new Set(TYPES.map(t=>t.key))};
  let picks=defaults.length?defaults:rail.stations.slice(0,4),maps=true,filter="all";
  let cards=[],shown=false,previous=-1,yards=false,tiles=false;
  const mode=$("boardYards"),cells=document.createElement("button");
  mode.title="到发和通过列车动画";
  mode.setAttribute("aria-label","站场动画");
  mode.querySelector("span").textContent="站场动画";
  cells.id="boardCells";
  cells.title="查看站台占用和当前通过列车";
  cells.setAttribute("aria-label","占用网格");
  cells.innerHTML='<i aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"/></svg></i><span>占用网格</span>';
  mode.after(cells);
  const credit=page.querySelector(".multiCredit span"),mapCredit=credit.textContent;
  try{
    const saved=JSON.parse(localStorage.getItem(storage));
    const names=stationNames.filter(n=>saved?.stations?.includes(n));
    if(names.length)picks=names;
    maps=saved?.maps!==false;
    yards=saved?.yards===true;
    tiles=saved?.tiles===true;
  }catch{}
  function save(){
    try{localStorage.setItem(storage,JSON.stringify({stations:picks,maps,yards,tiles}));}catch{}
  }
  function edit(){
    const groups=[true,false].map(available=>{
      const group=stationNames.filter(n=>!!rail.byStation[n].calls.length===available);
      if(!group.length)return "";
      return "<h3>"+(available?"有计划停站 · 全日站次":"未匹配到计划停站")+"</h3><div class='pickList'>"+group.map(n=>{
        const count=rail.byStation[n].calls.length;
        return '<label><input type="checkbox" data-pick="'+esc(n)+'" '+(picks.includes(n)?"checked":"")+'>'+esc(n)+'<small>'+(count||"—")+'</small></label>';
      }).join("")+"</div>";
    });
    modal("选择展示车站",'<div class="presets"><button data-group="major">主要车站</button><button data-group="ring">福厦高铁</button><button data-group="airport">南龙铁路</button><button data-group="all">全选</button><button data-group="none">清空</button></div>'+groups.join("")+
        '<div class="pickBottom"><span id="pickCount"></span><button id="saveBoards" class="filled">应用选择</button></div>');
    const inputs=Array.from($("modal").querySelectorAll("[data-pick]"));
    function count(){
      const n=inputs.filter(i=>i.checked).length;
      $("pickCount").textContent=n?"已选择 "+n+" 个车站":"请至少选择一个车站";
      $("saveBoards").disabled=!n;
    }
    for(const el of inputs)el.onchange=count;
    const sets={major:defaults,all:stationNames,none:[],ring:["福州南","福清西","莆田","泉港","泉州东","泉州南","厦门北","漳州"],airport:["延平","延平西","三明北","三明","永安南","双洋","漳平西","雁石南","龙岩"]};
    for(const btn of $("modal").querySelectorAll("[data-group]"))btn.onclick=()=>{
      for(const el of inputs)el.checked=sets[btn.dataset.group].includes(el.dataset.pick);
      count();
    };
    count();
    $("saveBoards").onclick=()=>{
      const selected=inputs.filter(el=>el.checked).map(el=>el.dataset.pick);
      if(!selected.length)return;
      picks=rail.stations.filter(n=>selected.includes(n));
      save();$("dialog").close();build();
    };
  }
  const rowHeight=38;
  function drawRows(c){
    const {scroll,list,rows,idx}=c;
    if(!rows.length||idx<0)return;
    const a=Math.max(0,Math.floor(scroll.scrollTop/rowHeight)-2);
    const b=Math.min(rows.length,Math.ceil((scroll.scrollTop+scroll.clientHeight)/rowHeight)+3);
    if(c.range===a+"-"+b+"-"+idx)return;
    c.range=a+"-"+b+"-"+idx;
    let str="";
    for(let i=a;i<b;i++){
      const {t,tr,code,kind}=rows[i],arr=kind==="arr";
      const near=idx<rows.length&&t===rows[idx].t;
      const dest=arr?tr.start:tr.end;
      str+='<button class="multiRow '+(near?"upcoming":i<idx?"elapsed":"")+'" style="top:'+i*rowHeight+'px" data-event="'+i+'" title="'+esc(tr.name+" · "+tr.start+" → "+tr.end+" · 在地图上查看")+'">'+
        '<time>'+hhmm(t)+'</time><b style="--number:'+tr.color+';--ink-day:'+tr.type.ink+'" class="'+(code.length>7?"wideCode":"")+'">'+esc(code)+'</b><span class="tag '+kind+'">'+(arr?"到":"发")+'</span><span>'+esc(dest)+'</span></button>';
    }
    list.innerHTML=str;
  }
  function resetCard(c){
    c.rows=c.st[filter];c.idx=-1;c.auto=true;c.range="";
    c.list.style.height=c.rows.length?rowHeight*c.rows.length+"px":"100%";
    c.list.innerHTML=c.rows.length?"":'<div class="empty">'+(c.st.calls.length?"当前筛选无到发事件":"当日无停站")+'</div>';
    c.hint.textContent=filter==="arr"?"来自":filter==="dep"?"开往":"来自 / 开往";
    c.locate.disabled=!c.rows.length;
  }
  function follow(c,yes){
    c.auto=yes;
    c.locate.classList.toggle("manual",!yes);
    c.locate.title=yes?"已跟随当前时刻":"恢复跟随当前时刻";
  }
  function sync(){
    for(const c of cards){follow(c,true);c.idx=-1;}
    previous=-1;paint();
  }
  function size(){
    if(!shown)return;
    const width=grid.clientWidth,count=cards.length;
    const max=Math.max(1,Math.floor((width+12)/310));
    let cols=Math.min(max,count);
    if(count===4&&max===3)cols=2;
    const rows=Math.ceil(count/cols),h=grid.clientHeight;
    const gap=12;
    const fit=(h-(rows-1)*gap)/rows;
    const height=Math.max(Math.floor(fit),yards?(tiles?458:472):maps?326:218);
    grid.style.setProperty("--cols",cols);
    grid.style.setProperty("--cardH",height+"px");
    grid.style.setProperty("--mapH",clamp(Math.round(height*.32),103,265)+"px");
    const base=clamp(Math.round(height*.46),254,300);
    grid.style.setProperty("--stageH",base+"px");
    // Only enlarge rows containing a dense station such as 厦门北. Use the
    // published layout here so off-screen cards never request route projections.
    const heights=Array(rows).fill(height);
    for(let i=0;yards&&i<cards.length;i++){
      const c=cards[i],r=Math.floor(i/cols),layout=plan.stations[c.n].layout;
      const n=layout.physical.length+layout.extras.length+(layout.section?.storage?.ways.length||0);
      const stage=Math.max(base,tiles?Math.ceil(layout.faces.length/3)*25+72:32+(n+6)*11);
      c.el.style.setProperty("--stageH",stage+"px");
      heights[r]=Math.max(heights[r],stage+(tiles?204:218));
    }
    grid.style.gridTemplateRows=yards?heights.map(h=>h+"px").join(" "):"";
    for(const c of cards){
      c.range="";c.idx=-1;c.yardUntil=-1;
      c.map.w=0;
      const viewport=c.el;
      c.top=viewport.offsetTop;
      c.bottom=c.top+viewport.offsetHeight;
    }
    previous=-1;paint();
  }
  function build(){
    $("boardCount").textContent=picks.length;
    viewMode();
    grid.innerHTML=picks.map(n=>{
      const st=rail.byStation[n];
      return '<section class="stationBoard" data-board="'+esc(n)+'" aria-label="'+esc(n)+'站到发">'+
        '<div class="boardTop"><button class="openStation" title="在主图查看车站">'+esc(n)+'站'+ico("ArrowUpRight")+'</button>'+
        '<span class="dwells"></span><button class="bYard" title="本站站台占用" aria-label="'+esc(n)+'站站台占用">'+ico("TrainTrack")+'</button><button class="bLocate" aria-label="'+esc(n)+'站跟随当前时间">'+ico("LocateFixed")+'</button></div>'+
        '<div class="bMap" title="点击车标查看列车，点击地图查看车站"><canvas></canvas><canvas></canvas></div>'+
        '<button class="bYardGrid" title="点击通过车次查看列车，点击其他位置展开站台占用图"><canvas aria-hidden="true"></canvas><div class="bPassing" hidden></div><div class="bFaces"></div></button>'+
        '<div class="multiRow bCols"><span>计划</span><span>车次</span><span>到发</span><span></span></div>'+
        '<div class="bScroll" tabindex="0" aria-label="'+esc(n)+'站时刻表"><div></div></div>'+
        '<div class="bFoot"><span>'+(st.calls.length?'到达 '+st.arr.length+'　出发 '+st.dep.length:'无停站')+'</span><span></span></div></section>';
    }).join("");
    grid.scrollTop=0;
    cards=Array.from(grid.children,el=>{
      const n=el.dataset.board,q=s=>el.querySelector(s);
      const scroll=q(".bScroll"),locate=q(".bLocate");
      const c={el,n,scroll,locate,st:rail.byStation[n],list:scroll.firstElementChild,foot:q(".bFoot span:last-child"),
        map:new StationMap(q(".bMap"),geo,n,boardOpts),hint:q(".bCols span:last-child"),dwell:q(".dwells")};
      resetCard(c);follow(c,true);
      for(const evt of ["wheel","touchstart","pointerdown","keydown"])scroll.addEventListener(evt,()=>{
        if(scroll.scrollHeight>scroll.clientHeight)follow(c,false);
      },{passive:true});
      scroll.addEventListener("scroll",()=>drawRows(c),{passive:true});
      locate.onclick=()=>{follow(c,true);c.idx=-1;previous=-1;paint();};
      c.list.onclick=e=>{
        const row=e.target.closest("[data-event]");
        if(row)showEvent(c.rows[+row.dataset.event]);
      };
      q(".openStation").onclick=()=>showStation(n);
      c.yard=q(".bYardGrid");
      c.canvas=q(".bYardGrid canvas");
      c.faces=q(".bFaces");c.passing=q(".bPassing");
      q(".bYard").onclick=()=>showYard(n);
      c.yard.onclick=e=>{
        let pass;
        if(tiles){
          const marker=e.target.closest("[data-pass]");
          if(marker)pass=c.currentPasses?.[+marker.dataset.pass];
        }else if(c.stage){
          const box=c.canvas.getBoundingClientRect();
          pass=c.stage.hit(e.clientX-box.left,e.clientY-box.top)?.b;
        }
        if(pass&&showPass)showPass(pass);
        else if(pass)showTrain(pass.tr);
        else showYard(n);
      };
      q(".bMap").onclick=e=>{
        const box=c.map.canvas.getBoundingClientRect(),hit=c.map.hit(e.clientX-box.left,e.clientY-box.top);
        if(hit?.p)showTrain(hit.p.tr);
        else showStation(hit?.name||n);
      };
      return c;
    });
    size();
  }
  $("editBoards").onclick=edit;
  $("boardsNow").onclick=sync;
  function viewMode(){
    page.classList.toggle("noMaps",!maps||yards);
    page.classList.toggle("yardMode",yards);
    page.classList.toggle("movingYards",yards&&!tiles);
    $("boardMaps").setAttribute("aria-pressed",String(maps&&!yards));
    mode.setAttribute("aria-pressed",String(yards&&!tiles));
    cells.setAttribute("aria-pressed",String(yards&&tiles));
    credit.textContent=yards?"紫色站内通过 · 蓝紫站外绕行 · 灰色附近待核 · 推算通过不计入占用":mapCredit;
  }
  function selectYards(gridView){
    yards=!yards||tiles!==gridView;
    tiles=gridView;
    save();viewMode();size();
  }
  mode.onclick=()=>selectYards(false);
  cells.onclick=()=>selectYards(true);
  $("boardMaps").onclick=()=>{
    maps=yards||!maps;yards=false;save();viewMode();size();
  };
  $("boardFilters").onclick=e=>{
    const value=e.target.dataset.filter;
    if(!value||filter===value)return;
    filter=value;
    for(const b of $("boardFilters").children)b.setAttribute("aria-pressed",String(b.dataset.filter===filter));
    for(const c of cards)resetCard(c);
    sync();
  };
  new ResizeObserver(size).observe(grid);
  grid.addEventListener("scroll",()=>{previous=-1;paint();},{passive:true});
  // The intervals in each lane are sorted and non-overlapping. Only refresh
  // the visible cards when an interval starts/ends or the clock seeks back.
  function updateYard(c,t){
    if(t>=c.yardSince&&t<c.yardUntil)return;
    const yard=plan.stations[c.n],occupied=new Map(),passing=[];
    c.yardSince=t;c.yardUntil=86400;
    function current(list,start,end){
      let low=0,high=list.length;
      while(low<high){
        const mid=(low+high)>>>1;
        if(list[mid][start]<=t)low=mid+1;else high=mid;
      }
      if(low<list.length)c.yardUntil=Math.min(c.yardUntil,list[low][start]);
      const item=list[low-1];
      if(item&&item[end]>t){
        c.yardUntil=Math.min(c.yardUntil,item[end]);
        return item;
      }
    }
    for(const [face,list] of yard.assigned){
      const visit=current(list,"from","until");
      if(visit)occupied.set(face,visit);
    }
    for(const row of yard.passRows||[]){
      const pass=current(row.items,"start","end");
      if(pass)passing.push(pass);
    }
    c.currentPasses=passing;
    const unplaced=yard.layout.extras.filter(f=>occupied.has(f)).length;
    const count=occupied.size-unplaced,hasStops=yard.calls.length>0;
    const label=(hasStops?"占用 "+count:"无停站")+(unplaced?" · 未定位 "+unplaced:"")+(passing.length?" · 通过 "+passing.length:"");
    badge(c,label,count);
    const occupiedIds=Array.from(occupied.values(),item=>item.key).join(",");
    const passIds=passing.map(item=>item.key).join(",");
    const state=occupiedIds+";"+passIds;
    if(state!==c.yardState){
      c.yardState=state;
      const stays=Array.from(occupied.values(),v=>laneName(v.face)+" "+v.code+" "+PlatformPlan.label(v));
      const moves=passing.map(b=>YardMotion.passTitle(b.kind)+" "+b.code);
      c.yard.setAttribute("aria-label",c.n+"站，"+(stays.join("，")||(hasStops?"暂无占用":"无停站"))+
        (moves.length?"，"+moves.join("，"):"")+"，查看全天时段");
    }
    if(!tiles)return;
    if(occupiedIds!==c.ids){
      c.ids=occupiedIds;
      c.faces.innerHTML=yard.layout.faces.map(f=>{
        const visit=occupied.get(f),kind=visit?.similar?"similar":visit?.level||"";
        return '<span class="'+kind+(visit&&(visit.a===null||visit.b===null)?" estimated":"")+'"><b>'+
          esc(laneShort(f))+'</b>'+(visit?esc(visit.code):"")+'</span>';
      }).join("")+'<small>'+(hasStops?"绿参考 · 橙相近 · 虚框面号待核 · 斜纹估时":"当日无停站")+'</small>';
    }
    if(passIds!==c.passIds){
      c.passIds=passIds;
      const total=yard.passages?.length||0;
      c.passing.hidden=!total;
      if(total)c.passing.innerHTML=passing.length?passing.map((b,i)=>{
        const tag=YardMotion.passTitle(b.kind);
        const title=b.line+" · "+tag+" "+b.code+" · 约 "+hms(b.t)+" · "+b.from+" → "+b.to;
        return '<em data-pass="'+i+'" class="'+b.kind+'" title="'+esc(title)+'">'+tag+
          (b.dir>0?" → ":" ← ")+esc(b.code)+'</em>';
      }).join(""):"预计全天通过 "+total+" 次 · 当前无通过";
    }
  }
  function badge(c,text,count){
    if(c.dwell.textContent!==text)c.dwell.textContent=text;
    c.dwell.classList.toggle("occupied",count>0);
  }
  function draw(){
    const t=clock(),s=Math.floor(t);
    const refresh=previous!==s;
    const animate=yards?!tiles:maps;
    if(!refresh&&!animate&&!yards)return;
    const active=yards?[]:rail.active(t,boardOpts);
    const top=grid.scrollTop,bottom=top+grid.clientHeight;
    for(const c of cards){
      if(c.bottom<=top||c.top>=bottom){
        // Bound backing-store memory after paging through all station boards.
        if(c.bottom<top-grid.clientHeight||c.top>bottom+grid.clientHeight){
          if(c.map.w){c.map.background.width=c.map.canvas.width=1;c.map.w=0;}
          if(c.stage){c.canvas.width=1;c.stage=null;}
        }
        continue;
      }
      if(yards){
        updateYard(c,t);
        if(!tiles){
          c.stage??=new YardStage(c.canvas,plan.stations[c.n],bypass,true);
          c.stage.draw(t);
        }
      }else if(maps){
        c.map.layout();
        if(c.map.w)c.map.draw(active,null,false);
      }
      if(!refresh)continue;
      if(!yards){
        const count=active.reduce((n,p)=>n+(p.s.at&&p.s.n===c.n?1:0),0);
        badge(c,"在站 "+count,count);
      }
      const idx=firstAt(c.rows,s);
      if(idx!==c.idx){
        c.idx=idx;
        if(c.auto)c.scroll.scrollTop=Math.max(0,idx-1)*rowHeight;
        drawRows(c);
      }
      const mins=idx<c.rows.length?Math.ceil((c.rows[idx].t-s)/60):null;
      const label=mins===null?(c.rows.length?"今日已结束":"—"):!mins?"当前时刻":mins>=60?"下一班 "+hhmm(c.rows[idx].t):"下一班 "+mins+" 分钟后";
      if(c.foot.textContent!==label)c.foot.textContent=label;
    }
    previous=s;
  }
  return {
    draw,sync,
    display(value){
      shown=value;
      if(shown){
        if(!cards.length)build();else size();
        sync();
      }
    }
  };
}
