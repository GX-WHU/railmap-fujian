"use strict";
// Run node tests/track-pixels.cjs [chrome|msedge] with Playwright installed.
// Exercise production Canvas2D drawing without downloading tiles, fonts or data.
const path = require("node:path");
const assert = require("node:assert/strict");
const {withBrowser} = require("./with-browser.cjs");

async function checkPixels() {
  await withBrowser({channel: process.argv[2] || "chrome", headless: true}, async browser => {
    const page = await browser.newPage({offline: true, viewport: {width: 1200, height: 900}});
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.setContent(`
      <div id="cities"></div><div id="ruler"></div><canvas id="traffic"></canvas>
      <div id="geographic"><canvas></canvas></div><div id="scene"><canvas></canvas></div>
      <div id="mini" style="width:490px;height:220px"><canvas></canvas><canvas></canvas></div>
    `);
    for (const file of ["engine", "scene", "rail", "land", "construction", "geography", "boards", "data-2027-01-01"]) {
      await page.addScriptTag({path: path.resolve(__dirname, "../web", file + ".js")});
    }
    const report = await page.evaluate(() => {
      function requireThat(condition, message) {
        if (!condition) throw Error(message);
      }
      const railway = new Railway(window.RAIL);
      const geo = makeGeography(window.GEO, railway, window.LAND);
      const opts = {sidings:false, old:false, works:false, roads:true, names:false, places:false,
                    labels:false, minor:true, sites:false, through:false};
      const summary = {edges:geo.edges.length, lines:geo.lines.size, throughSidings:0, works:0,
                       provinceSamples:0, highlightedSamples:0, sidingSamples:0, boardSamples:0};
      const el = id => document.getElementById(id);
      const main = new GeoScene(el("geographic"), railway, opts, geo);
      const maps = [main, new GeoScene(el("scene"), railway, opts, geo)];
      // Expected polylines come from raw coordinates, never a screenshot or the
      // path being stroked. Do not count access legs to abstract station centres.
      const directed = geo.edges.map(edge => {
        const {railStart:a, railEnd:b, pts, i} = edge;
        requireThat(Number.isInteger(a) && Number.isInteger(b) && a >= 0 && a < b && b < pts.length,
                    "Invalid physical rail bounds on edge " + i);
        return {id:"edge " + i, pts:pts.slice(a,b+1)};
      });
      const parts = GEO.parts.map((r,id) => id ? {id, kind:r[0], name:r[1], pts:coordsList(r[2])} : null);
      // At station approaches, a fictitious connection to the survey point
      // would cause a sharp turn and a visible train/rail offset at high zoom.
      function coincides(p,q) {
        return Math.hypot(p[0]-q[0],p[1]-q[1]) < 1e-5;
      }
      const pins=new Set();
      for (const edge of geo.edges) {
        const first=edge.data.parts[0], last=edge.data.parts.at(-1);
        const ends=[parts[Math.abs(first)].pts.at(first>0?0:-1),parts[Math.abs(last)].pts.at(last>0?-1:0)];
        for (const f of [0,1]) {
          const actual=edge.pts[f?edge.railEnd:edge.railStart], name=f?edge.data.b:edge.data.a;
          requireThat(coincides(actual,ends[f]),"Survey-point spur on edge "+edge.i);
          if (coincides(geo.pins[name],actual)) pins.add(name);
          for (const reverse of [true,false]) {
            const pos=main.pos({s:{edge,reverse},f:reverse?1-f:f});
            requireThat(coincides(pos,actual),"Moving marker left the track at "+name);
          }
        }
      }
      for (const [name,count] of Object.entries(RAIL.counts))
        if (count) requireThat(pins.has(name),"Passenger station is off the tracks: "+name);
      const names = new Map();
      for (const p of parts.slice(1)) {
        if (p.kind > 5 || !p.name) continue;
        if (!names.has(p.name)) names.set(p.name, []);
        names.get(p.name).push(p);
      }
      requireThat(names.size > 50 && directed.length > 200, "Incomplete geometry fixture");
      const traffic = new Set(GEO.edges.flatMap(r => r.parts.map(Math.abs)));
      const mainTracks = parts.filter(p => p && p.kind < 5);
      const passengerSidings = parts.filter(p => p && p.kind === 5 && traffic.has(p.id));
      requireThat(passengerSidings.length === 10, "Recheck station tracks used for passenger routes");

      function pixels(canvas) {
        return canvas.getContext("2d").getImageData(0,0,canvas.width,canvas.height).data;
      }
      // Compare a real frame to a same-size control with only the tracks removed.
      // A hill, road, station badge or label under a missing rail is not a match.
      function coverage(canvas, blank) {
        const rgba = pixels(canvas), map = new Uint8Array(rgba.length / 4);
        for (let i=0,j=0; i<rgba.length; i+=4,j++) {
          const r=rgba[i], g=rgba[i+1], b=rgba[i+2];
          map[j] = blank ? Math.max(Math.abs(r-blank[i]),Math.abs(g-blank[i+1]),Math.abs(b-blank[i+2])) > 15
                         : r>200 && g>96 && b<151 && r>b+70;
        }
        return map;
      }
      function probe(label, view, paths, canvas, mask, blocked=[]) {
        const {x,y,k} = view, w=canvas.width, h=canvas.height;
        let checked=0, missing=0, example="";
        for (const {id,pts} of paths) {
          for (let i=1;i<pts.length;i++) {
            const a=pts[i-1], b=pts[i], u=x+k*a[0], v=y+k*a[1];
            const dx=k*(b[0]-a[0]), dy=k*(b[1]-a[1]);
            if (Math.max(u,u+dx)<0 || Math.min(u,u+dx)>w ||
                Math.max(v,v+dy)<0 || Math.min(v,v+dy)>h) continue;
            const steps=Math.ceil(2*Math.hypot(dx,dy)); // at most half a CSS pixel apart
            for (let j=0;j<=steps;j++) {
              const f=steps ? j/steps : 0;
              const px=Math.floor(u+f*dx), py=Math.floor(v+f*dy);
              if (px<3 || py<3 || px>=w-3 || py>=h-3) continue;
              if (blocked.some(([l,t,r,b])=>px>=l-3 && px<=r+3 && py>=t-3 && py<=b+3)) continue;
              checked++;
              let seen=false;
              // Round joins and anti-aliasing differ between Chromium backends.
              for (let cy=py-2;cy<=py+2 && !seen;cy++)
                for (let cx=px-2;cx<=px+2;cx++) if (mask[cy*w+cx]) { seen=true; break; }
              if (!seen) {
                missing++;
                if (!example) example="part "+id+", vertex "+i+", x="+px+", y="+py;
              }
            }
          }
        }
        requireThat(checked>0, label+" sampled no visible geometry");
        requireThat(!missing, label+" lost "+missing+"/"+checked+" samples at "+example);
        return checked;
      }
      function draw(z, geometry, frame) {
        z.geometry=geometry;
        z.drawMap(frame.w,frame.h,frame.x,frame.y,frame.k);
      }
      function base(z, geometry, view, paths, what) {
        draw(z,{...geometry,tracks:[]},view);
        const blank=pixels(z.background);
        draw(z,geometry,view);
        return probe(what,view,paths,z.background,coverage(z.background,blank));
      }
      const uncluttered={...geo,order:[]};
      for (const z of maps) {
        for (const [w,h,k,theme] of [[390,440,.68,"dark"],[920,800,1.43,"light"]]) {
          document.documentElement.dataset.theme=theme;
          const frame={x:w/2,y:h/2,w,h,k};
          summary.provinceSamples+=base(z,uncluttered,frame,[...directed,...mainTracks],z.el.id+" "+theme);
        }
        // A route overlay uses the compiled edge geometry. Check the whole set
        // in one frame and line-name lookup separately, including short branches.
        document.documentElement.dataset.theme=z.geo?"dark":"light";
        const view={w:840,h:750,x:420,y:375,k:1.35};
        z.select("",{sections:geo.edges.map(edge=>({edge})),calls:[]});
        draw(z,uncluttered,view);
        summary.highlightedSamples+=probe(z.el.id+" route",view,directed,z.background,coverage(z.background));
        z.select("",null);
        for (const [name,paths] of names) {
          requireThat(geo.lines.has(name),"Line absent from index: "+name);
          let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
          for (const p of paths) for (const [x,y] of p.pts) {
            l=Math.min(x,l); r=Math.max(x,r); t=Math.min(y,t); b=Math.max(y,b);
          }
          const w=560,h=460,k=Math.min(140,(w-28)/(r-l),(h-28)/(b-t));
          const frame={w,h,k,x:(w-(r+l)*k)/2,y:(h-(b+t)*k)/2};
          z.line=name;
          draw(z,uncluttered,frame);
          summary.highlightedSamples+=probe(z.el.id+" "+name,frame,paths,z.background,coverage(z.background));
        }
        z.line=null;
      }
      // A parallel main line can mask a missing siding in a pixel test. Isolate
      // each real production record and check both sides of the detail cutoff.
      for (const p of passengerSidings) {
        const record=geo.tracks[p.id-1];
        requireThat(record.detail===0, "Passenger track filtered as siding: "+p.id);
        for (const k of [7.8,160]) {
          const view={w:320,h:280,k,x:160-k*(record.x1+record.x2)/2,y:140-k*(record.y1+record.y2)/2};
          summary.sidingSamples+=base(main,{...uncluttered,tracks:[record]},view,[p],"passenger track "+p.id+" k="+k);
        }
        summary.throughSidings++;
      }
      // The same option must continue to hide genuine yard-only detail.
      const yard=geo.tracks.find(r=>r.kind===5 && r.detail===2 && (r.x2-r.x1+r.y2-r.y1)>.1);
      requireThat(yard,"Missing negative-control siding");
      function toggled(record, key, geometry) {
        const view={w:300,h:230,k:Math.min(130,200/(record.x2-record.x1),165/(record.y2-record.y1))};
        view.x=150-view.k*(record.x1+record.x2)/2;
        view.y=115-view.k*(record.y1+record.y2)/2;
        const isolated={...uncluttered,tracks:[],works:[]};
        draw(main,isolated,view);
        const blank=pixels(main.background);
        draw(main,{...isolated,...geometry},view);
        requireThat(!coverage(main.background,blank).some(Boolean),key+" ignored its off state");
        main.opts={...opts,[key]:true};
        draw(main,{...isolated,...geometry},view);
        requireThat(coverage(main.background,blank).some(Boolean),key+" missing when enabled");
        main.opts=opts;
      }
      toggled(yard,"sidings",{tracks:[yard]});
      requireThat(RAIL_WORKS.length>0 && geo.works.length===RAIL_WORKS.length,"Missing construction overlay");
      for (const row of geo.works) {
        toggled(row,"works",{works:[row]});
        summary.works++;
      }
      main.geometry=geo;
      // Exercise StationMap.layout rather than imitating its zoom and centering.
      for (const name of ["福州","厦门北","建宁县北","冠豸山","平潭"]) {
        const z=new StationMap(el("mini"),main,name,opts);
        z.geometry={...geo,tracks:[]};
        z.layout();
        const blank=pixels(z.background);
        z.geometry=geo; z.w=0;
        z.layout();
        const view={x:z.left,y:z.top,k:z.k};
        summary.boardSamples+=probe("board "+name,view,directed,z.background,coverage(z.background,blank),z.block);
      }
      return summary;
    });
    assert.deepEqual(errors,[]);
    console.log("Canvas coverage",report);
  });
}
checkPixels().catch(error => {console.error(error);process.exitCode=1;});
