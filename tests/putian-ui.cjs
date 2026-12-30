"use strict";
const assert=require("node:assert/strict"),{withBrowser}=require("./with-browser.cjs");
const {pathToFileURL}=require("node:url"),path=require("node:path");
const file=name=>pathToFileURL(path.resolve(__dirname,"..",name)).href;
(async()=>{
  const channel=process.argv[2]||"chrome",errors=[];
  await withBrowser({channel,headless:true},async browser=>{
    const context=await browser.newContext({offline:true,viewport:{width:1410,height:1030}});
    context.on("page",p=>p.on("pageerror",e=>errors.push(e.message)));
    context.on("request",r=>{if(r.url().startsWith("http"))errors.push(r.url());});
    context.setDefaultTimeout(6000);
    const p=await context.newPage(),q=id=>p.locator("#"+id);
    await p.goto(file("莆田站核验.html"));
    for(const [value,stops,passing,unknown] of [["2026-11-22",299,50,13],["2026-12-25",297,39,10],["baseline",293,48,32],["2027-01-01",298,49,37]]){
      await q("day").selectOption(value);
      assert.equal(await p.locator("#rows tr").count(),stops+passing);
      await q("level").selectOption("未定位");
      assert.equal(await p.locator("#rows tr").count(),unknown);
      await q("reset").click();
      await q("kind").selectOption("通过");
      assert.equal(await p.locator("#rows tr").count(),passing);
      await q("search").fill("永莆线");assert.equal(await p.locator("#rows tr").count(),4);
      await q("reset").click();
    }
    await q("level").selectOption("时刻分歧");
    assert.equal(await p.locator("#rows tr").count(),6);
    await q("search").fill("G1628");
    await p.locator("td summary").click();
    assert.match(await q("rows").innerText(),/无本站停站/);
    await q("reset").click();await q("search").fill("10号面");
    assert.equal(await p.locator("#rows tr").count(),3);
    await q("search").fill("G752");
    await p.locator("td summary").click();
    assert.match(await q("rows").innerText(),/G982.*连续 15 站/);
    for(const width of [320,390,768,1410]){
      await p.setViewportSize({width,height:1030});
      assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth+1));
    }
    await q("search").fill("K2409");
    const [app]=await Promise.all([context.waitForEvent("page"),p.locator("#rows a").click()]);
    await app.locator("#yardMotion").waitFor({state:"visible"});
    await app.waitForFunction(()=>document.querySelector("#yardPass").textContent.includes("K2409"));
    assert.match(await app.locator("#yardPass").textContent(),/49/);
    assert.equal(await app.locator("#clock time").textContent(),"18:22:22");
    if(process.argv.includes("--screenshots"))await app.screenshot({path:path.resolve(__dirname,"../docs/莆田站场.png")});
    assert.match(await app.locator("#yardCoverage").innerText(),/参考 170.*相近 91.*面号待核 37/);
    const labels=()=>app.evaluate(()=>window.marks);
    await app.evaluate(()=>{
      const proto=CanvasRenderingContext2D.prototype,write=proto.fillText;
      window.marks=[];
      proto.fillText=function(text,...rest){if(/^M[1-9]$/.test(text))window.marks.push(text);return write.call(this,text,...rest);};
    });
    await app.locator("#sourcedOnly").check();
    await app.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    assert.deepEqual(await labels(),[]);
    await app.locator("#sourcedOnly").uncheck();
    await app.waitForFunction(()=>window.marks.includes("M1")&&window.marks.includes("M2"));
    await app.locator("#yardList").click();await app.locator("#yardPending").click();
    assert.equal(await app.locator("#roster button").count(),37);
    await app.locator("#yardFind").fill("T1670");await app.locator("#roster button").click();
    assert.match(await app.locator("#modal").textContent(),/45 分钟.*M 行/);
    await app.locator("#closeDialog").click();
    await app.locator("#yardInfo").click();assert.match(await app.locator("#modal").textContent(),/存车/);
    await app.locator("#closeDialog").click();await app.locator("#platforms").click();
    assert.match(await app.locator("#stationMeta").innerText(),/客运.*永莆线.*甬广高速线.*货运.*东吴支线/s);
    const overlap=new URL(file("index.html"));
    overlap.search=new URLSearchParams({date:"2027-01-01",station:"莆田",play:"0",time:"76740"});
    overlap.hash="platforms";
    await app.goto(overlap.href);
    await app.locator("#yardMotion").waitFor({state:"visible"});
    await app.waitForFunction(()=>document.querySelector("#yardCount").textContent.includes("未定位 2"));
    // At the exact 21:19 arrival, terminal K3103 is visible in both modes.
    assert.equal(await app.locator("#yardCount").textContent(),"占用 1 · 未定位 2");
    if(process.argv.includes("--screenshots"))await app.screenshot({path:path.resolve(__dirname,"../docs/莆田面号待核.png")});
    await app.locator("#sourcedOnly").check();
    await app.waitForFunction(()=>!document.querySelector("#yardCount").textContent.includes("未定位"));
    assert.equal(await app.locator("#yardCount").textContent(),"占用 1");
    assert.deepEqual(errors,[]);
    console.log(channel,"Putian data, editions, filters, phone, arrival evidence and playback passed");
  });
})().catch(e=>{console.error(e);process.exitCode=1;});
