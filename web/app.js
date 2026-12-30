"use strict";
(async()=>{
const $=id=>document.getElementById(id);
const html=(id,v)=>$(id).innerHTML=v;
const txt=(id,v)=>{if($(id).textContent!==String(v))$(id).textContent=v;};
const ico=(name)=>'<i aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">'+(icons[name]||"")+'</svg></i>';
const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const link=(url,name)=>'<a href="'+esc(url)+'" target="_blank" rel="noreferrer">'+esc(name)+'</a>';
const fmt=v=>v.toLocaleString("en-US");
let toastTimer;
function toast(s){txt("toast",s);$("toast").hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$("toast").hidden=true,2350);}
const on=(id,fn)=>$(id).addEventListener("click",fn);
const use=(id,name)=>html(id,ico(name));
const err=x=>{console.error(x);$("failure").hidden=false;txt("failure","运行图加载失败。请检查 web 目录与数据版本。 "+(x?.message||x));};
try{
const failed=await replayReady;
if(failed)throw failed;
if(localVersion){
  try{
    Snapshot.verify(localPacket);
    await Snapshot.checkEvidence(localPacket);
  }catch{
    localVersion=false;
    localPacket=null;
    selectedEdition=editions.find(([day,,local])=>day===requestedDate&&!local)||editions.find(([d])=>d===pinnedDays.at(-1));
    localWarning="本地版未通过复查，已回到内置运行图。";
    await loadBundled(selectedEdition[0]);
  }
}
if(!localVersion&&replayParams.get("baseline")==="1"&&window.RAIL.date==="2027-01-01"){
  const data=window.RAIL;
  data.baseline=true;
  const excluded=new Set();
  data.trains=data.trains.filter(tr=>{
    if(tr.src!=="railgo")return true;
    excluded.add(tr.id);
    for(const s of tr.stops)if(s[3])data.counts[s[0]]--;
    return false;
  });
  window.PLATFORMS.counts={};
  for(const st of Object.values(window.PLATFORMS.stations)){
    st.rows=st.rows.filter(r=>!excluded.has(r.id));
    for(const r of st.rows)window.PLATFORMS.counts[r.quality]=(window.PLATFORMS.counts[r.quality]||0)+1;
    const used=new Set(st.rows.map(r=>r.p));
    st.lanes=st.lanes.filter(f=>!f.startsWith("模拟")||used.has(f));
  }
}
const rail=new Railway(window.RAIL);
Stock.attach(rail);
const opts={labels:true,names:true,minor:true,sites:true,sidings:true,old:false,works:false,through:false,roads:true,places:true,types:new Set(TYPES.map(t=>t.key))};
const plan=new PlatformPlan(rail,window.PLATFORMS);
const geometry=makeGeography(window.GEO,rail,window.LAND);
PassagePlan.attach(plan,geometry,rail);
const schematic=new GeoScene($("scene"),rail,opts,geometry);
const geographic=new GeoScene($("geographic"),rail,opts,geometry);
const sites=geometry.sites;
const mainStations=rail.stations.filter(n=>sites[n][1]);
const lines=Array.from(geometry.lines.values()).sort((a,b)=>b.trains.size-a.trains.size||a.name.localeCompare(b.name,"zh"));
let scene=geographic,freight;
const small=matchMedia("(max-width:760px)");
const state={t:11*3600+20*60,speed:30,playing:false,loop:replayParams.get("loop")!=="0",station:"福州",tab:"all",tr:null,follow:false};
const data=rail.data;
const restoring=replayParams.has("time")&&/^\d{1,5}$/.test(replayParams.get("time"));
if(restoring)state.t=clamp(+replayParams.get("time"),0,86399);
if(rail.byStation[replayParams.get("station")]?.calls)state.station=replayParams.get("station");
const shortDate=data.date.slice(5).replace("-","月")+"日";
const shortN=n=>n.endsWith("向")?n.slice(0,-1)+"方向":n;
const stName=n=>sites[n]?.[1]?n+"站":n;
const ep=tr=>esc(tr.start)+" → "+esc(tr.end);
const routeLabels=(tr,s)=>trackLines(s);
const ntime=t=>hhmm(t)+(dayTag(t)?"<sup>"+dayTag(t)+"</sup>":"");
const activeTime=()=>Math.floor(state.t);
const menuNames=["layerMenu","picker","speedMenu","results","overlap","jump"];
const groups={layerMenu:"layers",picker:"chooseStation",speedMenu:"speed",results:"searchbox",overlap:"traffic",jump:"clock"};
function closeMenus(except){
  for(const m of menuNames)if(m!==except)$(m).hidden=true;
}
function toggle(id){
  const show=$(id).hidden;closeMenus();$(id).hidden=!show;
  $("tip").hidden=true;
  return show;
}
document.addEventListener("pointerdown",e=>{
  for(let m of menuNames)if(!$(m).hidden&&!$(m).contains(e.target)&&!$(groups[m]).contains(e.target))$(m).hidden=true;
  if(!$("overlap").contains(e.target))$("overlap").hidden=true;
});
document.querySelectorAll("[data-i]").forEach(el=>el.outerHTML=ico(el.dataset.i));
txt("day",data.date.replaceAll("-","."));
txt("weekday","周"+"日一二三四五六"[new Date(data.date+"T00:00:00Z").getUTCDay()]);
txt("shortDay",data.date.slice(5).replace("-","."));
const datePicker=$("scheduleDate");
function showDates(){
  datePicker.replaceChildren();
  for(const version of editions){
    const [day,phase]=version;
    const weekday="日一二三四五六"[new Date(day+"T00:00:00Z").getUTCDay()];
    datePicker.add(new Option(day.replaceAll("-",".")+" 周"+weekday+" · "+phase,keyOfEdition(version)));
  }
  datePicker.value=keyOfEdition(selectedEdition);
  datePicker.parentElement.title=selectedEdition[1]+" · 切换运行图日期";
  datePicker.parentElement.classList.toggle("localDate",localVersion);
}
async function refreshDates(){
  const list=(await LocalReplays.list()).filter(item=>/^\d{4}-\d{2}-\d{2}$/.test(item.date));
  const bundled=editions.filter(([, ,local])=>!local);
  editions.splice(0,editions.length,...bundled);
  for(const {date} of list)editions.push([date,"本地更新",true]);
  editions.sort((a,b)=>a[0].localeCompare(b[0]));
  if(localVersion&&!list.some(item=>item.date===data.date))changeDay(bundledDay(),false,true);
  else showDates();
  return list;
}
const bundledDay=()=>pinnedDays.includes(data.date)?data.date:pinnedDays.at(-1);
showDates();
datePicker.onchange=()=>{
  const [date,version]=datePicker.value.split("@");
  changeDay(date,version==="local");
};
const supplement=$("supplement");
const baselineMode=!localVersion&&replayParams.get("baseline")==="1";
supplement.closest("label").hidden=localVersion||data.date!=="2027-01-01";
supplement.checked=!baselineMode;
supplement.onchange=()=>changeDay(data.date,false);
function changeDay(date,local,replace=false){
  const url=new URL(location.href);
  url.searchParams.set("date",date);
  if(freight?.visible)url.searchParams.set("freight",freight.only?"only":"mixed");
  else url.searchParams.delete("freight");
  if(local)url.searchParams.set("version","local");else url.searchParams.delete("version");
  if(!local&&!supplement.checked)url.searchParams.set("baseline","1");else url.searchParams.delete("baseline");
  url.searchParams.set("loop",Number(state.loop));
  url.searchParams.set("time",activeTime());
  url.searchParams.set("speed",state.speed);
  url.searchParams.set("station",yardOpen?$("yardStation").value:state.station);
  url.searchParams.set("play",Number(state.playing));
  if(yardOpen){
    url.searchParams.set("span",document.querySelector('[data-hours][aria-pressed="true"]')?.dataset.hours||"1");
    url.searchParams.set("sources",Number($("sourcedOnly").checked));
    url.searchParams.set("expand",Number($("yardFull").getAttribute("aria-pressed")==="true"));
    url.searchParams.set("times",Number(!$("yardLine").hidden));
  }
  if(url.href===location.href)location.reload();
  else if(replace)location.replace(url.href);
  else location.assign(url.href);
}
window.addEventListener("pageshow",e=>{
  datePicker.value=keyOfEdition(selectedEdition);
  supplement.checked=!baselineMode;
  if(e.persisted)refreshDates().catch(()=>{});
});
if(data.baseline)txt("weekday","快照");
if(localVersion)txt("weekday","本地");
if(localWarning)toast(localWarning);
txt("throughCount",data.through+" 趟");
$("throughCount").closest("label").hidden=!data.through;
html("legend",rail.types.map(t=>'<span><b style="--color:'+t.color+';--ink-day:'+t.ink+'"></b>'+t.name+'</span>').join("")+
  '<span class="stationLegend"><i class="hasCall"></i>有停站</span><span><i class="noCall"></i>其他站点</span>');
html("types",rail.types.map(t=>'<label><em style="--color:'+t.color+';--ink-day:'+t.ink+'"></em>'+t.name+'<input type="checkbox" checked data-type="'+t.key+'"></label>').join(""));
function themeIcon(){
  const light=isLight(),label=light?"切换深色界面":"切换浅色界面";
  $("theme").title=label;$("theme").setAttribute("aria-label",label);
  html("theme",light?'<i><svg viewBox="0 0 24 24" stroke="currentColor" fill="none"><path d="M20.7 13.3A9 9 0 0 1 10.6 3a9.1 9.1 0 1 0 10.1 10.3Z"/></svg></i>':
    '<i><svg viewBox="0 0 24 24" stroke="currentColor" fill="none"><circle cx="12" cy="12" r="4"/><path d="M12 1v4m0 14v4M1 12h4m14 0h4M4 4l3 3m10 10 3 3M4 20l3-3M17 7l3-3"/></svg></i>');
  document.querySelector('meta[name="theme-color"]').content=light?"#ffffff":"#101b2a";
}
themeIcon();
on("theme",()=>{
  const theme=isLight()?"dark":"light";
  document.documentElement.dataset.theme=theme;
  try{localStorage.setItem("fujian-theme",theme);}catch{}
  themeIcon();scene.transform();drawBins(true);paint(true);
});
const typesInput=k=>$("types").querySelector('[data-type="'+k+'"]');
function showTrainType(tr){
  opts.types.add(tr.type.key);typesInput(tr.type.key).checked=true;
  if(tr.pass&&!opts.through){opts.through=true;$("layerMenu").querySelector("[data-opt=through]").checked=true;toast("已显示跨日和过境推算列车");}
}
function refreshFilters(){
  if(state.tr&&(!opts.types.has(state.tr.type.key)||(state.tr.pass&&!opts.through)))backToBoard();
  txt("total",fmt(rail.trains.filter(tr=>(!tr.pass||opts.through)&&opts.types.has(tr.type.key)).length));
  $("total").previousElementSibling.textContent=opts.types.size===TYPES.length?"全日行程":"筛选行程";
  scene.transform();paint(true);
}
on("layers",()=>toggle("layerMenu"));
$("layerMenu").onchange=e=>{
  const a=e.target;
  if(a.id==="supplement")return;
  if(a.dataset.type){if(a.checked)opts.types.add(a.dataset.type);else opts.types.delete(a.dataset.type);}
  else opts[a.dataset.opt]=a.checked;
  refreshFilters();
};
let dirty=true,prevSecond=-1,raf=0,active=[],lastTick=0,prevPaint=0;
let followBoard=true,boardRows=[],nextIndex=-1,rowH=46,first=-1,last=-1;
let multiOpen=false,yardOpen=false;
const stockPanel=makeStockPanel({rail,plan,$,modal,play,toTrain:(tr,n)=>{if(n)state.station=n;select(tr);},
  updated(tr){
    if(state.tr===tr&&$("stockDetails")){
      $("stockDetails").outerHTML=stockPanel.button(tr);
      $("stockDetails").onclick=()=>stockPanel.details(tr,state.station);
    }
    first=-1;yard.invalidateStock();paint(true);
  },
  toYard:visit=>{state.station=visit.name;pageMode("yard",true,visit.name);yard.focus(visit);}
});
on("stockList",()=>stockPanel.list(state.station));
on("stockYardList",()=>stockPanel.list($("yardStation").value));
const yard=makeYard({rail,plan,stockPanel,geometry,$,ico,esc,modal,seek,play,paint,clock:()=>state.t,
  openTrain:(tr,t,n)=>{if(n)state.station=n;seek(t);select(tr,t);},openStation:choose,openPass:passOnMap,showYard:n=>pageMode("yard",true,n),
  passSpeed:()=>{if(state.speed>10){state.speed=10;updateTransport();}}});
const dataPanel=makeDataPanel({rail,plan,yard,$,modal,esc,changeDay,refreshDates,bundledDay});
const multi=makeBoards({rail,plan,bypass:yard.bypass,geo:geographic,$,ico,esc,modal,paint,clock:()=>state.t,
  showYard:n=>pageMode("yard",true,n),
  showEvent:rec=>{state.station=rec.name;seek(rec.t);select(rec.tr,rec.t);},
  showStation:n=>{choose(n);scene.center(...scene.nodes[n],Math.max(4,scene.scale));paint(true);},
  showPass:passOnMap,showTrain:tr=>select(tr)
});
function pageMode(mode,push=true,station){
  const show=mode===true,platform=mode==="yard";
  if(show||platform)freight?.close();
  if(show===multiOpen&&platform===yardOpen&&!station)return;
  closeMenus();stopFollow();$("tip").hidden=true;
  multiOpen=show;yardOpen=platform;$("mapPage").hidden=show||platform;$("boardsPage").hidden=!show;
  $("yardPage").hidden=!platform;
  const switchName=platform?"全省地图":"站台占用";
  html("platforms",ico(platform?"Map":"TrainTrack")+"<span>"+switchName+"</span>");
  $("platforms").title=switchName;$("platforms").setAttribute("aria-label",switchName);
  $("platforms").setAttribute("aria-controls",platform?"mapPage":"yardPage");
  const name=show?"全省地图":"多站看板";
  html("multi",ico(show?"Map":"PanelBottomClose")+"<span>"+name+"</span>");
  $("multi").title=name;$("multi").setAttribute("aria-label",name);
  $("multi").setAttribute("aria-controls",show?"mapPage":"boardsPage");
  if(push){
    const hash=show?"#boards":platform?"#platforms":"";
    const target=location.href.split("#")[0]+hash;
    try{history.pushState(null,"",target);}catch{location.hash=hash;}
  }
  multi.display(show);
  yard.display(platform,station);
  if(!show&&!platform)resize();
  lastTick=0;paint(true);
}
on("multi",()=>pageMode(!multiOpen));
on("platforms",()=>pageMode(yardOpen?false:"yard",true,yardOpen?undefined:mainStations.includes(state.station)?state.station:"福州"));
on("stationYard",()=>pageMode("yard",true,state.station));
const readPage=()=>pageMode(location.hash==="#platforms"?"yard":location.hash==="#boards",false);
window.addEventListener("popstate",readPage);
function schedule(){if(!raf&&!document.hidden)raf=requestAnimationFrame(frame);}
function paint(all=false){dirty=true;if(all)prevSecond=-1;schedule();}
function tick(now){
  if(state.playing&&lastTick){
    state.t+=Math.max(0,now-lastTick)*.001*state.speed;
    if(state.t>=86400){
      if(state.loop){state.t%=86400;followBoard=true;if(multiOpen)multi.sync();}
      else {state.t=86399;state.playing=false;updateTransport();}
    }
  }
  lastTick=now;
}
function frame(now){
  raf=0;tick(now);
  if(dirty||now-prevPaint>=1000/(multiOpen?30:60)-.75){
    render();dirty=false;prevPaint=now;
  }
  if(state.playing)schedule();
}
function render(){
  const t=activeTime();
  if(yardOpen)yard.draw();
  else if(multiOpen)multi.draw();
  else {
    active=freight?.only?[]:rail.active(state.t,opts);
    scene.draw(active,state.tr,state.follow);
    freight?.render();
  }
  if(t===prevSecond)return;
  prevSecond=t;
  $("clock").querySelector("time").textContent=hms(t);
  $("scrub").value=t;$("scrub").setAttribute("aria-valuetext",hms(t));
  $("scrub").parentNode.style.setProperty("--frac",100*t/86399+"%");
  drawBins();
  if(multiOpen||yardOpen)return;
  const focus=state.tr&&active.find(x=>x.tr===state.tr);
  const d=active.reduce((a,p)=>a+(p.s.at?1:0),0);
  txt("moving",active.length-d);txt("dwelling",d);
  $("map").classList.toggle("day",opts.cycle&&t>=21600&&t<64800);
  $("map").classList.toggle("night",opts.cycle&&(t<21600||t>=64800));
  if(state.tr){
    detailClock(focus);
    if(state.follow&&!focus){stopFollow();toast("列车已驶出示意范围");}
  }else if(!freight?.visible)updateBoard();
  if(hover&&!$("tip").hidden)showTip(...hover);
}
function updateTransport(){
  const playing=state.playing;
  use("play",playing?"Pause":"Play");$("play").title=(playing?"暂停":"播放")+" (空格)";
  $("play").setAttribute("aria-label",playing?"暂停":"播放");
  txt("speedLabel",state.speed+"×");$("loop").setAttribute("aria-pressed",String(state.loop));
}
function play(value){
  if(state.playing===value)return;
  if(value&&state.t>=86399)state.t=0;
  state.playing=value;lastTick=performance.now();
  updateTransport();paint();
}
function seek(t,pause=true){
  if(pause)play(false);
  state.t=clamp(t,0,86399);lastTick=performance.now();followBoard=true;
  if(multiOpen)multi.sync();
  nextIndex=-1;prevSecond=-1;paint();
}
function step(n){seek(state.t+n);}
document.addEventListener("visibilitychange",()=>{lastTick=0;if(!document.hidden)paint(true);});
let histBin=-1;
function drawBins(force=false){
  const b=Math.floor(state.t/600);
  if(!force&&b===histBin)return;
  const can=$("activity"),w=can.clientWidth,h=can.clientHeight,ratio=Math.min(devicePixelRatio,2);
  if(!w||!h)return;
  histBin=b;can.width=Math.round(w*ratio);can.height=Math.round(h*ratio);
  const ctx=can.getContext("2d");ctx.scale(ratio,ratio);
  const bins=freight?.only?freight.bins:rail.bins;
  let peak=Math.max(1,...bins),unit=w/bins.length;
  bins.forEach((v,i)=>{
    let height=v?Math.max(1,v/peak*(h-3)):0;
    ctx.fillStyle=isLight()?(i<=b?"#5ba29f":"#c1cfd8"):(i<=b?"#318477":"#314b61");ctx.fillRect(i*unit,h-height,Math.max(1,unit*.73),height);
  });
}
$("speed").querySelector("span").id="speedLabel";
html("ticks",Array.from({length:13},(_,i)=>"<span>"+pad(i*2)+(innerWidth>1250?":00":"")+"</span>").join(""));
const speeds=[1,5,10,30,60,120,144,300,600];
if(speeds.includes(+replayParams.get("speed")))state.speed=+replayParams.get("speed");
html("speedMenu",speeds.map(v=>'<button data-speed="'+v+'">'+v+'×</button>').join(""));
on("speed",()=>{toggle("speedMenu");for(let b of $("speedMenu").children)b.classList.toggle("chosen",+b.dataset.speed===state.speed);});
on("speedMenu",e=>{if(e.target.dataset.speed){tick(performance.now());state.speed=+e.target.dataset.speed;updateTransport();closeMenus();paint();}});
on("loop",()=>{state.loop=!state.loop;updateTransport();toast(state.loop?"已开启全天循环":"播放到当日结束后暂停");});
on("play",()=>play(!state.playing));on("back",()=>step(-300));on("forward",()=>step(300));
let resume=false;
$("scrub").onpointerdown=()=>{resume=state.playing;play(false);};
$("scrub").oninput=e=>seek(+e.target.value);
const release=()=>{if(resume&&state.t<86399)play(true);resume=false;};
window.addEventListener("pointerup",release);window.addEventListener("pointercancel",release);
$("scrub").onpointermove=e=>{
  const r=e.target.getBoundingClientRect(),x=clamp(e.clientX-r.left,0,r.width);
  const t=Math.floor(x*86399/r.width),n=Math.floor(t/600);
  let p=$("preview");p.hidden=false;p.style.left=clamp(x,53,r.width-53)+"px";
  p.textContent=hms(t)+" · "+(freight?.only?freight.bins[n]+" 条货运记录 / 10 分":rail.bins[n]+" 次 / 10 分");
};
$("scrub").onpointerleave=()=>$("preview").hidden=true;
on("clock",()=>{if(toggle("jump")){$("timeinput").value=hms(state.t);$("timeinput").focus();}});
$("jump").onsubmit=e=>{e.preventDefault();const a=$("timeinput").value.split(":").map(Number);seek(a[0]*3600+a[1]*60+(a[2]||0));closeMenus();};
html("presets",[0,7,12,18].map(t=>'<button type="button" data-h="'+t+'">'+pad(t)+':00</button>').join(""));
on("presets",e=>{if(e.target.dataset.h){seek(3600*e.target.dataset.h);closeMenus();}});
function panel(open){
  $("side").hidden=!open;
  use("panel",open?"PanelRightClose":"PanelRightOpen");
  $("panel").title=open?"收起侧栏":"展开侧栏";$("panel").setAttribute("aria-label",$("panel").title);
  if(open&&small.matches){
    if(!$("mobileClose")){
      let b=document.createElement("button");b.id="mobileClose";b.innerHTML=ico("X");b.setAttribute("aria-label","关闭侧栏");
      b.onclick=()=>panel(false);$("side").appendChild(b);
    }
  }
  first=-1;nextIndex=-1;paint(true);
}
on("panel",()=>panel($("side").hidden));
function initialView(){scene.reset();}
function setMode(real,initial=false){
  if(!initial&&scene.geo===real)return;
  closeMenus();$("tip").hidden=true;
  scene=real?geographic:schematic;
  $("map").classList.toggle("geoview",real);
  $("real").setAttribute("aria-pressed",String(real));
  $("diagram").setAttribute("aria-pressed",String(!real));
  $("geographic").hidden=!real;$("scene").hidden=real;
  scene.select(state.tr?null:state.station,state.tr);
  scene.resize();initialView();
  if(!initial){
    if(scene.line)scene.fitBounds(geometry.lines.get(scene.line).items);
    try{localStorage.setItem("fujian-base",real?"geo":"diagram");}catch{}
    if(state.follow)scene.scale=5;
    else if(state.tr)scene.fitJourney(state.tr);
    paint(true);
  }
}
on("real",()=>setMode(true));on("diagram",()=>setMode(false));
on("network",()=>{clearLine();stopFollow();geographic.all();paint();});
small.addEventListener("change",()=>{
  panel(!small.matches);scene.resize();
  if(freight?.visible)freight.fit();else if(!state.follow)initialView();
});
function choose(n){
  freight?.close();
  pageMode(false);
  closeMenus();stopFollow();state.station=n;state.tr=null;state.tab="all";
  $("board").hidden=false;$("detail").hidden=true;
  panel(true);scene.select(n,null);
  const [x,y]=scene.nodes[n];
  scene.transform();
  scene.center(x,y,Math.max(scene.scale,5));
  if(sites[n][3].startsWith("旧")||sites[n][3].startsWith("在建")){
    const key=sites[n][3].startsWith("旧")?"old":"works";
    opts[key]=true;document.querySelector('[data-opt="'+key+'"]').checked=true;scene.transform();
  }
  loadBoard();paint(true);
}
function backToBoard(){
  state.tr=null;stopFollow();$("board").hidden=false;$("detail").hidden=true;
  scene.select(state.station,null);scene.transform();loadBoard();paint(true);
}
function loadBoard(){
  const n=state.station,st=rail.byStation[n];
  txt("stationName",stName(n));
  const [city,code,_,cat,near,osm,url]=sites[n];
  html("stationTotal",st.calls.length?'全日 <b>'+st.calls.length+'</b> 站次':esc(cat));
  $("stationYard").hidden=!code;
  $("nearby").hidden=/^(旧|在建|滨海快线)/.test(cat);
  const meta=[city&&city+"市",code,osm?link(url||"https://www.openstreetmap.org/node/"+osm,"OSM"):""].filter(Boolean);
  const section=plan.stations[n]?.layout.section;
  if(!localVersion&&n==="莆田")meta.push(link("莆田站核验.html?date="+plan.date+(rail.data.baseline?"&baseline=1":""),"逐车核验"));
  const lines=names=>names.map(l=>geometry.lines.has(l)?'<button data-line="'+esc(l)+'">'+esc(l)+'</button>':esc(l)).join("　");
  const lineInfo=section?.passengerLines?'<div>客运　'+lines(section.passengerLines)+'</div><div>货运　'+lines(section.freightLines)+'</div>':
    near.length?'<div>附近轨道　'+lines(near)+'</div>':"";
  html("stationMeta",meta.join(" · ")+lineInfo);
  for(const b of $("tabs").children)b.classList.toggle("active",b.dataset.tab===state.tab);
  txt("direction",({arr:"来自",dep:"开往",all:"来自 / 开往"})[state.tab]);
  followBoard=true;
  boardRows=st[state.tab];first=-1;last=-1;nextIndex=-1;
  rowH=parseFloat(getComputedStyle(document.body).getPropertyValue("--row"));
  $("rows").style.height=boardRows.length?rowH*boardRows.length+"px":"100%";
  const xy=window.GEO.nodes[n];
  const empty=st.calls.length?"此分类没有到发事件":cat.startsWith("滨海快线")?"滨海快线独立运营<br>未收录逐车时刻":cat.startsWith("旧")?"历史站址 · 无当日客运记录":cat.startsWith("在建")?"在建线站点 · 无当日客运记录":"当天没有匹配到国铁客运停站";
  html("rows",boardRows.length?"":'<div class="empty">'+empty+'<br><small>'+xy[0].toFixed(5)+'° E　'+xy[1].toFixed(5)+'° N</small></div>');
  $("now").disabled=!boardRows.length;
  updateBoard(true);
}
function updateBoard(force=false){
  if(state.tr||$("side").hidden)return;
  let n=firstAt(boardRows,activeTime());
  if(n!==nextIndex||force){
    nextIndex=n;
    const st=rail.byStation[state.station];
    txt("boardfoot","");
    html("boardfoot",'<span>到达 '+st.arr.length+' · 出发 '+st.dep.length+'</span><span>'+(boardRows.length?(n===boardRows.length?"今日已结束":"剩余 "+(boardRows.length-n)+" 次"):"无到发记录")+'</span>');
    if(followBoard)$("scroll").scrollTop=Math.max(0,n-1)*rowH;
    first=-1;visibleRows();
  }
}
function visibleRows(){
  if(!boardRows.length||state.tr||$("side").hidden)return;
  const scroll=$("scroll"),a=Math.max(0,Math.floor(scroll.scrollTop/rowH)-3),b=Math.min(boardRows.length,Math.ceil((scroll.scrollTop+scroll.clientHeight)/rowH)+4);
  if(a===first&&b===last)return;
  first=a;last=b;
  let str="";
  for(let i=a;i<b;i++){
    const {t,tr,kind,code}=boardRows[i],arr=kind==="arr";
    const stock=Stock.get(tr),label=stock.known?(stock.dated?"":"≈")+stock.model:"";
    str+='<button class="boardrow '+(i===nextIndex?"next":i<nextIndex?"past":"")+'" data-row="'+i+'" style="top:'+i*rowH+'px" title="'+esc(tr.name+" · "+ep(tr)+" · "+Stock.get(tr).text)+'"><time>'+hhmm(t)+'</time><b class="'+(code.length>7?"long":"")+'"'+(label?' data-model="'+esc(label)+'"':'')+'>'+esc(code)+'</b><span class="tag '+kind+'">'+(arr?"到":"发")+'</span><span class="dest">'+esc(arr?tr.start:tr.end)+'</span></button>';
  }
  html("rows",str);
}
$("scroll").addEventListener("scroll",visibleRows,{passive:true});
for(const ev of ["wheel","touchstart","keydown","pointerdown"])$("scroll").addEventListener(ev,()=>followBoard=false,{passive:true});
on("now",()=>{followBoard=true;updateBoard(true);});
on("rows",e=>{let btn=e.target.closest("[data-row]");if(btn){let rec=boardRows[btn.dataset.row];select(rec.tr,rec.t);}});
on("tabs",e=>{if(e.target.dataset.tab){state.tab=e.target.dataset.tab;loadBoard();}});
function passOnMap({name,t,tr}){
  state.station=name;seek(t);select(tr,t);
  if(small.matches)panel(false);
  const pos=rail.locate(tr,t);
  if(!pos)return;
  const [x,y]=geoPosition(geometry.nodes,pos),[u,v]=scene.nodes[name];
  // Keep both the actual passage point and the station in view on long bypasses.
  const z=Math.min(36,Math.min(scene.w,scene.h)*.65/(scene.fit*Math.max(1,Math.hypot(x-u,y-v))));
  scene.center((x+u)/2,(y+v)/2,z);paint(true);
}
function passList(name){
  if(sites[name]?.[1])return yard.passRoster(name,true);
  play(false);
  const entries=nearbyPasses(geometry,rail,name);
  modal(esc(stName(name))+" · 附近通过",'<p>按推定走线距站点 150 米以内估计，共 '+entries.length+' 次。可能经过相邻线路，不计入客运到发或站台占用。点击车次定位到经过时刻。</p>'+
    '<div class="rosterTools"><input id="passFind" type="search" placeholder="车次、区间、方向或线路" aria-label="查找附近通过列车"></div><div id="passList"></div>');
  const box=$("passList");
  function list(){
    const q=$("passFind").value.toUpperCase().trim();
    box.innerHTML=entries.map(({s,tr,t},i)=>{
      const leg=shortN(s.n)+" → "+shortN(s.dest),lines=trackLines(s).join(" · ");
      if(q&&![tr.name,tr.start,tr.end,leg,lines].some(n=>n.includes(q)))return "";
      return '<button data-passage="'+i+'"><time>约 '+hhmm(t)+'</time><b>'+esc(tr.name)+'</b><span>'+esc(leg)+'</span><small>'+esc(tr.start+" → "+tr.end+"　"+lines)+'</small></button>';
    }).join("")||'<p>没有匹配的推算记录</p>';
    if(!q){
      const idx=Math.max(0,firstAt(entries,state.t)-1);
      const el=box.children[idx];
      if(el)box.scrollTop=el.offsetTop;
    }else box.scrollTop=0;
  }
  $("passFind").oninput=list;list();
  box.onclick=e=>{
    const b=e.target.closest("[data-passage]");if(!b)return;
    const {tr,t}=entries[+b.dataset.passage];
    $("dialog").close();state.station=name;
    seek(t);select(tr,t);
    if(small.matches)panel(false);
    scene.center(...scene.nodes[name],36);paint(true);
  };
}
on("nearby",()=>passList(state.station));

function pick(){
  let str="";
  const groups=new Map();
  for(const n of rail.stations){
    const [city,code,,kind]=sites[n],key=city?city+"市":kind.split(" · ")[0];
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(n);
  }
  for(const [city,names] of groups){
    str+="<h3>"+esc(city)+" · "+names.length+"</h3>";
    for(const n of names){
      const count=rail.byStation[n].calls.length;
      str+='<button data-n="'+esc(n)+'" class="'+(state.station===n?"chosen":"")+'">'+esc(n)+'<small>'+(count||"—")+'</small></button>';
    }
  }
  html("picker",str);toggle("picker");
  $("picker").querySelector(".chosen")?.scrollIntoView({block:"center"});
}
on("chooseStation",pick);
on("picker",e=>{let btn=e.target.closest("[data-n]");if(btn)choose(btn.dataset.n);});
let selectedTime=null,detailStep=-2;
const inDay=t=>t!=null&&t>=0&&t<86400;
function jumpTime(tr){
  if(inDay(selectedTime))return selectedTime;
  const a=tr.calls.flatMap(c=>[c.a,c.b]).find(inDay);
  return a??clamp(tr.from,0,86399);
}
function select(tr,when=null){
  freight?.close();
  if(!tr)return;
  pageMode(false);
  closeMenus();stopFollow();showTrainType(tr);state.tr=tr;selectedTime=when;detailStep=-2;
  $("board").hidden=true;$("detail").hidden=false;panel(true);clearLine();scene.select(null,tr);
  scene.fitJourney(tr);
  const go=jumpTime(tr);
  let str='<div class="dheader"><button id="return">'+ico("ArrowLeft")+'车站到发</button><small>'+esc(tr.day.slice(5).replace("-","月"))+'日始发</small></div>'+
    '<div class="dtop"><h2>'+esc(tr.name)+'</h2><span class="tag" style="color:'+tr.color+';background:'+tr.color+'17">'+(tr.transit?"过境推算":tr.pass?"跨日推算":tr.type.name)+'</span></div>'+
    stockPanel.button(tr)+
    '<div class="endpoints">'+(esc(tr.start)+ico("ArrowRight")+esc(tr.end))+'</div><div class="status" id="where"></div>'+
    '<div class="dbtns"><button id="goto">'+ico("Clock3")+'跳至 '+hhmm(go)+'</button><button id="follow" class="primary"></button></div>'+
    '<button id="showRoute">'+ico("Route")+'查看图内走线'+ico("ChevronRight")+'</button>'+
    '<div class="triprow cols"><span>全程 '+tr.stops.length+' 站</span><span>到达</span><span>开车</span></div><div class="triplist" id="triplist">';
  tr.stops.forEach(([name,a,b,local,code,terminal],k)=>{
    const t=[a,b].find(inDay),enabled=t!=null;
    const c=plan.get(tr,k);
    let label="";
    if(c){
      const layout=plan.stations[name].layout;
      const field=PlatformPlan.field(layout,c.face);
      const face=laneName(c.face);
      const text=[field,face,PlatformPlan.label(c)].filter(Boolean).join(" ");
      label='<small class="platformTag" title="查看本站站台占用">'+esc(text)+'</small>';
    }
    str+='<button class="triprow '+(local?"local":"")+'" data-k="'+k+'" '+(enabled?'title="跳转至 '+hhmm(t)+'"':'disabled')+'><span class="name">'+esc(name)+((code||terminal)&&tr.codes.length>1&&local?'<small>'+esc(code||terminal)+'</small>':"")+label+'</span><time>'+ntime(a)+'</time><time>'+ntime(b)+'</time></button>';
  });
  const src={compass:"车次罗盘",gtfs:"铁路 GTFS",panorama:"中国铁路全景",railgo:"RailGo · 12 月 27 日补核"}[tr.src]||tr.src;
  str+='</div><div class="tripnote">'+esc(src)+' · '+(tr.transit?"推算经杭深线过境，全程无福建停站":tr.pass?"跨日边界推算，未计入停站":"亮点为省内停站，点击可跳转时刻")+'</div>';
  html("detail",str);
  $("stockDetails").onclick=()=>stockPanel.details(tr,state.station);
  on("return",backToBoard);
  on("showRoute",()=>routeDialog(tr));
  on("goto",()=>{seek(go);if(small.matches)panel(false);});
  on("follow",()=>{
    if(state.follow){stopFollow();paint();return;}
    if(!rail.locate(tr,state.t)||state.t>=tr.to)seek(Math.max(0,tr.from));
    state.follow=true;$("scene").style.willChange="transform";scene.scale=Math.max(5,scene.scale);
    if(small.matches)panel(false);
    $("stopFollow").hidden=false;$("stopFollow").querySelector("span").textContent="跟随 "+tr.name;
    setFollowText();play(true);paint(true);
  });
  on("triplist",e=>{
    const row=e.target.closest("button[data-k]");if(!row||row.disabled)return;
    const [,a,b]=tr.stops[+row.dataset.k];let t=[a,b].find(inDay);
    if(e.target.classList.contains("platformTag")){
      const visit=plan.get(tr,+row.dataset.k);
      pageMode("yard",true,visit.name);
      yard.focus(visit);return;
    }
    if(inDay(b)&&e.target===row.lastElementChild)t=b;
    if(inDay(t))seek(t);
  });
  setFollowText();refreshFilters();
  detailClock(rail.locate(tr,state.t));
  const firstLocal=tr.stops.findIndex(s=>s[3]);
  if(firstLocal>0)$("triplist").scrollTop=(firstLocal-1)*40;
}
function setFollowText(){if($("follow"))html("follow",ico(state.follow?"X":"LocateFixed")+(state.follow?"取消跟随":"跟随列车"));}
function stopFollow(){
  if(!state.follow)return;
  state.follow=false;$("scene").style.willChange="";$("stopFollow").hidden=true;setFollowText();
}
on("stopFollow",()=>{stopFollow();if(freight?.visible)freight.fit();else scene.reset();paint();});
function detailClock(p){
  const tr=state.tr,t=state.t;
  let headline="",sub="",idx=-1;
  if(!p){
    headline=t<tr.from?"尚未进入示意范围":t>tr.to?"已离开示意范围":"当前在示意范围外";
    sub="图内时段 "+ntime(tr.from)+" – "+ntime(tr.to)+(tr.pass?" · 推算":"");
  }else{
    const {s}=p;
    let a=tr.stops.findIndex(x=>x[1]!=null&&x[1]>=t);
    idx=s.at&&s.stop?s.stop.k:a;
    if(s.at){
      headline=esc(s.n)+(s.stop?.b==null?" · 终到":" · 停站中");
      const code=s.stop&&rail.eventCode(tr,s.stop.k,"dep");
      sub=s.stop?.b!=null?"计划 "+hhmm(s.b)+" 开"+(code&&code!==s.code?" · 开出车次 "+esc(code):""):"计划 "+hhmm(s.a)+" 到达";
    }else{
      headline=esc(s.code)+" · "+shortN(s.n)+" → "+shortN(s.dest);
      sub="位置推算"+(a>=0?" · 下一停站 "+esc(tr.stops[a][0])+" "+ntime(tr.stops[a][1]):"");
    }
  }
  const line=p&&!p.s.at?routeLabels(tr,p.s).join(" / "):"";
  const label="<strong>"+headline+"</strong><small>"+sub+"</small>"+(line?'<small>推定线路 · '+esc(line)+'</small>':"");
  if($("where").dataset.label!==label){$("where").dataset.label=label;html("where",label);}
  if(idx!==detailStep){
    const list=$("triplist");list.querySelector(".active")?.classList.remove("active");
    if(idx>=0){
      list.children[idx].classList.add("active");
      if(state.follow||detailStep===-2)list.scrollTop=Math.max(0,40*idx-list.clientHeight/2+22);
    }
    detailStep=idx;
  }
}
let matches=[],resultKey=0;
function search(){
  const input=$("search"),typed=input.value.trim().toUpperCase().replace(/\s+/g,"");
  const q=Object.hasOwn(sites,typed)?typed:typed.replace(/站$/,"");
  closeMenus();let str="";matches=[];resultKey=0;
  if(!q)return;
  const cargoResults=()=>{
    for(const f of freight.search(q)){
      str+='<button data-find="'+matches.length+'"><b class="fc-search">'+esc(f.title)+'</b><small>货运 · '+esc(f.desc)+'</small></button>';
      matches.push({freight:f});
    }
  };
  if(freight.only){
    cargoResults();
    html("results",str||'<div class="empty">未找到货运车次或站点</div>');
    $("results").hidden=false;$("results").firstElementChild?.classList.add("on");$("results").scrollTop=0;return;
  }
  const city=q.replace(/市$/,"");
  if(cities.has(city)&&q.endsWith("市")&&!sites[q]){
    str+='<button data-find="0"><strong>'+esc(q)+'</strong><small>查看市内 '+cities.get(city).length+' 个有停站的车站</small></button>';
    matches.push({city});
  }
  const stations=rail.stations.filter(n=>n.toUpperCase().includes(q)||sites[n][1]===q||sites[n][2].toUpperCase().split(" ").some(s=>s.startsWith(q))).sort((a,b)=>Number(b===q||sites[b][1]===q)-Number(a===q||sites[a][1]===q)||data.counts[b]-data.counts[a]);
  for(const name of stations.slice(0,40)){
    const n=rail.byStation[name].calls.length;
    str+='<button data-find="'+matches.length+'"><strong>'+esc(stName(name))+'</strong><small>'+(n?n+" 站次":esc(sites[name][3]))+'</small></button>';matches.push({name});
  }
  for(const l of lines)if((l.name+(LINE_ALIAS[l.name]||"")+l.name.replace(/线$/,"铁路")).includes(q)){
    str+='<button data-find="'+matches.length+'">'+ico("Route")+'<b>'+esc(l.name)+'</b><small>'+(l.trains.size?l.trains.size+" 趟推定":"线路")+'</small></button>';
    matches.push({line:l.name});
  }
  const list=rail.trains.filter(tr=>tr.name.includes(q)||(tr.start===tr.end&&"环闽环线".includes(q))).sort((a,b)=>
    Number(b.codes.includes(q))-Number(a.codes.includes(q))||Number(b.codes.some(c=>c.startsWith(q)))-Number(a.codes.some(c=>c.startsWith(q)))||Number(!!a.pass)-Number(!!b.pass)||a.from-b.from);
  for(let tr of list.slice(0,60)){
    const extra=tr.start===tr.end?"环线 · "+hhmm(tr.from)+" 开":(tr.transit?"过境推算 · ":tr.pass?"跨日推算 · ":"")+tr.day.slice(5)+" 始发";
    str+='<button data-find="'+matches.length+'"><b class="traincode" style="color:'+tr.color+'">'+esc(tr.name)+'</b><small>'+ep(tr)+' · '+extra+'</small></button>';
    matches.push({tr});
  }
  cargoResults();
  for(let pending of data.pending)if(pending.code.includes(q))str+='<div class="empty">'+esc(pending.code+" "+pending.from+" → "+pending.to)+'<br>'+esc((localVersion?"未计入计划 · ":"")+pending.reason)+'</div>';
  if(list.length>60)str+='<h3>仅显示前 60 条，可继续输入车次</h3>';
  html("results",str||'<div class="empty">未找到匹配的车次或省内车站</div>');
  $("results").hidden=false;$("results").firstElementChild?.classList.add("on");$("results").scrollTop=0;
}
function openResult(i){
  let m=matches[i];if(!m)return;
  $("search").value="";$("search").blur();closeMenus();if(m.freight){freight.activate(m.freight);return;}m.city?cityView(m.city):m.tr?select(m.tr):m.line?focusLine(m.line):choose(m.name);
}
$("search").oninput=search;$("search").onfocus=search;
$("search").onkeydown=e=>{
  if(e.isComposing)return;
  if(e.key==="Enter"){openResult(resultKey);e.preventDefault();}
  if(e.key==="Escape"){$("search").blur();closeMenus();}
  if(["ArrowDown","ArrowUp"].includes(e.key)&&matches.length){
    e.preventDefault();
    let a=$("results").children;a[resultKey]?.classList.remove("on");
    resultKey=(resultKey+(e.key==="ArrowDown"?1:-1)+matches.length)%matches.length;
    a[resultKey]?.classList.add("on");a[resultKey]?.scrollIntoView({block:"nearest"});
  }
};
on("results",e=>{const b=e.target.closest("[data-find]");if(b)openResult(+b.dataset.find);});
let hover=null;
const canvas=$("traffic");
function coords(e){let r=canvas.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];}
function showTip(x,y){
  if(pointers.size||!$("overlap").hidden)return;
  const cargo=freight.hit(x,y);
  const hit=cargo||(freight.only?null:scene.hit(x,y)),tip=$("tip");
  canvas.style.cursor=hit?"pointer":"";
  if(!hit){tip.hidden=true;return;}
  let line,extra;
  if(cargo){
    const e=cargo.event;
    line=e?esc(e.code||e.kind)+" · "+esc(freight.label(e.origin,e.date))+" → "+esc(freight.label(e.destination,e.date)):esc(freight.label(cargo.station))+" · 货运";
    extra=e?e.type+" · "+e.time+" "+esc(freight.label(e.station,e.date))+esc(e.action)+" · 记录时点":"查看站场到发";
  }
  else if(hit.p){let {tr,s}=hit.p;line=esc(s.code)+"　"+ep(tr);extra=shortN(s.n)+" → "+shortN(s.dest)+" · 位置推算";}
  else if(hit.group){line=esc(hit.name)+" · "+hit.group.length+" 趟在站";extra=hit.group.map(p=>esc(p.s.code)).slice(0,5).join("、");}
  else {line=stName(hit.name);const v=rail.byStation[hit.name].calls.length;extra=v?"全日 "+v+" 站次 · 查看到发":esc(sites[hit.name][3]);}
  if(!cargo&&hit.p)extra+="<br>"+esc(Stock.get(hit.p.tr).text);
  tip.innerHTML="<strong>"+line+"</strong><div>"+extra+"</div>";tip.hidden=false;
  const r=canvas.getBoundingClientRect();
  tip.style.left=clamp(r.left+x+13,4,innerWidth-tip.offsetWidth-6)+"px";
  tip.style.top=(y+r.top-tip.offsetHeight>5?y+r.top-tip.offsetHeight-10:y+r.top+14)+"px";
}
function hitAt(x,y){
  const cargo=freight.hit(x,y);
  if(cargo){$("tip").hidden=true;freight.activate(cargo);return;}
  const hit=freight.only?null:scene.hit(x,y);
  $("tip").hidden=true;
  if(!hit){if(small.matches)panel(false);return;}
  if(hit.p){select(hit.p.tr);return;}
  if(hit.group){
    const list=hit.group;
    html("overlap","<h3>"+hit.name+" · 当前停靠</h3>"+list.map(p=>'<button data-key="'+p.tr.key+'"><b class="traincode">'+esc(p.s.code)+'</b><small>'+esc(p.tr.end)+" · "+(p.s.stop?.b!=null?hhmm(p.s.b)+" 开":"终到")+'</small></button>').join(""));
    let box=$("overlap");box.hidden=false;
    box.style.left=clamp(x+11,5,scene.w-box.offsetWidth-5)+"px";box.style.top=clamp(y,5,scene.h-box.offsetHeight-5)+"px";return;
  }
  choose(hit.name);
}
on("overlap",e=>{let b=e.target.closest("[data-key]");if(b)select(rail.trains[b.dataset.key]);});
const pointers=new Map();let drag=false,start=null,pinch=null;
function pinchData(){const [[x,y],[a,b]]=Array.from(pointers.values());return [(x+a)/2,(y+b)/2,Math.hypot(x-a,y-b)];}
canvas.onpointerdown=e=>{
  if(e.button!==0)return;
  canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,coords(e));$("tip").hidden=true;
  if(pointers.size===1){drag=false;start=coords(e);}else{drag=true;pinch=pinchData();}
};
canvas.onpointermove=e=>{
  const [x,y]=coords(e);
  if(!pointers.has(e.pointerId)){if(e.pointerType==="mouse"){hover=[x,y];showTip(x,y);}return;}
  let old=pointers.get(e.pointerId);pointers.set(e.pointerId,[x,y]);
  if(!drag&&Math.hypot(start[0]-x,start[1]-y)<4)return;
  drag=true;canvas.classList.add("drag");stopFollow();
  if(pointers.size>=2){
    const next=pinchData();if(pinch&&pinch[2]>0){scene.dx+=next[0]-pinch[0];scene.dy+=next[1]-pinch[1];scene.zoom(next[2]/pinch[2],next[0],next[1]);}pinch=next;
  }else{scene.dx+=x-old[0];scene.dy+=y-old[1];scene.transform();}
  paint();
};
function up(e){
  if(!pointers.delete(e.pointerId))return;
  if(!drag&&e.type==="pointerup")hitAt(...coords(e));
  if(pointers.size<2)pinch=null;
  if(!pointers.size)canvas.classList.remove("drag");
}
canvas.onpointerup=up;canvas.onpointercancel=up;canvas.onlostpointercapture=up;
canvas.onpointerleave=()=>{hover=null;$("tip").hidden=true;};
canvas.addEventListener("wheel",e=>{e.preventDefault();scene.zoom(Math.exp(-clamp(e.deltaY,-200,200)*.0018),...coords(e));$("tip").hidden=true;paint();},{passive:false});
function zoom(f){scene.zoom(f);paint();}
on("plus",()=>zoom(1.28));on("minus",()=>zoom(1/1.28));on("reset",()=>{clearLine();stopFollow();if(freight?.visible)freight.fit();else scene.reset();paint();});
function modal(title,content){
  closeMenus();$("tip").hidden=true;
  html("modal",'<div class="mhead"><h2>'+title+'</h2><button id="closeDialog" aria-label="关闭">'+ico("X")+'</button></div>'+content);
  on("closeDialog",()=>$("dialog").close());
  $("dialog").showModal();$("dialog").scrollTop=0;
}
const cities=new Map(["福州","厦门","泉州","漳州","莆田","宁德","三明","南平","龙岩"].map(city=>[city,
  mainStations.filter(n=>sites[n][0]===city&&data.counts[n]).sort((a,b)=>data.counts[b]-data.counts[a])]));
