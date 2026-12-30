"use strict";
// The chart and station boards use the same set of platform intervals.
function makeYard({rail,plan,stockPanel,geometry,$,ico,esc,modal,seek,play,clock,openTrain,openStation,openPass,showYard,passSpeed,paint}){
  const canvas=$("yardCanvas"),chart=$("yardChart"),ctx=canvas.getContext("2d");
  const picker=$("yardStation"),line=$("yardLine");
  let shown=false,station,hours=1,only=false,last="",start,span,left,right,targets=[];
  const narrow=matchMedia("(max-width:700px)");
  const motion=$("yardMotion");
  let timeOnly=false,full=false,stage;
  const day=86400;
  const when=t=>t==null?"—":hhmm(t)+(dayTag(t)?" ("+dayTag(t)+")":"");
  const stamp=c=>c.a===null?when(c.b)+" 开":c.b===null?when(c.a)+" 到":when(c.a)+" – "+when(c.b);
  const laneLabel=c=>laneName(c.face);
  const describe=c=>c.tr.name+"　"+stamp(c)+"　"+laneLabel(c)+(c.face?" · "+PlatformPlan.label(c):"");
  const yNames=rail.stations.filter(n=>window.GEO.sites[n][1]);
  picker.innerHTML=yNames.map(n=>'<option value="'+esc(n)+'">'+esc(n)+'站</option>').join("");
  const bypass=[];
  const active=c=>PlatformPlan.at(c,clock(),only);
  const coverage=(total,referenced,dated,similar)=>[
    dated?"计划 "+dated:"","参考 "+(referenced-dated-similar),"相近 "+similar,
    "面号待核 "+(total-referenced)
  ].filter(Boolean);
  function atStation(n){
    station=plan.stations[yNames.includes(n)?n:yNames[0]];
    stage=new YardStage(motion,station,bypass);
    $("yardNext").disabled=only||!stage.schedule.starts.length;
    picker.value=station.name;chart.scrollTop=0;chart.scrollLeft=0;
    const {layout:l,calls,referenced,dated,similar=0,pending}=station;
    const sec=l.section;
    $("yardMeta").textContent=sec?.summary||"站场待核";
    $("yardMeta").title=sec?.note||"查看站场资料";
    canvas.setAttribute("aria-label",station.name+"站 · "+$("yardMeta").textContent+"。"+(sec?.description||"")+"。点车次查看详情");
    $("yardCoverage").textContent=calls.length?"全日 "+calls.length+" 站次　"+coverage(calls.length,referenced,dated,similar).join("　"):"未匹配停站";
    $("yardIssue").textContent=pending?pending+" 条未分配，见站次明细":"";
    $("yardNotice").textContent=sec?.rows.length?
      "数字为站台面号，金边为临轨侧。M 行显示面号待核的停站，不计入股道。":
      "站场位置待核，虚线只表示列车记录。";
    $("yardPass").title="站内通过、站外绕行及附近待核记录";
    $("passLegend").hidden=!station.passages.length;
    last="";paint();
  }
  function inspect(c){
    play(false);
    const field=PlatformPlan.field(station.layout,c.face);
    const reasons=[...new Set([c.reason,c.excluded,...c.ref.map(r=>r.reason)].filter(Boolean))];
    const sources=c.ref.map(r=>{
      const kind=r.source.includes("crh.lihugang")?"Open CRH Tracker":r.source.includes("china-emu")?"中国动车组":r.source.includes("railgo")||r.source.includes("zenglingkun")?"RailGo":"站台资料";
      return '<a rel="noreferrer" target="_blank" href="'+esc(r.source)+'">'+(r.quality==="dated"?"当日计划":kind)+
        (r.previousCode?" · 原车次 "+esc(r.previousCode):"")+' · '+esc(r.platform)+' 台</a>';
    });
    const pointOnly=only&&c.level!=="model"&&(c.a===null||c.b===null);
    const interval=PlatformPlan.window(c,pointOnly);
    const precise=t=>t%60?hms(t):when(t);
    const timeText=pointOnly?"只标到发时点":precise(interval[0])+" – "+precise(interval[1]);
    const jumpTime=clamp(!pointOnly&&c.face&&c.a===null?Math.max(c.from,c.time-60):c.time,0,day-1);
    modal(esc(c.name)+"站 · "+esc(c.tr.name),'<div class="yardDetail"><strong'+(c.face&&c.similar?' class="similar"':'')+'>'+esc(field?field+" · "+laneLabel(c):laneLabel(c))+(c.face?"　"+PlatformPlan.label(c):"")+'</strong><span>'+
      esc(c.tr.start)+' → '+esc(c.tr.end)+'</span></div>'+stockPanel.card(c.tr,c)+'<p>'+PlatformPlan.timeLabel(c)+'　'+stamp(c)+(c.face?'<br>'+(c.level==="model"?"图示时段":"图示占用")+'　'+timeText:"")+'</p>'+
      (reasons.length?'<p>'+reasons.map(esc).join("<br>")+'</p>':"")+
      (sources.length?'<p>'+sources.join("　")+'<br>'+(c.level==="dated"?"采用当日计划，临时调整以车站通知为准。":"无法确认参考站台号在回放当日有效。")+'</p>':'<p>本站有计划停站。M 行用于分开展示时段重叠的车次，编号与实际站台无关。</p>')+
      (c.a===null||c.b===null?'<p>始发前和终到后的实际整备时间未知，斜纹部分是推算时段。</p>':"")+
      '<div class="yardActions"><button id="yardJump" class="filled">定位到 '+hhmm(jumpTime)+'</button><button id="yardTrain">地图查看列车 '+ico("ArrowUpRight")+'</button></div>');
    stockPanel.fill(c.tr,c);
    $("yardJump").onclick=()=>{
      $("dialog").close();
      if(only&&c.face&&c.level==="model")setFilter(false);
      seek(jumpTime);revealLane(c.face);
    };
    $("yardTrain").onclick=()=>{$("dialog").close();openTrain(c.tr,c.time,c.name);};
  }
  function roster(){
    play(false);
    modal(esc(station.name)+"站 · 站次明细",'<div class="rosterTools"><input id="yardFind" type="search" aria-label="查找本站车次" placeholder="搜索车次或站台号"><button id="yardPending">只看面号待核</button></div><div id="roster"></div>');
    let pending=false;
    const results=$("roster");
    const filter=()=>{
      const q=$("yardFind").value.trim().toUpperCase().replace(/站?台$/,"");
      const faceQuery=/^\d+站?台$/.test($("yardFind").value.trim());
      const list=station.calls.filter(c=>(!pending||c.level==="model")&&(!q||(!faceQuery&&c.tr.name.includes(q))||c.face===q||laneShort(c.face)===q));
      results.innerHTML=list.map(c=>'<button data-call="'+esc(c.key)+'"><b>'+esc(c.code)+'</b><time>'+stamp(c)+'</time><span>'+esc(laneLabel(c))+'</span><small'+(c.face&&c.similar?' class="similar"':'')+'>'+PlatformPlan.label(c)+'</small></button>').join("")||'<p>无匹配站次</p>';
      if(!q&&!pending){
        const row=list.findIndex(c=>c.until>clock());
        results.scrollTop=40*Math.max(0,(row<0?list.length:row)-1);
      }
    };
    $("yardFind").oninput=filter;
    $("yardPending").onclick=()=>{pending=!pending;$("yardPending").setAttribute("aria-pressed",String(pending));filter();};
    results.onclick=e=>{const b=e.target.closest("[data-call]");if(b){$("dialog").close();inspect(plan.index.get(b.dataset.call));}};
    filter();
  }
  const kindLabel=b=>PassagePlan.kindLabel[b.kind];
  const fullTime=b=>hms(b.t);
  const legTitle=b=>b.from+" → "+b.to;
  const passTitle=b=>b.code+" · "+kindLabel(b)+" 约 "+fullTime(b)+" · "+b.line+" · "+legTitle(b);
  function revealLane(face){
    const rows=YardMotion.rows(station,only);
    const idx=rows.findIndex(r=>(r.key||r.face)===face);
    if(idx<0)return;
    const grid=YardMotion.grid(station,canvas.clientHeight,false,only);
    const y=grid.mid(idx);
    if(y<chart.scrollTop+grid.row/2||y>chart.scrollTop+chart.clientHeight-grid.row/2)
      chart.scrollTop=Math.max(0,y-chart.clientHeight/2);
  }
  function focusPass(b,replay=false){
    if(!shown||b.name!==station?.name)showYard(b.name);
    if(only)setFilter(false);
    if(narrow.matches)switchView(false);
    seek(replay?b.start:b.t);
    draw();
    revealLane(b.face);
    if(replay){passSpeed();play(true);}
  }
  function passDetails(b,back){
    play(false);
    const evidence=b.name==="莆田"&&trackLines(b.s).includes("永莆线")?
      "永莆线在莆田接入杭深场。按站内通过推算，未增加莆田停站。":
      b.kind==="inside"?"推定走线穿过本站对应线路的站区，按站内不停站通过显示。":
      b.outside?"推定路径经站外区间绕开站场。时刻取该路径距本站最近的位置。":
      "仅能判断轨道靠近本站，尚不能确认是否穿过站场。";
    const note=b.tr.transit?"全程无福建客运停站，按 "+b.tr.transit.join(" → ")+" 两个省外停站之间的时间和线路长度推算，误差可能较大。":
      b.tr.pass?"这趟车在相邻日期停靠福建，当前日期仅有推算的经过记录。":
      b.tr.calls.some(c=>c.name===b.name)?"此行程在其他区间另有本站停车，已单独列入到发记录。":"";
    const dist=b.meters>=1000?(b.meters/1000).toFixed(2)+" 公里":b.meters+" 米";
    modal(esc(b.name)+"站 · "+esc(b.tr.name),
      '<div class="yardDetail passDetail"><strong class="'+b.kind+'">'+kindLabel(b)+'　约 '+fullTime(b)+'</strong><span>'+esc(b.tr.start)+' → '+esc(b.tr.end)+'</span></div>'+stockPanel.card(b.tr)+
      '<p>'+esc(plan.date)+'　'+esc(legTitle(b))+'<br>经过线路　'+esc(b.line)+'　距站点约 '+dist+
      '<br>区间走线　'+esc(trackLines(b.s).join(" → "))+'</p>'+
      '<p>'+evidence+esc(note)+'通过时刻随地图推算，实际进路和股道未知。此处不计客运到发和站台占用。'+
      (b.short?"同向推算时刻接近，已缩短动画。":"")+'</p>'+
      '<div class="yardActions passActions"><button class="filled" id="passPlay">'+ico("Play")+'回放通过</button>'+
      '<button id="passLocate">定位到通过时刻</button><button id="passMap">地图查看 '+ico("ArrowUpRight")+'</button></div>'+
      '<button id="backPass">'+ico("ArrowLeft")+'返回通过列表</button>');
    stockPanel.fill(b.tr);
    $("passLocate").onclick=()=>{$("dialog").close();focusPass(b);};
    $("passPlay").onclick=()=>{$("dialog").close();focusPass(b,true);};
    $("passMap").onclick=()=>{$("dialog").close();openPass(b);};
    $("backPass").onclick=()=>{$("dialog").close();if(back)back();else passRoster(b.name);};
  }
  function passRoster(name=station.name,onMap=false,filter="all",query="",scroll=null){
    play(false);
    const list=plan.stations[name].passages;
    const counts={all:list.length,inside:0,outside:0,near:0};
    for(const b of list)counts[b.kind]++;
    const labels={all:"全部",...PassagePlan.kindLabel};
    const filters=Object.entries(counts).filter(([k,n])=>n>0||k==="all");
    const chips=filters.map(([k,n])=>'<button data-kind="'+k+'">'+labels[k]+' '+n+'</button>').join("");
    modal(esc(name)+"站 · 通过列车",list.length?
      '<div id="passKinds" role="group" aria-label="按通过类型筛选">'+chips+'</div>'+
      '<div class="rosterTools"><input type="search" id="passFind" placeholder="车次、方向、线路或过境" aria-label="查找通过列车"><button id="passNext">'+ico("Play")+'下一趟通过</button></div>'+
      '<p class="passHelp">时刻和路径均为推算，包含跨日及过境列车。'+(onMap?"点车次在地图定位，点「下一趟通过」看站场回放。":"点击车次查看走线或回放，不计站台占用。")+'</p><div id="passList" class="stationPasses"></div>':
      '<p>'+plan.date+' 未匹配本站的通过记录。现有资料无法覆盖所有列车。</p><h3>查看其他车站</h3>'+
      '<div id="examplePass">'+["延平","福州南","厦门北","福清西"].map(n=>'<button data-example="'+n+'">'+n+'站 · '+plan.stations[n].passages.length+' 次</button>').join("")+'</div>');
    if(!list.length){
      $("examplePass").onclick=e=>{
        const n=e.target.dataset.example;if(!n)return;
        $("dialog").close();showYard(n);passRoster(n);
      };
      return;
    }
    const input=$("passFind"),box=$("passList"),next=$("passNext");
    let visible=[];
    input.value=query;
    const nearest=()=>{const i=firstAt(visible,clock()+.001);return i===visible.length?0:i;};
    function renderList(){
      const q=input.value.trim().toUpperCase();
      for(const chip of $("passKinds").children)chip.setAttribute("aria-pressed",String(chip.dataset.kind===filter));
      visible=list.filter(b=>(filter==="all"||b.kind===filter)&&(!q||
        [b.tr.name,b.from,b.to,b.line,b.tr.start,b.tr.end,kindLabel(b),...trackLines(b.s),
          b.tr.transit?"过境":b.tr.pass?"跨日":""].some(s=>s.includes(q))));
      const idx=nearest();
      box.innerHTML=visible.map((b,i)=>'<button data-passage="'+i+'" class="'+b.kind+(i===idx?" nextPass":"")+'" title="'+esc(passTitle(b))+'">'+
        '<time>约 '+fullTime(b)+'</time><b>'+esc(b.tr.name)+'</b><span>'+esc(legTitle(b))+'</span>'+
        '<small><em>'+kindLabel(b)+'</em>'+esc(b.line)+(b.tr.transit?" · 省际过境":b.tr.pass?" · 跨日":"")+'　'+esc(b.tr.start+" → "+b.tr.end)+'</small></button>').join("")||'<p>没有匹配的推算记录</p>';
      next.disabled=!visible.length;
      box.scrollTop=box.children[Math.max(0,idx-1)]?.offsetTop||0;
    }
    $("passKinds").onclick=e=>{if(e.target.dataset.kind){filter=e.target.dataset.kind;renderList();}};
    input.oninput=renderList;
    next.onclick=()=>{
      const b=visible[nearest()];if(!b)return;
      $("dialog").close();focusPass(b,true);
    };
    box.onclick=e=>{
      const row=e.target.closest("[data-passage]");if(!row)return;
      const b=visible[+row.dataset.passage],top=box.scrollTop,q=input.value;
      $("dialog").close();
      if(onMap)openPass(b);
      else passDetails(b,()=>passRoster(name,false,filter,q,top));
    };
    renderList();
    if(scroll!=null)box.scrollTop=scroll;
  }
  $("yardPass").onclick=()=>passRoster();
  function explain(){
    const n=plan.records.length,m=plan.records.filter(c=>c.face&&c.level!=="model").length;
    const sum=key=>Object.values(plan.stations).reduce((count,s)=>count+(s[key]||0),0);
    const totals=coverage(n,m,sum("dated"),sum("similar"));
    const {section:s,groups}=station.layout;
    const refs=(s?.urls||[]).map(([label,url])=>'<a target="_blank" rel="noreferrer" href="'+esc(url)+'">'+esc(label)+'</a>').join("　");
    const areas=groups.filter(g=>g.name!=="模拟").map(g=>g.name+' '+g.faces[0]+'–'+g.faces.at(-1)).join('、');
    modal("站台资料与推演规则",'<h3>'+esc(station.name)+'站 · '+esc(s?.summary||"站场待核")+'</h3>'+
      (s?.description?'<p class="yardSection">'+esc(s.description)+'</p>':'')+
      (areas?'<p>'+esc(areas)+'</p>':'')+
      (!localVersion&&station.name==="莆田"?'<p><a href="莆田站核验.html?date='+plan.date+(rail.data.baseline?"&baseline=1":"")+'" target="_blank" rel="noreferrer">查看莆田逐车核验和时刻分歧</a></p>':"")+
      '<p>'+esc(s?.note||"站场结构待核。")+'</p><p>'+refs+'</p><p><a href="站场核验.html#'+encodeURIComponent(station.name)+'" target="_blank" rel="noreferrer">对照本站图与原始资料</a>　<a href="docs/逐站站场核验.csv" download>全省核验表</a></p>'+
      '<p>从图上方往下读。数字是站台面号，问号表示面号待核。金色边线表示临轨侧，双侧有金边的为岛式。标“正”的为独立正线，“无台”为其他不临台股道。图中省略道岔和咽喉，方向与比例为示意。</p>'+
      '<p>M 行只列有停站计划、但缺少可靠面号的车次。M1、M2 用来分开时段重叠的车次，空行也会保留到全天结束。点击「站次明细」里的「只看面号待核」可查每趟车的原因。</p>'+
      '<h3>通过列车</h3><p>站内通过用紫色，站外绕行用蓝紫色。轨道接近但进路不明时标为附近待核。箭头表示推算的经过时点。已匹配走廊的独立正线按方向示意通过，其余单列虚线。均未取得实际进路，不增加到发和占用数。</p><p>点击「通过」筛选车次、回放或查看地图。列表包含跨日及省际过境列车，独立于地图图层。「仅有来源」会隐藏推算通过的动画和时点。主动回放通过时恢复显示，起播速度最高为 10 倍。</p><p><a href="docs/跨站通过.md" target="_blank" rel="noreferrer">走线判断说明</a>　'+(localVersion?'<button id="dailyCSV">本站及全省通过表</button>':'<a href="data/'+plan.date+'/逐站通过推算'+(rail.data.baseline?"-同期":"")+'.csv" download>本版逐站通过表</a>')+'</p><h3>站台号来源</h3><p>'+plan.date+' 全省 '+n+' 个站次，'+m+' 个有参考资料。<br>'+totals.join("　")+'</p>'+
      '<p>面号来自旧图，无法确认当日实占。相近记录可能依据沿途多站、连续区间或首末站时刻匹配。点选色块可查看单条依据。</p>'+
      '<h3>占用时段</h3><p>到发按客运计划。斜纹为始发前、终到后的估计时段。勾选「仅有来源」可隐藏 M 行和推算通过，始发和终到只保留到发时点。「下一趟」跳到下一次进站、离站或通过。</p>');
    if($("dailyCSV"))$("dailyCSV").onclick=()=>{ $("dialog").close();$("dataButton").click(); };
  }
  function paintChart(t,now,key){
    last=key;targets=[];
    const l=station.layout,light=isLight();
    const gray=light?"#566b7d":"#9fb5c8",ink=light?"#19324a":"#ebf2f8",rule=light?"#dee6ea":"#2a4056";
    const paper=light?"#ffffff":"#101c2b",stripe=light?"#f5f8fa":"#152638",steel=light?"#9aabba":"#5f778d";
    const model=light?"#3b6ba1":"#87b5ed";
    const showTracks=!narrow.matches||!timeOnly,showTimes=narrow.matches?timeOnly:!full;
    const w=chart.clientWidth,h=Math.max(chart.clientHeight,YardMotion.rows(station,only).length*24+65),scale=Math.min(2,devicePixelRatio||1);
    const {tracks:rows,row,top,mid}=YardMotion.grid(station,h,false,only);
    left=showTracks?(showTimes?Math.round(clamp(w*.46,310,790)):w):46;
    motion.hidden=!showTracks;
    motion.style.width=left+"px";
    motion.style.height=h+"px";
    line.hidden=!showTimes||!rows.length;
    right=w-12;
    if(canvas.width!==Math.ceil(w*scale)||canvas.height!==Math.ceil(h*scale)){
      canvas.width=Math.ceil(w*scale);canvas.height=Math.ceil(h*scale);
      canvas.style.width=w+"px";canvas.style.height=h+"px";
    }
    ctx.setTransform(scale,0,0,scale,0,0);
    function fill(x,y,ww,hh,color,r=0){
      ctx.fillStyle=color;
      if(r){ctx.beginPath();ctx.roundRect(x,y,ww,hh,r);ctx.fill();}
      else ctx.fillRect(x,y,ww,hh);
    }
    function write(str,x,y,color=ink,size=12,bold=false,align="center"){
      ctx.font=(bold?"600 ":"400 ")+size+'px "Segoe UI","Microsoft YaHei UI",sans-serif';
      ctx.textBaseline="middle";ctx.textAlign=align;ctx.fillStyle=color;ctx.fillText(str,x,y);
    }
    function stroke(x,y,u,v,color,weight=1){
      ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.strokeStyle=color;ctx.lineWidth=weight;ctx.stroke();
    }
    const X=value=>left+(right-left)*(value-start)/span;
    fill(0,0,w,h,paper);fill(0,0,w,35,stripe);
    if(!showTimes)return;
    if(!showTracks)write("台面",23,18,gray);
    if(!rows.length){write("站场布置待核",w/2,h/2,gray,16);return;}
    const endY=top+rows.length*row;
    rows.forEach((r,i)=>{
      if(r.storage){
        fill(0,mid(i)-row/2,w,row+.25,light?"#f7f3eb":"#302c26");
        return;
      }
      if(i%2)fill(0,mid(i)-row/2,w,row,stripe);
      if(r.pass)fill(0,mid(i)-row/2,w,row,light?"#eef1f6":"#1b2d43");
      stroke(0,mid(i)+row/2,w,mid(i)+row/2,rule);
    });
    const step=hours===1?600:hours===3?1800:14400;
    for(let at=start;showTimes&&at<=start+span;at+=step){
      const x=X(at);
      const labelX=x+(at===start?22:at===start+span?-21:0);
      if(Math.abs(labelX-X(t))>44&&(right-left>=370||(at-start)%(step*2)===0))write(at===day?"24:00":hhmm(at),labelX,18,gray,12);
      stroke(x,35,x,endY,rule);
      if(at<start+span){ctx.setLineDash([2,4]);stroke(X(at+step/2),35,X(at+step/2),endY,rule);ctx.setLineDash([]);}
    }
    const height=Math.min(24,row-7),text=light?"#ffffff":"#092032";
    rows.forEach((r,i)=>{
      const y=mid(i),list=station.assigned.get(r.face)||[];
      if(r.storage){
        if(r.k===1){
          if(!showTracks)write("存车",23,y,gray,11,true);
          const label=right-left<285?"存车线另计":"3 条尽头式存车线 · 不计入客运占用";
          write(label,left+12,y,light?"#755b30":"#e3ccaa",11,false,"left");
        }
        return;
      }
      if(!showTracks){
        const parked=now.get(r.face);
        if(!r.pass){
          if(parked)fill(7,y-10,32,20,YardMotion.color(parked,light),4);
          write(r.face?laneShort(r.face):r.main?"正":r.unknown?"?":"无台",23,y,parked?text:ink,13,true);
        }else write(YardMotion.passLabel(r.kind)+(r.dir>0?"→":"←"),23,y,YardMotion.passColor(r.kind,light),10.5,true);
      }
      if(i&&(i===l.physical.length||l.groups.some(g=>g.faces[0]===r.face)))stroke(left,y-row/2,right,y-row/2,gray,1.2);
      if(r.pass){
        if(only){
          if(r===rows.find(x=>x.pass))write("已隐藏推算通过",left+12,y,gray,11,false,"left");
          return;
        }
        const color=YardMotion.passColor(r.kind,light);
        const marks=r.items.filter(b=>b.t>=start&&b.t<start+span);
        let prevEnd=left-1;
        ctx.save();ctx.beginPath();ctx.rect(left,y-row/2,right-left,row);ctx.clip();
        for(let k=0;k<marks.length;k++){
          const b=marks[k],x=X(b.t),d=b.dir;
          const gap=k+1<marks.length?X(marks[k+1].t)-x:right-x;
          const compact=hours===24||gap<10;
          const w=compact?2:4,h=compact?4:6;
          ctx.fillStyle=color;ctx.beginPath();
          ctx.moveTo(x+w*d,y);ctx.lineTo(x-w*d,y-h);
          ctx.lineTo(x-w*.56*d,y);ctx.lineTo(x-w*d,y+h);
          ctx.closePath();ctx.fill();
          const width=7*b.code.length+3;
          const label=hours<24&&x+width+14<right&&gap>width+14&&x+7>prevEnd;
          if(label){write(b.code,x+7,y,color,11,true,"left");prevEnd=x+7+width;}
          targets.push({x:x-6,y:y-10,w:label?width+14:12,h:20,b,center:x});
        }
        if(!marks.length&&!showTracks)write(r.pass,left+10,y,color,11,false,"left");
        ctx.restore();return;
      }
      for(const c of list){
        if(only&&c.level==="model")continue;
        const [a,b]=PlatformPlan.window(c,only);
        if(a>=start+span||b<=start)continue;
        const x=X(Math.max(start,a)),ww=Math.max(2,X(Math.min(start+span,b))-x-1),y0=y-height/2;
        const estimated=c.level==="model",color=YardMotion.color(c,light);
        fill(x,y0,ww,height,estimated?(light?"#dbe9f9":"#233e61"):color,Math.min(4,ww/2));
        if(estimated&&ww>4){
          ctx.setLineDash([3,2]);ctx.strokeStyle=model;ctx.lineWidth=1;ctx.strokeRect(x+.5,y0+.5,ww-1,height-1);ctx.setLineDash([]);
        }
        if(!only&&(c.a===null||c.b===null)){
          ctx.save();ctx.beginPath();ctx.rect(x,y0,ww,height);ctx.clip();
          for(let d=0;d<ww+height;d+=7)stroke(x+d,y0,x+d-height,y0+height,estimated?model+"36":"#ffffff38",1.5);
          ctx.restore();
        }
        if(ww>c.code.length*7.4+4)write(c.code,x+ww/2,y,estimated?color:text,12,true);
        targets.push({x,y:y0,w:ww,h:height,c});
      }
    });
    stroke(left,0,left,endY,steel);
    const blank=rows.findIndex(r=>!r.pass);
    if(blank>=0&&(!station.calls.length||only&&!station.referenced))
      write(!station.calls.length?"未匹配当日客运停站":"本站暂无可用的站台记录",left+18,mid(blank),gray,12,false,"left");
  }
  function draw(){
    if(!shown)return;
    const time=clock(),t=Math.floor(time);
    const now=new Map(),current=[];
    for(const v of stage.schedule.minutes.get(Math.floor(time/60))||[]){
      if(v.c&&active(v.c))now.set(v.face,v.c);
      if(v.b&&!only&&v.start<=time&&time<v.end)current.push(v.b.code);
    }
    span=hours*3600;
    const step=hours===1?600:1800;
    start=clamp(Math.floor(t/step)*step-span/3,0,day-span);
    const tick=Math.floor((time-start)*100/span);
    const key=[station.name,hours,start,tick,only,isLight(),timeOnly,full,narrow.matches,...Array.from(now.values(),c=>c.key)].join("/");
    if(last!==key)paintChart(t,now,key);
    if(!motion.hidden)stage.draw(time,only);
    if(!line.hidden){
      line.style.transform="translateX("+(left+(right-left)*(time-start)/span)+"px)";
      line.style.height=canvas.style.height;
      const label=hhmm(t);
      if(line.firstChild.textContent!==label)line.firstChild.textContent=label;
      line.classList.toggle("nearEnd",t-start>span*.92);
    }
    const label=station.passages.length?"通过 "+station.passages.length+(current.length?" · "+current.join("、"):"")+" ›":"通过列车 ›";
    if($("yardPass").textContent!==label)$("yardPass").textContent=label;
    let unplaced=0;
    for(const face of station.layout.extras)if(now.has(face))unplaced++;
    const summary=station.calls.length?"占用 "+(now.size-unplaced)+(unplaced?" · 未定位 "+unplaced:""):"无停站记录";
    if($("yardCount").textContent!==summary)$("yardCount").textContent=summary;
  }
  function hit(e){
    if(!motion.hidden&&e.offsetX<left)return stage.hit(e.offsetX,e.offsetY);
    let closest;
    for(const v of targets){
      if(e.offsetX<v.x||e.offsetX>v.x+v.w||e.offsetY<v.y||e.offsetY>v.y+v.h)continue;
      if(!v.b)return v;
      if(!closest||Math.abs(v.center-e.offsetX)<Math.abs(closest.center-e.offsetX))closest=v;
    }
    return closest;
  }
  canvas.onmousemove=e=>{
    const v=hit(e);
    canvas.title=v?.c?(v.phase?v.phase+"　":"")+describe(v.c)+"　"+Stock.get(v.c.tr).text+"　预计位置 · "+StockStop.forCall(v.c,Stock.get(v.c.tr)).zone:v?.b?passTitle(v.b)+"　"+Stock.get(v.b.tr).text:e.offsetX>=left?"点击跳转时刻":"";
    canvas.style.cursor=v||e.offsetX>=left?"pointer":"default";
  };
  canvas.onclick=e=>{
    const v=hit(e);
    if(v?.c)inspect(v.c);
    else if(v?.b)passDetails(v.b);
    else if(e.offsetX>=left&&e.offsetX<=right)seek(Math.round(start+span*(e.offsetX-left)/(right-left)));
  };
  function switchView(timeline){
    timeOnly=timeline;
    $("yardView").textContent=timeOnly?"站场图":"时段图";
    paint();
  }
  function expand(value){
    full=value;
    $("yardFull").textContent=full?"显示时段":"放大站场";
    $("yardFull").setAttribute("aria-pressed",String(full));
    paint();
  }
  $("yardFull").onclick=()=>expand(!full);
  $("yardNext").onclick=()=>{
    const starts=stage.schedule.starts;
    const next=starts.find(event=>event.start>clock()+.5)||starts[0];
    if(!next)return;
    if(narrow.matches)switchView(false);
    revealLane(next.v.face);
    seek(next.start);
    play(true);
  };
  $("yardView").onclick=()=>switchView(!timeOnly);
  for(const btn of document.querySelectorAll("[data-hours]"))btn.onclick=()=>{
    hours=+btn.dataset.hours;
    for(const b of btn.parentNode.children)b.setAttribute("aria-pressed",String(b===btn));
    if(narrow.matches)switchView(true);else expand(false);
  };
  picker.onchange=()=>atStation(picker.value);
  $("yardList").onclick=roster;
  $("yardInfo").onclick=$("yardMeta").onclick=explain;
  $("yardToMap").onclick=()=>openStation(station.name);
  function setFilter(value){
    only=value;
    $("sourcedOnly").checked=value;
    $("yardNext").disabled=only||!stage.schedule.starts.length;
    paint();
  }
  $("sourcedOnly").onchange=e=>setFilter(e.target.checked);
  new ResizeObserver(()=>{if(shown){last="";paint();}}).observe(chart);
  function focus(visit){
    if(narrow.matches&&timeOnly)switchView(false);
    if(only&&visit.level==="model")setFilter(false);
    const t=visit.a===null&&!only&&visit.face?Math.max(visit.from,visit.time-1):visit.time;
    seek(t);draw();revealLane(visit.face);
  }
  return {draw,bypass,invalidateStock(){if(stage)stage.last=null;},focus,passRoster,focusPass,display(value,n){shown=value;if(value)atStation(n||station?.name||"福州");}};
}
