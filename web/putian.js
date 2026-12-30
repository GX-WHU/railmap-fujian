"use strict";
(()=>{
  const $=id=>document.getElementById(id),all=window.PUTIAN;
  const params=new URLSearchParams(location.search);
  const dates=Object.keys(all),day=$("day");
  for(const d of dates)day.add(new Option(d+(d===dates.at(-1)?" 含补录":""),d));
  day.add(new Option("2027-01-01 同期","baseline"));
  day.value=params.get("baseline")==="1"?"baseline":dates.includes(params.get("date"))?params.get("date"):dates.at(-1);
  const esc=s=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
  let data,link;
  function refresh(){
    const base=day.value==="baseline",d=base?dates.at(-1):day.value;
    data=all[d].filter(r=>!base||!r.source.includes("补录"));
    link=t=>"index.html?station=莆田&play=0&speed=5&date="+d+(base?"&baseline=1":"")+"&time="+t+"#platforms";
    $("demo").href=link(data.find(r=>r.pass&&r.train.includes("2409")).time);
    const calls=data.filter(r=>!r.pass);
    const numbers=[["计划停站",calls.length],["到达",calls.filter(r=>r.arr).length],["开出",calls.filter(r=>r.dep).length],
      ...["参考","相近","未定位"].map(k=>[k,calls.filter(r=>r.confidence===k).length]),
      ["有分歧",calls.filter(r=>r.alt).length],["推算通过",data.length-calls.length]];
    $("stats").innerHTML=numbers.map(([k,n])=>"<div>"+k+"<b>"+n+"</b></div>").join("");
    filter();
  }
  function filter(){
    const kind=$("kind").value,field=$("field").value,level=$("level").value,q=$("search").value.trim().toUpperCase();
    const list=data.filter(r=>(!kind||(kind==="停站"?!r.pass:r.kind===kind))&&(!field||r.field===field)&&
      (!level||level===r.confidence||level==="时刻分歧"&&r.alt||level==="补录"&&r.source.includes("补录"))&&
      (!q||(/^\d+(?:号面|号站台|站台|台|面)$/.test(q)?r.face===q.match(/^\d+/)[0]:
       [r.train,r.start,r.end,r.prev,r.next,r.lines,r.face+"号面",r.source].some(v=>v.includes(q)))));
    $("result").textContent=list.length+" / "+data.length+" 条";
    $("rows").innerHTML=list.map(r=>{
      const note=[r.prev?"前站 "+r.prev:"",r.next?"后站 "+r.next:"",r.lines,r.reason,
        r.check?"区间票表旁证　"+r.check:"",r.alt?r.alt+"，按车次罗盘和铁路全景一致的时刻显示":""].filter(Boolean);
      return '<tr><td><details><summary>'+esc(r.train)+'</summary><p>'+note.map(esc).join("<br>")+'</p></details><small>'+
        esc(r.start+" → "+r.end)+'</small></td><td>'+r.kind+'</td><td>'+(r.arr||"—")+'</td><td>'+(r.dep||"—")+
        '</td><td class="pass">'+(r.pass?"约 "+r.pass:"—")+'</td><td>'+r.field+(r.face?" · "+r.face+" 面":"")+
        '</td><td class="'+(r.pass?"pass":r.confidence==="参考"?"valid":"warn")+'">'+r.confidence+'</td><td>'+r.source+
        (r.alt?'<small class="warn">时刻分歧</small>':"")+'</td><td><a target="_blank" rel="noreferrer" href="'+link(r.time)+'">回放 ↗</a></td></tr>';
    }).join("")||'<tr><td colspan="9">没有符合条件的记录</td></tr>';
    document.querySelector(".scroll").scrollTo(0,0);
  }
  day.onchange=refresh;
  const keys=["kind","field","level","search"];
  for(const id of keys)$(id).oninput=filter;
  $("reset").onclick=()=>{for(const id of keys)$(id).value="";filter();};
  refresh();
})();
