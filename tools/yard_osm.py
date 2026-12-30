"""Cross-sections of the mapped railway at Fujian railway stations.

OSM is incomplete, in particular for new yards. No platform numbers are inferred.
Local distances are approximate metres from the passenger station anchor.
Requires osmium 4.4, Shapely 2.2. © OpenStreetMap contributors, ODbL 1.0.
"""
import argparse
from collections import Counter, defaultdict
from hashlib import sha256
import json
from math import atan2, cos, degrees, hypot, radians, sin
from pathlib import Path
import re
from statistics import median

import osmium
import shapely as sh
from shapely.affinity import affine_transform

ROOT = Path(__file__).resolve().parents[1]
PBF_SHA = "faf1e80a0602087f102efffd0a5e1bcdef719fd503d34d70419232b08a5e7366"
LEGACY = {"安溪","沙县"}
# public_transport=platform alone could just as easily be a bus stop.
UNTAGGED = {328910114,328910115,328910116,328910117}
# Separate detached rail groups, including freight yards, from passenger tracks.
OUTER_GROUPS = {
    "闽清北": 180, "永安南": 150, "三明": 95, "三明北": 175, "邵武": 145,
    "厦门高崎": 95, "泉州": 95, "蛟洋": 115, "德化": 95, "三元西": 95,
}
REVIEW = {
    "福州南": "甬广场仅见13号台轮廓，其余站台待核",
    "厦门北": "甬广场无台面轮廓，轨道证据不能直接还原台号",
    "莆田": "东吴支线与4/5号台边缘重叠，旧场与新场之间有三条yard标记",
    "角美": "两段未标明铁路属性的站台位于同一侧且纵向错开，仅列候选",
    "龙岩": "局部平行轨道距离小于3.5米，需保留位置误差",
    "泉州": "距测线北侧较远的独立侧线组未并入站台区",
    "三明北": "按铁路用地分别识别鹰厦、昌福、南龙场，另列独立货场",
    "长乐": "排除与本站重叠的滨海快线首占站和其站台边缘",
    "永安南": "邻近鹰厦线属于独立走廊",
    "闽清北": "排除相邻峰福线大箬站区域",
    "三明": "邻近鹰厦线属于另一线路",
    "延平": "两组站台之间存在大于正常邻接距离的空隙，股道可能漏绘",
    "建阳": "短站台边处轨道数随截面变化",
}
# Mapped platform relations use untagged closing ways. Read those members too.
def relations(pbf):
    rel={}
    members=set()
    for r in osmium.FileProcessor(pbf,osmium.osm.RELATION):
        if r.tags.get("railway")!="platform" or r.tags.get("subway")=="yes":
            continue
        ids=[m.ref for m in r.members if m.type=="w" and m.role=="outer"]
        members.update(ids)
        rel[r.id]=(dict(r.tags),ids)
    geom={}
    factory=osmium.geom.WKBFactory()
    for w in osmium.FileProcessor(pbf).with_locations().with_filter(osmium.filter.IdFilter(list(members))):
        if w.is_way():
            geom[w.id]=sh.from_wkb(factory.create_linestring(w))
    for i,(t,ids) in rel.items():
        rings=sh.get_parts(sh.polygonize([geom[j] for j in ids]))
        if len(rings)!=1:
            raise ValueError(("Unresolved platform relation",i))
        t["_type"]="relation"
        t["_members"]=ids
        yield i,t,rings[0]

def extract(pbf, stations):
    points = [sh.Point(v["lon"],v["lat"]) for v in stations.values()]
    tree = sh.STRtree(points)
    names = list(stations)
    factory = osmium.geom.WKBFactory()
    ways = osmium.FileProcessor(pbf).with_locations().with_filter(
        osmium.filter.KeyFilter("railway","public_transport","landuse"))
    raw=defaultdict(list)
    def append(kind,i,t,g):
        for idx in tree.query(g,predicate="dwithin",distance=.006):
            pt=points[idx]
            kx=111320*cos(radians(pt.y))
            ky=110800
            local=affine_transform(g,[kx,0,0,ky,-pt.x*kx,-pt.y*ky])
            if local.distance(sh.Point(0,0))<=420:
                raw[names[idx]].append((kind,i,t,local))
    for i,t,g in relations(pbf):
        append("platform",i,t,g)
    for e in ways:
        if not e.is_way():
            continue
        t=e.tags
        typ=t.get("railway")
        if typ in ("rail","disused","abandoned","construction","subway","light_rail") and (
            typ!="construction" or t.get("construction")=="rail"):
            kind="track"
        elif typ=="platform" or t.get("public_transport")=="platform":
            kind="platform"
        elif t.get("landuse")=="railway" and t.get("name","").endswith("场"):
            kind="yard"
        else:
            continue
        g=sh.from_wkb(factory.create_linestring(e))
        if kind!="track" and g.is_closed and len(g.coords)>3:
            g=sh.Polygon(g)
            if not g.is_valid:
                g=sh.make_valid(g)
        append(kind,e.id,dict(t),g)
    return raw

