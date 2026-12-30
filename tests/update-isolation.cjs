"use strict";
// node tests/update-isolation.cjs chrome [--live]
const {withBrowser}=require("./with-browser.cjs");
const {createHash}=require("node:crypto");
const {readFileSync}=require("node:fs");
const path=require("node:path"),assert=require("node:assert/strict");
const {pathToFileURL}=require("node:url");
const baseline=require("./pinned-files.json");
const root=path.resolve(__dirname,"..");
const url=pathToFileURL(path.join(root,"index.html")).href;
const pinned=["2026-11-22","2026-12-25","2027-01-01"];
const live=process.argv.includes("--live");
function hashes(){
  for(const [name,sum] of Object.entries(baseline)){
    assert.equal(createHash("sha256").update(readFileSync(path.join(root,name))).digest("hex"),sum,name);
  }
  console.log("SHA-256 unchanged",Object.keys(baseline).length);
}
(async()=>{
  hashes();
  await withBrowser({channel:process.argv[2]||"chrome"},async b=>{
    const c=await b.newContext(),p=await c.newPage();
    const errors=[];
    p.on("pageerror",e=>errors.push(e.message));
    const load=async(d,local=false)=>{
      await p.goto(url+"?date="+d+(local?"&version=local":""));
      await p.waitForSelector("#scheduleDate option",{state:"attached"});
      assert.equal(await p.inputValue("#scheduleDate"),d+(local?"@local":""));
    };
    // Ignore rendering state. Compare every ordered stop, code and path and each platform reference.
    const digest=()=>p.evaluate(async()=>{
      const norm=x=>JSON.stringify(x.map(t=>JSON.stringify(t)).sort());
      const data=[norm(RAIL.trains.map(t=>[t.id,t.codes,t.day,t.stops,t.paths,t.pass,t.transit])),
                  JSON.stringify(PLATFORMS),
                  JSON.stringify(RAIL.counts)];
      return Promise.all(data.map(async x=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(x)))).join(".")));
    });
    const old={};
    for(const d of pinned){
      await load(d);old[d]=await digest();
      await p.click("#dataButton");
      if(live){
        await p.click("#useReplay");
        await p.click("#fetchSchedule");
      }else{
        const [dl]=await Promise.all([p.waitForEvent("download"),p.click('[data-save="json"]')]);
        await p.setInputFiles("#importFile",{name:"snapshot.json",mimeType:"application/json",buffer:readFileSync(await dl.path())});
      }
      await p.waitForSelector("#feedResult.error,#feedResult.success",{timeout:100000});
      console.log(d,await p.textContent("#feedState"));
      assert(await p.isVisible("#feedResult.success"));
      assert.deepEqual(await digest(),old[d],d+" active page changed");
      await load(d,true);
      assert.deepEqual(await digest(),old[d],d+" rebuilt data differ");
    }
    await c.setOffline(true);
    for(const d of pinned){
      await load(d);
      assert.deepEqual(await digest(),old[d]);
      await load(d,true);
      assert.deepEqual(await digest(),old[d]);
    }
    await p.goto(url);
    await p.waitForSelector("#scheduleDate option",{state:"attached"});
    assert.equal(await p.inputValue("#scheduleDate"),"2027-01-01");
    assert.equal(await p.locator("#scheduleDate option").count(),6);
    const results=await p.evaluate(async()=>{
      const d="2027-01-01",old=await LocalReplays.load(d);
      const before=JSON.stringify(old),ok=[];
      const fail=async(fn,label)=>{
        try{await fn();}catch(e){ok.push(label+": "+e.message);return;}
        throw Error(label+" unexpectedly accepted");
      };
      const sample=structuredClone(old),base=old.rail;
      sample.report={invalid:[],issues:[],missingDays:[]};
      const changed=fn=>{const a=structuredClone(sample);fn(a);return a;};
      const bad=(fn,label)=>fail(()=>Snapshot.verify(changed(fn)),label);
      await bad(a=>a.rail.trains.push(a.rail.trains[0]),"duplicate");
      await bad(a=>a.rail.trains[0].paths[0][0][1]+=90000,"bad route");
      await bad(a=>a.platforms.stations.莆田.rows[0].id="不存在","stale reference");
      await bad(a=>a.rail.trains[0].stops[0][2]+=86400,"bad date");
      const smaller=changed(a=>a.rail.trains.splice(a.rail.trains.findIndex(t=>!t.pass),1));
      await fail(()=>Snapshot.checkUpdate(smaller,base,old),"missing single trip");
      const fewer=changed(a=>a.rail.trains.find(t=>!t.pass).stops.find(s=>s[3])[3]=0);
      await fail(()=>Snapshot.checkUpdate(fewer,base,old),"missing single call");
      const noEarlier=changed(a=>a.report.missingDays=["2026-12-31"]);
      await fail(()=>Snapshot.checkUpdate(noEarlier,{...base,date:"2026-12-25"}),"lost previous day");
      await fail(()=>LocalReplays.save(smaller,null,"superseded"),"stale write");
      const stopper=new AbortController();stopper.abort();
      await fail(()=>LocalReplays.save(smaller,stopper.signal),"aborted write");
      if(before!==JSON.stringify(await LocalReplays.load(d)))throw Error("saved edition changed");
      return ok;
    });
    console.log(results);
    assert.equal(results.length,9);
    await p.goto(url+"?date=2027-01-01&baseline=1");
    await p.waitForSelector("#scheduleDate option",{state:"attached"});
    assert.equal(await p.textContent("#total"),"623");
    await p.evaluate(async()=>{
      const copy=Snapshot.pack({data:RAIL},PLATFORMS,new Date().toISOString());
      Snapshot.verify(copy);await Snapshot.checkEvidence(copy);
    });
    if(process.argv.includes("--pinned-only"))return;
    const sample=JSON.parse(readFileSync(path.join(root,"open-data","2026-12-27","replay.json")));
    const failures=await p.evaluate(async sample=>{
      const baseline=await Snapshot.baseline(sample.rail.date,new AbortController().signal);
      Snapshot.verify(sample);
      Snapshot.checkUpdate(sample,baseline.rail);
      await Snapshot.checkEvidence(sample);
      const damaged=[];
      async function reject(f){
        const target=structuredClone(sample);
        f(target);
        try{Snapshot.checkUpdate(target,baseline.rail);await Snapshot.checkEvidence(target);}catch(e){damaged.push(e.message);return;}
        throw Error("Check failed to reject bad first update");
      }
      await reject(x=>x.rail.trains.splice(0,1));
      await reject(x=>x.rail.trains.find(t=>t.codes.includes("D3333")).stops.find(s=>s[0]==="莆田")[3]=0);
      await reject(x=>x.rail.trains.find(t=>t.codes.includes("D3333")).stops.find(s=>s[0]==="莆田")[1]+=60);
      await reject(x=>x.report.issues.push("unknown path"));
      await reject(x=>x.report.invalid.push("malformed source"));
      await reject(x=>x.report.matched=5);
      return damaged;
    },sample);
    assert.equal(failures.length,6);
    console.log(failures);
    assert.deepEqual(errors,[]);
    console.log("PASS: 3 dates, original + same-day local, offline re-entry and failed writes");
  }).finally(hashes);
})().catch(e=>{console.error(e);process.exitCode=1;});
