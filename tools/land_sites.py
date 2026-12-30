"""Regenerate the supplemental sites outside the national passenger schedule."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path

import osmium
import shapely as sh

from build_land import ROOT, PBF_SHA

# Preserve line order. Two nodes are individual stop positions at interchanges.
F1 = [9521844139, 9521852841, 9521852842, 9521852843, 9521852844, 9521852845,
      13178986363, 9521852850, 9521852851, 9521852852, 9521852853, 9521852854,
      11009508874, 9521852855, 9521852856]
FACILITIES = {856226725:"客技站", 856226726:"动车所", 916908392:"动车所",
              775723313:"存车场", 1221384732:"动车所", 1221384731:"客整所"}


def extract(pbf):
    if sha256(pbf.read_bytes()).hexdigest() != PBF_SHA:
        raise ValueError("Expected the Fujian 2026-12-25 extract")
    fp = osmium.FileProcessor(pbf).with_locations().with_filter(
        osmium.filter.KeyFilter("railway","landuse","disused:railway","abandoned:railway","construction:railway"))
    fac = osmium.geom.WKBFactory()
    sites = {}
    for e in fp:
        t = e.tags
        name = t.get("name","")
        if not name:
            continue
        if e.is_node():
            lon,lat = e.location.lon,e.location.lat
            source = "https://www.openstreetmap.org/node/"+str(e.id)
            if e.id in F1:
                kind = "metro"
                status = ("预留" if name in ("盖山","莲花山") else
                          "开放待核" if name=="滨海西" else "运营")
            elif t.get("construction:railway")=="station":
                kind,status = "station","在建线站点"
                if name == "丹阳物流中心":
                    name = "丹阳（物流中心）"
            elif e.id == 2386368110:
                kind,status = "station","铁路站点"  # 漳州北 is also tagged building=yes.
            elif (t.get("abandoned:railway") or t.get("disused:railway"))=="station":
                if name == "安溪":
                    # Already included in the national station list at the same site.
                    continue
                kind,status = "historical","旧址" if t.get("abandoned:railway") else "停用标记"
                name = name.removesuffix("站").removesuffix("（废弃）")
                if name in ("华安","泉州东","剑斗","长基"):
                    name += "（旧址）"
            else:
                continue
        elif e.is_way() and e.id in FACILITIES:
            kind,status = "station",FACILITIES[e.id]
            if name=="动车存车场":
                name = "龙岩动车存车场"
            p = sh.Polygon(sh.from_wkb(fac.create_linestring(e))).centroid
            lon,lat = p.x,p.y
            source = "https://www.openstreetmap.org/way/"+str(e.id)
        else:
            continue
        if name in sites:
            raise ValueError(f"Duplicate supplemental site: {name}")
        sites[name] = dict(kind=kind,lon=round(lon,7),lat=round(lat,7),
                           source=source,status=status,osm=e.id)
    if Counter(v["kind"] for v in sites.values()) != {"historical":29,"metro":15,"station":13}:
        raise ValueError("Unexpected site inventory")
    def order(item):
        v=item[1]
        return v["kind"],F1.index(v["osm"]) if v["kind"]=="metro" else v["osm"]
    sites = dict(sorted(sites.items(),key=order))
    active = [v for v in sites.values() if v["kind"]=="metro" and v["status"]=="运营"]
    # Compare the 12 ordinary service stops with the mapped OSM route relation.
    for r in osmium.FileProcessor(pbf,osmium.osm.RELATION):
        if r.id==19658164:
            stops=[m.ref for m in r.members if m.type=="n" and m.role.startswith("stop")]
            break
    else:
        raise ValueError("Missing OSM route relation")
    names = {n.id:n.tags.get("name") for n in osmium.FileProcessor(pbf,osmium.osm.NODE)
             .with_filter(osmium.filter.IdFilter(stops))}
    if [names[i] for i in stops] != [n for n,v in sites.items() if v in active]:
        raise ValueError("Route/station mismatch")
    return sites


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--pbf",type=Path,default=ROOT/".cache"/"fujian.osm.pbf")
    p.add_argument("--out",type=Path,default=ROOT/"sources"/"additional.json")
    p.add_argument("--check",action="store_true")
    args=p.parse_args()
    sites=extract(args.pbf)
    output=(json.dumps(sites,ensure_ascii=False,indent=2)+"\n").encode("utf8")
    if args.check:
        from railway import Network
        net=Network()
        # Coordinates are in the same local km projection as the track graph.
        lines=[sh.LineString(ps) for _,_,ps in net.raw]
        all_lines=sh.STRtree(lines)
        f1_lines=sh.STRtree([g for g,(_,tags,_) in zip(lines,net.raw)
                             if tags.get("name")=="滨海快线"])
        distances=[]
        for name,v in sites.items():
            point=sh.Point(net.positions[name])
            index=f1_lines if v["kind"]=="metro" else all_lines
            _,d=index.query_nearest(point,return_distance=True,all_matches=False)
            distances.append((float(d[0]),name))
        if max(distances)[0]>.1:
            raise ValueError(f"Supplemental site further than 100 m from track: {max(distances)}")
        print("Max site to mapped track distance (km)",max(distances))
        if args.out.read_bytes()!=output:
            raise ValueError("Supplemental locations changed")
    else:
        args.out.write_bytes(output)
    print(len(sites),Counter(x["kind"] for x in sites.values()))


if __name__=="__main__":
    main()
