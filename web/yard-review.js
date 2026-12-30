"use strict";
(()=>{
  const $=id=>document.getElementById(id),layouts=window.YARD_LAYOUTS;
  const names=Object.keys(layouts),list=$("stations"),filter=$("filter"),query=$("query");
  const current=()=>{
    let n;
    try{n=decodeURIComponent(location.hash.slice(1));}catch{}
    return names.includes(n)?n:"延平";
  };
  const uncertain=s=>["位置待核","仅有规模","局部参考","位置推定"].includes(s.status);
  const statusNames=["配线参考","位置推定","局部参考","仅有规模","位置待核"];
  for(const k of statusNames){
    const count=names.filter(n=>layouts[n].status===k).length;
    if(count)filter.add(new Option(k+" "+count,k));
  }
  function menu(scroll=false){
    const selected=current(),q=query.value.trim().replace(/站$/,"");
    const items=names.filter(n=>(!filter.value||layouts[n].status===filter.value)&&(n.includes(q)||(layouts[n].city+"市").includes(q)));
    list.replaceChildren();
    for(const n of items){
      const a=document.createElement("a"),small=document.createElement("span");
      a.href="#"+encodeURIComponent(n);
      a.append(n,small);small.textContent=layouts[n].status;
      a.classList.toggle("uncertain",uncertain(layouts[n]));
      if(n===selected)a.setAttribute("aria-current","true");
      list.append(a);
    }
    $("count").textContent=items.length+" / "+names.length+" 站"+(!items.length?" · 没有符合条件的站点":"");
    if(scroll){
      const item=list.querySelector("[aria-current]");
      if(item)list.scrollTop+=item.getBoundingClientRect().top-list.getBoundingClientRect().top-list.clientHeight*.35;
    }else list.scrollTop=0;
  }
  let stage;
  function render(){
    if(!stage)return;
    const el=$("preview"),w=el.clientWidth,h=65+YardMotion.rows(stage.station).length*29;
    if(!w)return;
    el.style.height=h+"px";
    stage.layout(w,h,Math.min(2,window.devicePixelRatio||1),true);
    stage.ctx.drawImage(stage.back,0,0,w,h);
  }
  function show(){
    const n=current(),s=layouts[n];
    const faces=s.rows.map(r=>r.face).filter(Boolean);
    const count=s.platforms.reduce((a,p)=>a+p.edges.length,0);
    $("name").textContent=n+"站";$("city").textContent=s.city+"市";
    $("status").textContent=s.summary;
    $("status").classList.toggle("uncertain",uncertain(s));
    $("numbers").textContent=s.rows.length?count+" 个临轨面 · "+(s.rows.length-count)+" 条不临台股道"+(s.storage?" · 另有 "+s.storage.ways.length+" 条存车线":""):"";
    $("go").href="index.html?station="+encodeURIComponent(n)+"&play=0#platforms";
    $("note").textContent=s.note;$("order").textContent=s.description;
    $("faces").textContent=s.observed||"无数字面号记录";
    $("old").textContent=s.old.some(Boolean)?(s.old[0]??"—")+" 台 · "+(s.old[1]??"—")+" 线":"未列";
    $("cross").textContent=s.cross[0]+" 台 · "+s.cross[1]+" 线";
    $("refs").replaceChildren();
    if(n==="莆田"){
      const link=document.createElement("a");
      link.href="莆田站核验.html";link.textContent="莆田逐车核验 ↗";$("refs").append(link);
    }
    for(const [label,url] of s.urls){
      const a=document.createElement("a");
      a.href=url;a.rel="noreferrer";a.target="_blank";a.textContent=label+" ↗";$("refs").append(a);
    }
    const el=$("preview");
    $("absent").hidden=!!s.rows.length;el.hidden=!s.rows.length;
    el.setAttribute("aria-label",n+"站 "+s.description);
    stage=s.rows.length?new YardStage(el,{name:n,assigned:new Map(),passRows:[],calls:[],
      layout:{section:s,physical:s.rows,platforms:s.platforms,extras:[],groups:yardGroups(s.groups,faces)}},[]):null;
    render();
  }
  query.oninput=filter.onchange=()=>menu();
  query.onkeydown=e=>{if(e.key==="Enter")list.querySelector("a")?.click();};
  window.onhashchange=()=>{
    const selected=current();
    for(const a of list.children){
      if(a.hash==="#"+encodeURIComponent(selected))a.setAttribute("aria-current","true");
      else a.removeAttribute("aria-current");
    }
    show();
    window.scrollTo(0,0);
  };
  menu(true);show();
  new ResizeObserver(render).observe($("diagram"));
})();
