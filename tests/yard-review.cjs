"use strict";
const assert=require("node:assert/strict"),{withBrowser}=require("./with-browser.cjs");
const {pathToFileURL}=require("node:url"),path=require("node:path");
const file=name=>pathToFileURL(path.resolve(__dirname,"..",name)).href;
(async()=>{
  const channel=process.argv[2]||"chrome";
  const errors=[];
  await withBrowser({channel,headless:true},async browser=>{
    const page=await browser.newPage({offline:true,viewport:{width:1400,height:1000}});
    page.setDefaultTimeout(5000);
    page.on("pageerror",e=>errors.push(e.message));
    page.on("request",r=>{if(r.url().startsWith("http"))errors.push(r.url());});
    const $=s=>page.locator(s);
    await page.goto(file("站场核验.html")+"#延平");
    assert.equal(await $("#stations a").count(),97);
    const reviews=await page.evaluate(async()=>{
      const failures=[];
      const c=document.querySelector("#preview");
      for(const n of Object.keys(YARD_LAYOUTS)){
        location.hash=encodeURIComponent(n);
        while(document.querySelector("#name").textContent!==n+"站")await new Promise(r=>requestAnimationFrame(r));
        const sec=YARD_LAYOUTS[n];
        if(!sec.rows.length){
          if(!c.hidden||document.querySelector("#absent").hidden)failures.push(n+" missing warning");
          continue;
        }
        if(c.hidden||!c.width||!c.height){failures.push(n+" canvas");continue;}
        // Count discrete platform slabs by their fill and edge colours off
        // the centre labels. Count rails by scanning a second vertical strip.
        const g=c.getContext("2d");
        const countBands=(x,hit)=>{
          const a=g.getImageData(Math.round(x),36,1,c.height-36).data;
          let prev=-30,bands=0;
          for(let y=0;y<a.length;y+=4){
            if(!hit(a[y],a[y+1],a[y+2]))continue;
            if(y-prev>16)bands++;
            prev=y;
          }
          return bands;
        };
        const slabs=countBands(43+(c.width-57)*.22,(r,g,b)=>r===205&&g===220&&b===227||r>b&&r-g>12);
        const rails=countBands(43+(c.width-57)*.16,(r,g,b)=>r<194&&g<210&&b>r);
        if(n==="莆田"){
          const sidings=countBands(43+(c.width-57)*.87,(r,g,b)=>r<193&&r>g&&g>b&&r-b>19);
          if(sidings!==3)failures.push([n,"storage",sidings]);
        }
        if(slabs!==sec.platforms.length||rails!==sec.rows.length)failures.push([n,slabs,sec.platforms.length,rails,sec.rows.length]);
      }
      return failures;
    });
    assert.deepEqual(reviews,[]);
    for(const width of [320,390,768,1400]){
      await page.setViewportSize({width,height:910});
      await $("#query").fill("三明北站");await $("#stations a").click();
      await page.waitForFunction(()=>document.querySelector("#name").textContent==="三明北站");
      assert.equal(await $("#name").textContent(),"三明北站");
      assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth+1));
    }
    await $("#query").fill("");await $("#filter").selectOption("位置待核");
    assert.equal(await $("#stations a").count(),5);
    await $("#filter").selectOption("");await $("#query").fill("泉州站");
    await $("#stations a").filter({hasText:"泉州配线参考"}).click();
    await page.waitForFunction(()=>document.querySelector("#name").textContent==="泉州站");
    await $("#query").fill("");
    await page.evaluate(()=>document.querySelector('nav a[aria-current]').scrollIntoView({block:'center'}));
    if(process.argv.includes("--screenshots"))await page.screenshot({path:path.resolve(__dirname,"../docs/站场核验.png")});
    await $("#go").click();await $("#yardMotion").waitFor({state:"visible"});
    assert.equal(await $("#yardStation").inputValue(),"泉州");
    const checks=await page.evaluate(async()=>{
      const picker=document.querySelector("#yardStation"),chart=document.querySelector("#yardMotion"),bad=[];
      for(const n of Object.keys(YARD_LAYOUTS)){
        picker.value=n;picker.dispatchEvent(new Event("change"));
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        if(document.querySelector("#yardMeta").textContent!==YARD_LAYOUTS[n].summary||!chart.clientWidth||
           chart.clientHeight!==document.querySelector("#yardCanvas").clientHeight)bad.push(n);
      }
      return bad;
    });
    assert.deepEqual(checks,[]);
    await page.goto(file("index.html")+"?time=40800&play=0");
    await $("#search").fill("K6527");await $("#search").press("Enter");
    await $("#triplist button:not(:disabled) .platformTag").first().click();
    await $("#yardMotion").waitFor({state:"visible"});
    assert.deepEqual(errors,[]);
    console.log(channel,"97 review entries and station views, pixel counts, filters and links passed");
  });
})().catch(e=>{console.error(e);process.exitCode=1;});