def bearing(g):
    rect=g.minimum_rotated_rectangle
    if rect.geom_type=="LineString":
        pts=list(rect.coords)
    else:
        pts=list(rect.exterior.coords)
    a,b=max(zip(pts,pts[1:]),key=lambda v:sh.Point(v[0]).distance(sh.Point(v[1])))
    return atan2(b[1]-a[1],b[0]-a[0]),hypot(a[0]-b[0],a[1]-b[1])

def axis(platforms,rails):
    # Average an undirected axis (double angles), weighted by segment length.
    obs=[]
    for _,_,g in platforms:
        a,length=bearing(g)
        obs.append((a,length))
    if not obs:
        origin=sh.Point(0,0)
        for _,t,g in rails:
            d=g.distance(origin)
            if d>180:continue
            s=g.project(origin)
            a,b=g.interpolate(max(0,s-135)),g.interpolate(min(g.length,s+135))
            obs.append((atan2(b.y-a.y,b.x-a.x),a.distance(b)/(d+45)))
    if not obs:
        raise ValueError("No railway axis could be estimated")
    theta=.5*atan2(sum(w*sin(2*a) for a,w in obs),sum(w*cos(2*a) for a,w in obs))
    # Positive x offsets are to the left when looking along the resulting axis.
    return theta

def to_local(theta,g):
    c,s=cos(theta),sin(theta)
    return affine_transform(g,[c,s,-s,c,0,0])

