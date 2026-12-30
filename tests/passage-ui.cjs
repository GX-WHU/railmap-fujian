"use strict";
const assert=require("node:assert/strict"),{withBrowser}=require("./with-browser.cjs");
const {pathToFileURL}=require("node:url"),path=require("node:path");
const file=(name="index.html")=>pathToFileURL(path.resolve(__dirname,"..",name)).href;
(async()=>{
  const channel=process.argv[2]||"chrome";
  const errors=[];
  await withBrowser({channel,headless:true},async browser=>{
    const p=await browser.newPage({offline:true,viewport:{width:1450,height:950}});
    p.setDefaultTimeout(5000);
    p.on("pageerror",e=>errors.push(e.message));
    p.on("request",r=>{if(r.url().startsWith("http"))errors.push(r.url());});
    const $=s=>p.locator(s),click=s=>$(s).click(),text=s=>$(s).textContent();
    const ready=async()=>{await $("#yardPage").waitFor({state:"visible"});await p.waitForFunction(()=>document.querySelector("#yardPass").textContent.includes("›"));};
    const shot=async name=>{if(process.argv.includes("--screenshots")){await p.waitForTimeout(100);await p.mouse.move(0,0);await p.screenshot({path:path.resolve(__dirname,"../docs/"+name+".png")});}};
    const find=async code=>{await click("#yardPass");await $("#passFind").fill(code);await click("#passList button:first-child");};
    await p.goto(file("跨站通过.html"));await ready();
    assert.equal(await $("#yardStation").inputValue(),"延平");
    assert.match(await text("#yardPass"),/51.*T1642/);
    assert.equal(await text("#clock time"),"10:45:09");
    await shot("延平站外绕行");
    const lane=await $("#yardMotion").evaluate(c=>{const r=c.getBoundingClientRect();return {x:r.x+(r.width+29)/2,y:r.y+YardMotion.grid({passRows:[{},{},{}],layout:{physical:window.YARD_LAYOUTS.延平.rows,extras:[]}},r.height,false).mid(7)};});
    await p.mouse.click(lane.x,lane.y);
    assert.match(await text("#modal"),/站外绕行.*10:45:09/s);
    await click("#backPass");
    assert.match(await text("[data-kind=inside]"),/43/);assert.match(await text("[data-kind=outside]"),/8/);
    await click("[data-kind=outside]");assert.equal(await $("#passList button").count(),8);
    await shot("延平绕行列表");
    await $("#passFind").fill("T1642");await click("#passList button");
    assert.match(await text("#modal"),/南平北联络线/);
    await click("#backPass");assert.equal(await $("#passFind").inputValue(),"T1642");
    await click("#passNext");assert.equal(await $("#play").getAttribute("aria-label"),"暂停");
    await click("#play");await find("T1642");await click("#passLocate");
    const point=await $("#yardCanvas").evaluate(c=>{
      const rect=c.getBoundingClientRect(),left=document.querySelector("#yardMotion").clientWidth;
      return {x:rect.x+left+(rect.width-12-left)*1509/3600,y:rect.y+YardMotion.grid({passRows:[{},{},{}],layout:{physical:window.YARD_LAYOUTS.延平.rows,extras:[]}},rect.height,false).mid(7)};
    });
    await p.mouse.click(point.x,point.y);
    assert.match(await text("#modal"),/T1642/);
    await click("#passMap");assert.match(await text("#where"),/南平北联络线/);
    await click("#platforms");
    await click("#sourcedOnly");await p.waitForTimeout(90);
    assert.doesNotMatch(await text("#yardPass"),/T1642/);
    await find("T5072");await click("#passLocate");
    assert(!await $("#sourcedOnly").isChecked());
    assert.match(await text("#yardPass"),/T5072/);
    await shot("延平站内通过");
    await $("#yardStation").selectOption("福州南");await find("G899");
    assert.match(await text("#modal"),/省外停站/);await click("#passLocate");
    assert.match(await text("#yardPass"),/G899/);
    await shot("福州南过境列车");
    await click("#multi");await click("#boardCells");await p.waitForTimeout(200);
    const train=$(".bPassing [data-pass]").filter({hasText:"G899"}).first();
    await train.click();assert.match(await text(".dtop"),/G899.*过境/);assert.match(await text("#where"),/位置推算/);
    assert(await $("[data-opt=through]").isChecked());
    await click("#platforms");await $("#yardStation").selectOption("长乐南");
    await click("#yardPass");assert.equal(await $("#passList button").count(),49);
    await click("#passList button:first-child");await click("#passLocate");assert.equal(await text("#yardCount"),"无停站记录");
    await $("#yardStation").selectOption("莆田");await find("K2409");assert.match(await text("#modal"),/站内通过.*杭深线.*永莆线/s);assert.doesNotMatch(await text("#modal"),/东吴支线/);await click("#closeDialog");
    await $("#yardStation").selectOption("福州");await click("#yardPass");await click("[data-example=延平]");
    await click("#closeDialog");
    for(const date of ["2026-11-22","2026-12-25","2027-01-01"]){
      await $("#scheduleDate").selectOption(date);await p.waitForURL(url=>url.searchParams.get("date")===date);
      await ready();assert.equal(await $("#yardStation").inputValue(),"延平");
      await click("#yardPass");await click("[data-kind=outside]");
      assert.equal(await $("#passList button").count(),8);await click("#closeDialog");
    }
    for(const width of [320,390,768,1024,1440]){
      await p.setViewportSize({width,height:846});await p.waitForTimeout(100);
      await click("#yardPass");await click("[data-kind=inside]");
      await $("#passFind").fill("T5072");
      assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth+1&&document.querySelector("#modal").scrollWidth<=document.querySelector("#dialog").clientWidth+2));
      await click("#passList button");await click("#passLocate");
      await p.waitForFunction(()=>document.querySelector("#clock time").textContent==="09:02:41");
      if(width===390){
        await shot("手机站内通过");await click("#yardView");
        await $("#yardMotion").waitFor({state:"hidden"});await click("#yardView");
      }
    }
    await p.goto(file()+"?baseline=1&time=38709&play=0&station=延平#platforms");
    await ready();await click("#yardPass");await $("#passFind").fill("G60");assert.equal(await $("#passList button").count(),0);
    await click("#closeDialog");await click("#theme");await find("T1642");await click("#passPlay");
    await p.waitForFunction(()=>document.querySelector("#speedLabel").textContent==="10×");assert.deepEqual(errors,[]);
    console.log(channel,"passage filtering, direction, chart and train hits, playback, multi-board map, midnight trains, dates and phone passed");
  });
})().catch(e=>{console.error(e);process.exitCode=1;});

