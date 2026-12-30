"use strict";
// node tests/data-update.cjs chrome [--live] [--capture]
const {withBrowser}=require("./with-browser.cjs");
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const {pathToFileURL}=require("node:url");
const root=path.resolve(__dirname,".."),target="2026-12-27";
const folderTest=process.argv.includes("--folder");
const file=folderTest?"https://fujian.test/index.html?play=0":pathToFileURL(path.join(root,"index.html")).href+"?play=0";
const live=process.argv.includes("--live"),capture=process.argv.includes("--capture");
const stored=path.join(root,"open-data",target,"replay.json");
(async()=>{
  await withBrowser({channel:process.argv[2]||"chrome"},async browser=>{
    const c=await browser.newContext({viewport:{width:1390,height:930},timezoneId:"America/New_York"});
    if(folderTest)await c.route("https://fujian.test/**",route=>{
      const req=path.resolve(root,"."+new URL(route.request().url()).pathname);
      return req.startsWith(root+path.sep)&&fs.existsSync(req)?route.fulfill({path:req}):route.fulfill({status:404});
    });
    const limited=process.argv.includes("--fixed");
    if(limited)await c.route("https://api.github.com/**",route=>route.fulfill({status:503,headers:{"Access-Control-Allow-Origin":"*"},body:""}));
    const errors=[];
    c.on("page",page=>page.on("pageerror",e=>errors.push(e.message)));
    const p=await c.newPage();
    await p.goto(file);
    await p.click("#dataButton");
    const day=new Date(Date.now()+8*3600*1000).toISOString().slice(0,10);
    assert.equal(await p.inputValue("#feedDay"),day);
    // The recipient directory lives inside Playwright's disposable browser profile.
    if(live&&folderTest){
      await p.evaluate(()=>window.showDirectoryPicker=async()=>{
        const folder=await (await navigator.storage.getDirectory()).getDirectoryHandle("test",{create:true});
        return folder;
      });
      await p.click("#folderPick");
      await p.waitForSelector("#folderForget:visible",{timeout:4000});
    }
    if(live)await p.click("#fetchSchedule");
    else await p.setInputFiles("#importFile",stored);
    const date=live?day:target;
    await p.waitForSelector("#feedResult.success,#feedResult.error",{timeout:120000});
    console.log(await p.textContent("#feedState"));
    assert(await p.isVisible("#feedResult.success"));
    const pkt=await p.evaluate(d=>LocalReplays.load(d),date);
    assert.equal(pkt.rail.date,date);
    if(limited)assert.deepEqual(pkt.report.fixedSources.sort(),["compass","panorama"]);
    assert.equal(await p.inputValue("#scheduleDate"),"2027-01-01");
    if(live&&folderTest){
      const saved=await p.evaluate(async()=>{
        const handle=await LocalReplays.directory();
        const list=await Array.fromAsync(handle.values());
        const body=await (await list[0].getFile()).text();
        return [list.length,body===JSON.stringify(await LocalReplays.load(document.querySelector("#feedDay").value))];
      });
      assert.deepEqual(saved,[1,true]);
      await p.click("#folderForget");
      await p.waitForSelector("#folderForget",{state:"hidden"});
    }
    if(date===target){
      assert.equal(pkt.rail.trains.length,583);assert.equal(pkt.rail.pending.length,26);
      assert.equal(pkt.platforms.stations.莆田.rows.find(r=>r.code==="C5204").p,"2");
      assert.equal(pkt.rail.trains.find(t=>t.codes.includes("G2046")).stops.length,20);
      if(live&&capture){
        fs.mkdirSync(path.join(root,".cache"),{recursive:true});
        fs.writeFileSync(path.join(root,".cache/live.json"),JSON.stringify(pkt));
        await p.screenshot({path:path.join(root,"docs/本地更新.png")});
      }
    }
    for(const width of [414,320]){
      await p.setViewportSize({width,height:680});
      const dims=await p.evaluate(()=>["dataPane","dialog"].map(id=>{
        const el=document.getElementById(id);return [el.scrollWidth,el.clientWidth];
      }));
      console.log(width,dims);assert(dims.every(([a,b])=>a<=b+1));
    }
    await p.setViewportSize({width:1330,height:891});
    await c.setOffline(true);
    await p.click("#openFeed");
    await p.waitForURL(/version=local/);
    await p.waitForSelector("#scheduleDate option",{state:"attached"});
    assert.equal(await p.inputValue("#scheduleDate"),date+"@local");
    assert.equal(await p.evaluate(()=>Object.keys(PLATFORMS.stations).length),97);
    await p.click("#dataButton");
    for(const type of ["json","csv","gtfs","geo"]){
      const [dl]=await Promise.all([p.waitForEvent("download"),p.click('[data-save="'+type+'"]')]);
      const bytes=fs.readFileSync(await dl.path());
      if(type==="json")assert.deepEqual(JSON.parse(bytes),pkt);
      else if(date===target){
        const name={csv:"platforms.csv",geo:"network.geojson",gtfs:"gtfs.zip"}[type];
        assert(bytes.equals(fs.readFileSync(path.join(root,"open-data",date,name))),name);
      }
    }
    await p.click("#useReplay");
    await p.click("#fetchSchedule");await p.waitForSelector("#feedResult.error");
    assert.deepEqual(await p.evaluate(d=>LocalReplays.load(d),date),pkt);
    // Simulate a failure at the actual IndexedDB transaction boundary.
    const failed=await p.evaluate(async day=>{
      const first=await LocalReplays.load(day),put=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(...args){
        if(this.name==="index"){this.transaction.abort();return;}
        return put.apply(this,args);
      };
      try{await LocalReplays.save({...first,updated:"bad"},null,first.updated);return false;}
      catch{return JSON.stringify(await LocalReplays.load(day))===JSON.stringify(first);}
      finally{IDBObjectStore.prototype.put=put;}
    },date);
    assert(failed);
    await c.setOffline(false);
    let release;
    const stop=new Promise(r=>release=r);
    await c.route(/^https:\/\/(?!fujian\.test)/,async route=>{await stop;await route.abort().catch(()=>{});});
    const start=()=>Promise.all([p.waitForRequest(/^https:/),p.click("#fetchSchedule")]);
    await start();await p.click("#fetchSchedule");
    await p.waitForFunction(()=>document.querySelector("#feedState").textContent.includes("已停止"));
    await start();
    assert.equal(p.workers().length,0);
    const closed=p.waitForEvent("close");
    await p.close();
    release();
    await closed;
    // Edge may display its own built-in download flyout after the four exports.
    assert.deepEqual(c.pages().map(x=>x.url()).filter(u=>u!=="edge://downloads-hub/"),[]);
    assert.deepEqual(c.serviceWorkers().map(x=>x.url()),[]);
    // The route above still aborts all outbound requests on re-entry.
    const q=await c.newPage();
    await q.goto(file+"&date="+date+"&version=local");
    await q.waitForSelector("#scheduleDate option",{state:"attached"});
    assert.deepEqual(await q.evaluate(d=>LocalReplays.load(d),date),pkt);
    await q.evaluate(async d=>{
      const packet=await LocalReplays.load(d);
      packet.rail.trains[0].paths=[];
      await LocalReplays.save(packet);
    },date);
    await q.reload();await q.waitForSelector("#scheduleDate option",{state:"attached"});
    assert.equal(await q.inputValue("#scheduleDate"),"2027-01-01");
    await q.close();
    const clean=await browser.newContext();

    const single=await clean.newPage();
    await single.goto(pathToFileURL(path.join(root,"index.html")).href);
    await single.waitForSelector("#scheduleDate option",{state:"attached"});
    await single.close();
    assert.equal(clean.pages().length,0);
    assert.equal(clean.serviceWorkers().length,0);
    await clean.close();
    assert.deepEqual(errors,[]);
    console.log("PASS: Beijing date, offline, four exports, rollback, abort, close, reopen, fallback");
  });
})().catch(e=>{console.error(e.message.slice(0,900),e.stack.split("\n").filter(l=>l.includes("data-update.cjs")));process.exitCode=1;});