def sections(name,features):
    skipped=[]
    def ignore(i,why):
        skipped.append([i,why])
    uncertain=[]
    platforms=[]
    rails=[]
    fields=[]
    for kind,i,t,g in features:
        if kind=="yard":
            fields.append((i,t,g))
        elif kind=="platform":
            if i in (1461852493,1461852494):
                uncertain.append((i,g))
            elif t.get("subway")=="yes" or t.get("railway")!="platform" and i not in UNTAGGED:
                ignore(i,"非国铁站台或缺少铁路标识")
            elif g.geom_type!="Polygon":
                ignore(i,"非站台面多边形")
            else:
                platforms.append((i,t,g))
        elif t.get("railway") in ("subway","light_rail") or "滨海快线" in t.get("name",""):
            ignore(i,"城轨")
        elif t.get("railway")!="rail" and name not in LEGACY:
            ignore(i,"旧线或在建")
        elif t.get("service")=="crossover":
            ignore(i,"渡线")
        else:
            rails.append((i,t,g))
    theta=axis(platforms,rails)
    ps=[(i,t,to_local(theta,g)) for i,t,g in platforms]
    ts=[(i,t,to_local(theta,g)) for i,t,g in rails]
    ys=[(i,t,to_local(theta,g)) for i,t,g in fields]
    mid=median(g.centroid.x for _,_,g in ps) if ps else 0
    if ps:
        low=max(g.bounds[0] for _,_,g in ps)
        high=min(g.bounds[2] for _,_,g in ps)
        if low+1<high:
            mid=min(max(low+1,mid),high-1)
    mid=round(mid,2)+.11
    notes=[REVIEW[name]] if name in REVIEW else []
    if not ps:notes.append("未定位国铁站台多边形")
    if name in LEGACY:notes.append("旧站，仅供历史定位")
    def cut(offset):
        return sh.LineString([(offset,-300),(offset,300)])
    def rail_hits(offset):
        section=cut(offset)
        matches=[]
        for i,t,g in ts:
            cross=g.intersection(section)
            if cross.is_empty:continue
            for p in sh.get_parts(cross):
                if p.geom_type!="Point":continue
                s=g.project(p)
                a,b=g.interpolate(max(0,s-48)),g.interpolate(min(g.length,s+48))
                if abs(a.x-b.x) < a.distance(b)*.91:continue
                matches.append((p.y,i,t))
        matches.sort(key=lambda x:x[0])
        return matches
    tracks=[]
    limit=OUTER_GROUPS.get(name,300)
    for x,i,t in rail_hits(mid):
        if tracks and x-tracks[-1]["x"] < .15:
            tracks[-1].setdefault("otherIds",[]).append(i)
            continue
        ref=t.get("railway:track_ref","")
        service=t.get("service","")
        main=False if service else (True if t.get("usage")=="main" else None)
        yard=next((u["name"] for _,u,g in ys if g.covers(sh.Point(mid,x))),"")
        tracks.append(dict(id=i,x=round(x,2),ref=ref,name=t.get("name",""),service=service,
                           main=main,usage=t.get("usage",""),lineRef=t.get("ref",""),
                           layer=t.get("layer",""),status=t.get("railway",""),yard=yard))
    detached=[t for t in tracks if abs(t["x"])>limit]
    tracks=[t for t in tracks if abs(t["x"])<=limit]
    if detached:notes.append("外侧独立轨道组另列，未证实其站场归属")
    candidates=[]
    for i,g in uncertain:
        q=to_local(theta,g)
        candidates.append(dict(id=i,x=round(q.centroid.y,2),along=round(q.centroid.x,2),
                               length=round(bearing(q)[1],1),type="way"))
    plat=[]
    for i,t,g in ps:
        crossing=g.intersection(cut(mid))
        if crossing.is_empty:
            notes.append("站台未穿过共用横截面")
            left,right=g.bounds[1],g.bounds[3]
        else:
            left,right=crossing.bounds[1],crossing.bounds[3]
        x=(left+right)/2
        ref=t.get("ref",t.get("name",""))
        faces=[int(v) for v in re.findall(r"[0-9]+",ref)]
        plat.append(dict(id=i,type=t.get("_type","way"),members=t.get("_members",[]),
                         x=round(x,2),width=round(right-left,2),length=round(bearing(g)[1],1),
                         ref=ref,faces=faces,left=None,right=None))
    plat.sort(key=lambda e:e["x"])
    order=sorted([("p"+str(j),p["x"]) for j,p in enumerate(plat)]+
                 [("t"+str(j),t["x"]) for j,t in enumerate(tracks)], key=lambda pair:pair[1])
    order=[k for k,_ in order]
    for j,p in enumerate(plat):
        pos=order.index("p"+str(j))
        for side,sign in (("left",-1),("right",1)):
            ii=pos+sign
            if ii<0 or ii>=len(order) or not order[ii].startswith("t"):continue
            idx=int(order[ii][1:])
            tr=tracks[idx]
            gap=round(abs(p["x"]-tr["x"])-p["width"]/2,2)
            p[side+"Gap"]=gap
            if 0<=gap<=6.5:
                p[side]=idx
                tr.setdefault("adjacent",[]).append(j)
            elif gap<0:
                if gap>=-2:p[side+"Candidate"]=idx
                notes.append("轨道与站台面相交，邻接待核")
        if p["faces"] and len(p["faces"])!=sum(p[s]!=None for s in ("left","right")):
            notes.append("站台号个数与可见邻接股道数不符")
    if any(b["x"]-a["x"]<3.5 for a,b in zip(tracks,tracks[1:])):
        notes.append("轨道横向间距异常")
    if any(b["x"]-a["x"]>35 for a,b in zip(tracks,tracks[1:])):
        notes.append("有分离轨道组，可能属于独立站场或邻线")
    counts=[sum(abs(hit[0])<=limit for hit in rail_hits(mid+shift)) for shift in (-50,50)]
    if counts!=[len(tracks)]*2:
        notes.append("前后50米截面轨道数变化")
    if len(tracks)<=2:notes.append("仅见一至两条轨道，股道可能漏绘")
    if not tracks:notes.append("未找到适用轨道")
    if any(not any(p[s] is not None for s in ("left","right")) for p in plat):
        notes.append("有站台未能按几何距离找到邻接轨道")
    for t in tracks:
        t.setdefault("adjacent",[])
        t["isolatedMain"]=bool(t["main"] and not t["adjacent"])
    if any(t["isolatedMain"] for t in tracks) and len(plat)<2:
        notes.append("站台证据不足，不能仅按正线标记判断有无站台")
    return dict(angle=round(degrees(theta),3),offset=round(mid,2),platforms=plat,tracks=tracks,
                order=order,notes=list(dict.fromkeys(notes)),adjacentCounts=counts,excluded=skipped,
                detached=detached,platformCandidates=candidates)