html("cities",'<h3>按市定位</h3>'+[...cities].map(([city,names])=>'<button data-city="'+city+'" title="'+city+'市 · '+names.length+' 个计划停站车站">'+city+'<small>'+names.length+'</small></button>').join(""));
function cityView(city){
  const names=cities.get(city);
  clearLine();choose(names[0]);
  if(small.matches)panel(false);
  const boxes=names.map(n=>{const [x,y]=scene.nodes[n];return {x1:x-6,x2:x+6,y1:y-6,y2:y+6};});
  scene.fitBounds(boxes);paint(true);
}
on("cities",e=>{const b=e.target.closest("[data-city]");if(b)cityView(b.dataset.city);});
function clearLine(){
  $("clearLine").hidden=true;
  for(const view of [schematic,geographic]){view.line=null;view.invalidate();}
}
function focusLine(name){
  freight?.close();
  const line=geometry.lines.get(name);
  if(!line)return;
  if($("dialog").open)$("dialog").close();
  pageMode(false);closeMenus();stopFollow();
  if(state.tr)backToBoard();
  if(small.matches)panel(false);
  for(const view of [schematic,geographic]){view.line=name;view.invalidate();}
  $("clearLine").hidden=false;
  html("clearLine",ico("Route")+esc(name)+" · "+(line.trains.size?line.trains.size+" 趟推定":"参考线路")+ico("X"));
  scene.fitBounds(line.items);paint(true);
}
on("clearLine",()=>{clearLine();scene.reset();paint(true);});
on("stationMeta",e=>{const b=e.target.closest("[data-line]");if(b)focusLine(b.dataset.line);});
function lineBrowser(){
  const list=lines.map(({name,trains,kind})=>'<button data-line="'+esc(name)+'"><em style="background:'+ink(kind,isLight())+'"></em><b>'+esc(name)+'</b><small>'+esc(LINE_ALIAS[name]||"")+'</small><strong>'+(trains.size?trains.size+" 趟":"—")+'</strong></button>').join("");
  const loops=rail.trains.filter(t=>t.start===t.end&&!t.pass);
  const ring='<h3>环闽列车</h3><div id="circuits">'+loops.map(tr=>'<button data-loop="'+tr.key+'"><b>'+esc(tr.name)+'</b><span>'+esc(tr.start)+'出发</span><small>'+hhmm(tr.from)+' – '+hhmm(tr.to)+'</small></button>').join("")+'</div>';
  modal("全省铁路线路",ring+'<h3>线路与联络线</h3><p>点击线路查看走向。趟数按当天在福建有停站、且推定经过该线的行程去重统计。未匹配的线路保留在图上。　'+link("docs/逐线连通核验.csv","逐线核验 CSV")+'</p><div id="lineList">'+list+'</div>');
  $("circuits").onclick=e=>{
    const b=e.target.closest("[data-loop]");if(!b)return;
    const tr=rail.trains[+b.dataset.loop];$("dialog").close();seek(tr.from);select(tr,tr.from);
  };
  $("lineList").onclick=e=>{const b=e.target.closest("[data-line]");if(b)focusLine(b.dataset.line);};
}
on("tours",lineBrowser);
function routeDialog(tr){
  play(false);
  const legs=tr.sections.filter(s=>!s.at);
  const total=legs.reduce((a,s)=>a+s.edge.data.km,0);
  const offsets=[];
  for(let i=1;i<legs.length;i++){
    const prev=legs[i-1],next=legs[i];
    if(prev.dest!==next.n||prev.b>=86400||next.a<0)continue;
    const a=prev.edge,b=next.edge;
    const [x,y]=a.pts[prev.reverse?a.railStart:a.railEnd],[u,v]=b.pts[next.reverse?b.railEnd:b.railStart];
    const meters=Math.round(Math.hypot(x-u,y-v)*1000);
    if(meters>50)offsets.push(esc(next.n)+"站约 "+meters+" 米");
  }
  const hint=offsets.length?"<p>同站到发轨迹端点相距较远，"+offsets.join("、")+"。长圆站标涵盖两端，实际进路待核。</p>":"";
  let list="";
  legs.forEach((s,i)=>{
    const jumpable=s.b>0&&s.a<86400;
    list+='<button class="segment" data-leg="'+i+'" '+(jumpable?'':'disabled')+'>'+
      '<strong>'+esc(shortN(s.n))+' → '+esc(shortN(s.dest))+'</strong>'+
      '<span>'+esc(routeLabels(tr,s).join(" → "))+'</span>'+
      '<small>'+(s.edge.data.km).toFixed(1)+' km　'+(s.start?"":"约 ")+ntime(s.a)+' – '+(s.end?"":"约 ")+ntime(s.b)+'</small>'+ico("ChevronRight")+'</button>';
  });
  const notes=tr.transit?"按省外两站时刻推算经杭深线过境，未在福建办理客运。":tr.pass?"列车跨越零点，当天在省内无客运停站。":"停站来自客运计划。经过车站附近不代表停车。";
  modal(esc(tr.name)+" · 图内走线",'<p>'+notes+'</p>'+hint+'<p>共 '+legs.length+' 段，图内约 '+total.toFixed(1)+' 公里。点击区间跳转到该段中途，查看地图位置。图边为展示范围，非行政边界。</p><div id="routeList">'+list+'</div><p>同一走廊中可能有多条平行线或联络线，具体进路和通过时间未获铁路调度资料确认。</p>');
  $("routeList").onclick=e=>{
    const b=e.target.closest("[data-leg]");if(!b||b.disabled)return;
    const s=legs[b.dataset.leg],t=clamp(Math.floor((s.a+s.b)/2),0,86399);
    $("dialog").close();stopFollow();seek(t);
    if(small.matches)panel(false);
    if(!scene.geo)setMode(true);
    const p=rail.locate(tr,t);
    if(p){const [x,y]=scene.pos(p);scene.center(x,y,Math.max(4.4,scene.scale));}
    paint(true);
  };
}
function catalog(mode){
  // Use a frozen moment while a train is being chosen, including at high speeds.
  play(false);render();
  const label={all:"全日行程",run:"运行中",stop:"停站中"}[mode];
  const entries=mode==="all"?rail.trains.filter(tr=>(!tr.pass||opts.through)&&opts.types.has(tr.type.key))
    .sort((a,b)=>a.from-b.from).map(tr=>({tr,info:(tr.pass?"推算 ":"")+hhmm(tr.from)+" – "+hhmm(tr.to)})):
    active.filter(p=>!!p.s.at===(mode==="stop")).map(({tr,s})=>({tr,info:s.at?s.n+" · "+(s.stop?.b!=null?hhmm(s.b)+" 开":"终到"):shortN(s.n)+" → "+shortN(s.dest)}));
  modal(label+" · "+fmt(entries.length),'<p>'+data.date+" "+hms(state.t)+"　"+(mode==="all"?"按进入图面的时间排序":"已暂停回放，按图层筛选")+'</p><div id="catalog"></div>');
  const list=$("catalog");
  let next=0;
  function more(){
    list.querySelector(".more")?.remove();
    const rows=entries.slice(next,next+75);next+=rows.length;
    list.insertAdjacentHTML("beforeend",rows.map(({tr,info})=>'<button data-tr="'+tr.key+'"><b style="color:'+tr.color+'">'+esc(tr.name)+'</b><span>'+ep(tr)+'</span><small>'+esc(info)+'</small></button>').join("")+
      (next<entries.length?'<button class="more">继续加载</button>':!next?'<div class="empty">当前筛选下没有对应的行程</div>':""));
  }
  more();
  list.onclick=e=>{
    const b=e.target.closest("button");
    if(b?.classList.contains("more"))more();
    else if(b?.dataset.tr){$("dialog").close();select(rail.trains[b.dataset.tr]);}
  };
  list.onscroll=()=>{if(next<entries.length&&list.scrollTop+list.clientHeight>list.scrollHeight-120)more();};
}
on("movingList",()=>catalog("run"));on("dwellingList",()=>catalog("stop"));on("allList",()=>catalog("all"));
$("dialog").onclick=e=>{if(e.target===$("dialog"))$("dialog").close();};
on("help",()=>{
  const src=data.sources;
  modal("回放说明与数据来源",'<p>'+data.date+' · 北京时间 · '+selectedEdition[1]+'。运行图基准资料截至 '+data.asof+'。'+(localVersion?"本地版与三版预设分开存储。打开「数据」查看更新核验。":"元旦可在图层中切换是否计入补录的 11 趟。")+'全省 '+rail.stations.length+' 处站点，'+mainStations.filter(n=>data.counts[n]).length+' 站匹配到当日国铁客运停站。</p>'+
    '<h3>浏览福建铁路</h3><p>滚轮或双指缩放，拖动平移。圆点为有计划停站的车站，方框为其他站点。放大可查看车次、停站数量、线路所和其他铁路站点。点击「铁路线路」高亮线路。地理图与示意图共用轨道，示意图隐藏地物并加粗线路。</p>'+
    '<p>箭头表示列车方向。搜索站名、拼音、车次或线路，点列车查看全程、定位区间或跟随运行。在车站到发板点「附近通过」或在站台图点「通过」，可分开查看站内通过、站外绕行和待核记录，均不增加停站和占用统计。站台图独立显示跨日与过境推算，不受地图图层开关影响。组合车次可用任一号码检索，未核实具体换号点时保留组合号。</p>'+
    '<h3>回放控制</h3><p>点击日期切换运行图，点击左下角时钟跳时。每根柱代表 10 分钟内的计划到发次数。多站看板可同时选择多站，共用回放时钟。「当前时刻」恢复跟随。时刻上标为相对当日偏移。</p>'+
    '<p><kbd>空格</kbd> 播放 / 暂停　<kbd>←</kbd> <kbd>→</kbd> ±5 分钟　<kbd>/</kbd> 搜索<br><kbd>+</kbd> <kbd>−</kbd> 缩放　<kbd>0</kbd> 复位　<kbd>F</kbd> 全屏　<kbd>Esc</kbd> 返回</p>'+
    '<h3>数据边界</h3><p>图中位置、具体线路与省界通过时间按轨道和时刻推算。高亮列车时，长圆站标表示到发轨迹在同站不同位置，未推定站内道岔接续。站台面号为同日计划或历史对照，无法确认实占。M 行显示计划停站中面号待核的车次，不计入实体股道。无停站记录不代表停运。未获取完整货运、工程车、城际地铁逐车时刻，不含实际定位或正晚点。</p>'+
    '<p>轨道及底图 © '+link("https://www.openstreetmap.org/copyright","OpenStreetMap contributors")+' · ODbL 1.0。'+[[src.compass,"车次罗盘"],[src.panorama,"中国铁路全景"],[src.gtfs,"铁路 GTFS"],["https://api.railgo.dev/","RailGo"],["https://crh.lihugang.top/docs/api","Open CRH Tracker"],["https://www.china-emu.cn/","中国动车组"]].filter(([url])=>url).map(([url,n])=>link(url,n)).join("　")+'</p>'+
    '<p>GTFS 按 '+link("https://creativecommons.org/licenses/by/4.0/","CC BY 4.0")+' 筛选、换算和合并。图标来自 '+link("web/lucide-LICENSE.txt","Lucide")+'。'+esc(data.notice)+'</p>'+
    '<p>'+link("README.md","说明与核验")+'　'+(localVersion?link("docs/本地更新.md","本地更新说明"):link("data/"+data.date+(data.baseline?"/stations-baseline.csv":"/stations.csv"),"当日站次 CSV"))+'　'+link("docs/站点索引.csv","站点索引")+'</p>');
});
on("stats",()=>{
  const counts=Object.entries(data.counts).filter(x=>x[1]).sort((a,b)=>b[1]-a[1]);
  const arr=rail.events.filter(e=>e.kind==="arr").length;
  let hours=Array.from({length:24},(_,i)=>rail.bins.slice(6*i,6*i+6).reduce((a,b)=>a+b,0));
  const peak=Math.max(...hours),i=hours.indexOf(peak);
  const cities=new Map();
  for(const [name,v] of counts){
    const city=sites[name][0];
    cities.set(city,(cities.get(city)||0)+v);
  }
  const byCity=[...cities].sort((a,b)=>b[1]-a[1]);
  modal("全日运行统计",'<div class="overview">'+[["停靠行程",rail.trains.length-data.through],["省内站次",counts.reduce((s,c)=>s+c[1],0)],["计划到达",arr],["计划出发",rail.events.length-arr]].map(([k,v])=>'<div><small>'+k+'</small><b>'+fmt(v)+'</b></div>').join("")+'</div>'+
    '<h3>每小时到发次数</h3><p>高峰 '+pad(i)+':00 – '+pad(i+1)+':00 · '+peak+' 次。点击柱形跳转至对应时段。</p>'+
    '<div class="hourchart">'+hours.map((n,i)=>'<button data-hour="'+i+'" title="'+i+' 时 · '+n+' 次" aria-label="'+i+' 时 '+n+'次"><b style="height:'+n/peak*100+'%"></b><span>'+(i%2===0?pad(i):"")+'</span></button>').join("")+'</div>'+
    '<h3>九市站次</h3><div class="cityStats">'+byCity.map(([city,v])=>'<button data-city="'+city+'">'+esc(city)+' <b>'+fmt(v)+'</b></button>').join("")+'</div>'+
    '<h3>各站计划停靠次数</h3>' +counts.map(([n,v])=>'<button class="statline" data-station="'+n+'"><span>'+n+'</span><div><b style="width:'+100*v/counts[0][1]+'%"></b></div><strong>'+v+'</strong></button>').join("")+
    '<p>'+data.date+' · 仅统计当天有省内停站的行程，跨日和过境推算单列。到达和出发分开计次，同站停靠算一个站次。</p>');
});
on("modal",e=>{
  const b=e.target.closest("button");
  if(b?.dataset.hour){$("dialog").close();seek(3600*b.dataset.hour);}
  if(b?.dataset.city){$("dialog").close();cityView(b.dataset.city);}
  if(b?.dataset.station){$("dialog").close();choose(b.dataset.station);}
});
on("full",async()=>{
  try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}
  catch{toast("当前环境不支持全屏，请尝试 F11");}
});
document.onfullscreenchange=()=>use("full",document.fullscreenElement?"Minimize":"Maximize");
document.addEventListener("keydown",e=>{
  if(e.isComposing||e.metaKey||e.altKey||e.ctrlKey||$("dialog").open)return;
  if(e.key==="Escape"){
    if(menuNames.some(n=>!$(n).hidden))closeMenus();
    else if(freight?.visible)freight.close();
    else if(multiOpen||yardOpen)pageMode(false);
    else if(state.follow){stopFollow();scene.reset();paint();}
    else if(state.tr)backToBoard();
    else if(scene.line)$("clearLine").click();
    else if(small.matches)panel(false);
    return;
  }
  if(["INPUT","SELECT"].includes(e.target.tagName))return;
  if((multiOpen||yardOpen)&&["+","=","-","0"].includes(e.key))return;
  switch(e.key.toLowerCase()){
    case " ":if(e.target.tagName==="BUTTON"&&e.target.matches(":focus-visible"))return;play(!state.playing);break;
    case "arrowleft":step(-300);break;
    case "arrowright":step(300);break;
    case "f":$("full").click();break;
    case "+":case "=":zoom(1.28);break;
    case "-":zoom(1/1.28);break;
    case "0":$("reset").click();break;
    case "/":$("search").focus();break;
    default:return;
  }
  e.preventDefault();
});
function resize(){
  drawBins(true);
  if(multiOpen||yardOpen)return;
  scene.resize();
  if(freight?.visible){paint(true);return;}
  if(!state.tr){
    const rh=parseFloat(getComputedStyle(document.body).getPropertyValue("--row"));
    if(rowH!==rh)loadBoard();else{first=-1;visibleRows();}
  }
  paint(true);
}
new ResizeObserver(resize).observe($("map"));
window.addEventListener("resize",resize);
let priorGeo=true;
freight=makeFreight({$,esc,ico,scene:geographic,opts,state,passenger:data,small,paint,play,seek,modal,panel,drawBins,toast,
  prepare(){
    pageMode(false);closeMenus();stopFollow();$("tip").hidden=true;
    if(state.tr)backToBoard();
    clearLine();
    priorGeo=scene.geo;
    if(!priorGeo)setMode(true,true);
    scene.select(null,null);scene.transform();
  },
  restore(){
    setMode(priorGeo,true);panel(!small.matches);loadBoard();paint(true);
  }
});
let realDefault=true;
try{realDefault=localStorage.getItem("fujian-base")!=="diagram";}catch{}
panel(!small.matches);setMode(realDefault,true);loadBoard();
refreshFilters();drawBins(true);updateTransport();render();$("failure").hidden=true;
if(location.hash==="#platforms"){
  pageMode("yard",false,state.station);
  if(restoring){
    const span=Number(replayParams.get("span"));
    if([1,3,24].includes(span)&&(!matchMedia("(max-width:700px)").matches||replayParams.get("times")==="1"))
      document.querySelector('[data-hours="'+span+'"]').click();
    if(replayParams.get("sources")==="1")$("sourcedOnly").click();
    if(replayParams.get("expand")==="1"&&!matchMedia("(max-width:700px)").matches)$("yardFull").click();
  }
}else readPage();
if(!multiOpen&&!yardOpen&&["only","mixed"].includes(replayParams.get("freight")))
  freight.open(replayParams.get("freight")==="only");
play(!restoring||replayParams.get("play")==="1");
}catch(e){err(e);}
})();