def build(pbf):
    if sha256(pbf.read_bytes()).hexdigest()!=PBF_SHA:
        raise ValueError("Expected Geofabrik Fujian 2026-12-25 PBF")
    stations=json.loads((ROOT/"sources"/"stations.json").read_bytes())
    raw=extract(pbf,stations)
    results={n:sections(n,raw[n]) for n in stations}
    for n,row in results.items():
        row["origin"]=[stations[n]["lon"],stations[n]["lat"]]
    validate(results)
    meta=dict(source="© OpenStreetMap contributors · ODbL 1.0",
              url="https://download.geofabrik.de/asia/china/fujian/fujian-261225.osm.pbf",
              date="2026-12-25T21:21:35Z",sha256=PBF_SHA,
              scope="97个名录站的地图横截面，含旧站。单个截面不能替代运营方站场图或核实所有股道。",
              axes="origin 为 WGS84 经度、纬度。angle 从正东向北为正的线路方位角（度），offset 为沿轴采样偏移（米）。x 从站心往轴左侧为正（米）。",
              order="p / t 后为 platforms / tracks 列表 0 基索引，按 x 递增。left 是较小 x 一侧，right 是较大 x 一侧。",
              platforms="id 默认为 OSM way，type=relation 指 OSM 多边形关系。faces 是来源原文出现的台号，不保证左右面次序。未标号保留空数组。",
              adjacent="相邻轨道中心距台边 0 至 6.5 米为几何候选。Gap 为该距离。负值表示相交，Candidate 仅提示可能重叠的一侧。",
              tracks="id 为 OSM way，ref 是铁路股道标签 railway:track_ref，lineRef 是线路号。main=true 表示无 service 且 usage=main，false 表示有 service，null 表示证据不足。",
              isolatedMain="主线标记且未匹配邻接站台。轮廓缺失时不能据此判断能否停靠。",
              omissions="detached 为外侧独立轨道，excluded 为附近排除对象的编号及原因，platformCandidates 为未确认的站台片段。adjacentCounts 为沿轴前后各 50 米的截面轨道数。")
    return dict(meta=meta,stations=results)

def validate(rows):
    if len(rows)!=97:
        raise ValueError("Unexpected station inventory")
    seen=set()
    for n,r in rows.items():
        p,t=r["platforms"],r["tracks"]
        if not t:
            raise ValueError(("No mapped rails",n))
        order=[(v["x"],k+str(i)) for k,seq in (("t",t),("p",p)) for i,v in enumerate(seq)]
        if [v[1] for v in sorted(order)]!=r["order"]:
            raise ValueError(("Non-monotone cross-section",n))
        for i,q in enumerate(p):
            key=(q["type"],q["id"])
            if key in seen or q["width"]<3 or q["length"]<40:
                raise ValueError(("Bad or duplicate platform",n,key))
            seen.add(key)
            for side,sign in (("left",-1),("right",1)):
                j=q[side]
                if j is None:continue
                if not (0<=q[side+"Gap"]<=6.5 and i in t[j]["adjacent"] and
                        r["order"].index("t"+str(j))-r["order"].index("p"+str(i))==sign):
                    raise ValueError(("Invalid adjacency",n,i,j))
        for q in t:
            if (q["status"]!="rail" and n not in LEGACY) or "滨海快线" in q["name"]:
                raise ValueError(("Foreign railway",n,q["id"]))
    if len(seen)!=114 or sum(len(s["tracks"]) for s in rows.values())!=516:
        raise ValueError("Unexpected cross-section counts")
    for n,indexes in {"福州":[1,10],"福州南":[5,6,21,22],"厦门北":[5,6,18,19],
                      "三明北":[7,8,13,14],"莆田":[4,5,15,16],"连江":[1,2]}.items():
        if [j for j,t in enumerate(rows[n]["tracks"]) if t["isolatedMain"]]!=indexes:
            raise ValueError(("Main-line geometry changed",n))
    if [t["ref"] for t in rows["古田会址"]["tracks"]]!=["3","I","II","4","6","8"]:
        raise ValueError("Track reference order changed")

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--pbf",type=Path,default=ROOT/".cache"/"fujian.osm.pbf")
    p.add_argument("--out",type=Path,default=ROOT/"sources"/"yard-osm.json")
    p.add_argument("--check",action="store_true")
    args=p.parse_args()
    result=build(args.pbf)
    data=(json.dumps(result,ensure_ascii=False,separators=(",",":"))+"\n").encode("utf8")
    if args.check:
        if args.out.read_bytes()!=data:raise ValueError("Station sections have changed")
    else:
        args.out.write_bytes(data)
    rows=list(result["stations"].values())
    print("stations",len(rows),"with platforms",sum(bool(s["platforms"]) for s in rows),
          "platforms",sum(len(s["platforms"]) for s in rows),"tracks",sum(len(s["tracks"]) for s in rows))
    print(Counter(note for s in rows for note in s["notes"]))

if __name__=="__main__":
    main()

