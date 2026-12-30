"""Rebuild the compact Fujian offline map from the dated OSM regional extract.
© OpenStreetMap contributors, ODbL 1.0. See docs/底图来源.md.
"""
import argparse
import gzip
from collections import defaultdict
from hashlib import sha256
import json
from pathlib import Path

import osmium
import shapely as sh
from shapely.ops import polylabel

ROOT = Path(__file__).resolve().parents[1]
PBF_SHA = "faf1e80a0602087f102efffd0a5e1bcdef719fd503d34d70419232b08a5e7366"
DOWNLOAD = "https://download.geofabrik.de/asia/china/fujian/fujian-261225.osm.pbf"
DATE = "2026-12-25T21:21:35Z"
CITIES = set("福州市 厦门市 泉州市 莆田市 宁德市 南平市 三明市 龙岩市 漳州市".split())
ROADS = {"motorway": "major", "trunk": "major", "primary": "road"}
PEAKS = set("戴云山 黄岗山 石牛山 辰山 乌君山 梅花山 太姥山 清源山 白石顶 鸡公崎 九仙山".split())
TAGS = [("natural","water"),("waterway","riverbank"),("waterway","river"),
        ("landuse","reservoir"),("landuse","forest"),("leisure","park"),
        ("natural","wood"),("boundary","administrative"),("natural","coastline"),
        ("natural","peak"),("place","city"),("place","town")] + [("highway",r) for r in ROADS]


def pieces(geom, kind):
    if geom.is_empty:
        return
    if geom.geom_type == kind:
        yield geom
    elif hasattr(geom, "geoms"):
        for part in geom.geoms:
            yield from pieces(part, kind)


def coords(line):
    return [round(x, 5) for point in line.coords for x in point]


def boundaries(pbf):
    province = set()
    cities = set()
    for r in osmium.FileProcessor(pbf, osmium.osm.RELATION):
        if r.tags.get("boundary") != "administrative":
            continue
        if r.id == 553303:
            target = province
        elif r.tags.get("admin_level")=="5" and r.tags.get("name") in CITIES:
            target = cities
        else:
            continue
        target.update(m.ref for m in r.members if m.type=="w" and m.role=="outer")
    return province,cities-province


def read(pbf):
    prov, borders = boundaries(pbf)
    factory = osmium.geom.WKBFactory()
    f = osmium.FileProcessor(pbf).with_locations().with_areas().with_filter(osmium.filter.TagFilter(*TAGS))
    raw = defaultdict(list)
    lakes = defaultdict(list)
    rivers = defaultdict(list)
    sea = {}
    for e in f:
        t = e.tags
        name = t.get("name:zh", t.get("name", ""))
        if e.is_node():
            if t.get("place")=="city" and name and name.endswith(("市","县","区")):
                kind = "city" if name in CITIES else "county"
            elif t.get("natural")=="peak" and name in PEAKS:
                kind = "peak"
            else:
                continue
            raw["labels"].append([name,round(e.location.lon,5),round(e.location.lat,5),kind])
        elif e.is_way():
            if t.get("natural")=="coastline":
                sea[e.id] = sh.from_wkb(factory.create_linestring(e))
                continue
            if t.get("highway") in ROADS and t.get("area")!="yes":
                kind = ROADS[t["highway"]]
            elif t.get("waterway")=="river" and name:
                kind = "river"
            elif t.get("boundary")=="administrative" and t.get("maritime")!="yes":
                if e.id in prov:
                    kind="province"
                elif e.id in borders and t.get("admin_level")=="5":
                    kind="border"
                else:
                    continue
            else:
                continue
            line=sh.from_wkb(factory.create_linestring(e))
            raw[kind].append(line)
            if kind=="river":
                rivers[name].append(line)
        elif e.is_area():
            if t.get("natural")=="water" or t.get("waterway")=="riverbank" or t.get("landuse")=="reservoir":
                kind = "water"
            elif t.get("natural")=="wood" or t.get("leisure")=="park" or t.get("landuse")=="forest":
                kind = "green"
            else:
                continue
            try:
                geom = sh.from_wkb(factory.create_multipolygon(e))
            except RuntimeError:
                continue
            if geom.area < (.000015 if kind=="water" else .00012):
                continue
            if not geom.is_valid:
                geom=sh.make_valid(geom)
            for p in pieces(geom,"Polygon"):
                if p.area >= (.000009 if kind=="water" else .00009):
                    raw[kind].append(p)
                    if kind=="water" and name and name.endswith(("湖","水库")):
                        lakes[name].append(p)
    raw["coast"] = sea
    raw["lakes"] = dict(lakes)
    raw["rivers"] = dict(rivers)
    return dict(raw)


def curves(seq, tol, min_len):
    paths = []
    for line in pieces(sh.line_merge(sh.MultiLineString(seq)), "LineString"):
        if line.length < min_len:
            continue
        row=coords(line.simplify(tol, preserve_topology=False))
        if len(set(zip(row[::2],row[1::2])))>=2:
            paths.append(row)
    return paths


def polygons(geoms, tol, minimum):
    shapes = []
    # Reduce intermediate overlay cost before dissolving intersecting OSM areas.
    initial = sh.simplify(geoms, tol*.28, preserve_topology=True)
    for p in pieces(sh.union_all(initial),"Polygon"):
        if p.area < minimum:
            continue
        reduced=p.simplify(tol,preserve_topology=True)
        holes = [h for h in reduced.interiors if sh.Polygon(h).area >= minimum*.4]
        s=sh.Polygon(reduced.exterior,holes)
        if s.area >= minimum*.35:
            shapes.append(s)
    clean=sh.union_all(sh.set_precision(shapes,.00001))
    rings=[]
    for p in pieces(clean,"Polygon"):
        rings.append(coords(p.exterior))
        rings.extend(coords(h) for h in p.interiors)
    return rings,clean


def labels(raw,water):
    values = raw["labels"][:]
    if {x[0] for x in values if x[-1]=="city"}!=CITIES:
        raise ValueError("Incomplete prefecture labels")
    for name,parts in raw["lakes"].items():
        p=max(parts,key=lambda p:p.area)
        if p.area < .0002:
            continue
        point = polylabel(p,tolerance=.0003)
        if water.contains(point):
            values.append([name,round(point.x,5),round(point.y,5),"water"])
    for name,parts in raw["rivers"].items():
        if not name.endswith(("江","溪","河")):
            continue
        p=max(pieces(sh.line_merge(sh.MultiLineString(parts)),"LineString"),key=lambda g:g.length)
        if p.length < .55:
            continue
        point=p.interpolate(.52,normalized=True)
        values.append([name,round(point.x,5),round(point.y,5),"water"])
    return values


def shoreline(coast):
    extra = gzip.decompress((ROOT/"tools"/"land_coast.json.gz").read_bytes())
    if sha256(extra).hexdigest()!="9788c7b8307c78393ae52853c112aee7ee62ea604610667ce5c647a0e7183e33":
        raise ValueError("Changed supplemental OSM coastline")
    merged=sh.line_merge(sh.MultiLineString(list(coast.values())+json.loads(extra)))
    fragments=[]
    mainland=0
    for line in pieces(merged,"LineString"):
        if line.is_closed:
            p=sh.Polygon(line)
            if p.area<.000009:
                continue
        else:
            if not(line.coords[0][0]<114 and line.coords[-1][1]>30):
                raise ValueError("Disconnected coastline")
            # Close the mainland outside of the province and its neighboring coast.
            p=sh.Polygon([*line.coords,(123,37),(95,37),(95,22)])
            mainland+=1
        if not p.is_valid:
            p=sh.make_valid(p)
        fragments.extend(pieces(p.simplify(.00068,preserve_topology=True),"Polygon"))
    if mainland!=1:
        raise ValueError("Mainland outline missing")
    clean=sh.union_all(sh.set_precision(fragments,.00001))
    result=[]
    for p in pieces(clean,"Polygon"):
        result.append(coords(p.exterior))
        result.extend(coords(h) for h in p.interiors)
    for xy in ((119.29182,26.07749),(118.08535,24.4801),(119.7864,25.5016),
               (118.32,24.44),(117.43,23.69),(120.66,24.13)):
        if not clean.contains(sh.Point(*xy)):
            raise ValueError(f"Missing land at {xy}")
    if clean.contains(sh.Point(119.5,24.4)):
        raise ValueError("Strait is not open")
    return result


def build(raw):
    data = {"date":DATE, "source":"© OpenStreetMap contributors · ODbL 1.0"}
    data["coast"] = shoreline(raw["coast"])
    data["water"],water = polygons(raw["water"],.0008,.00003)
    data["green"],_ = polygons(raw["green"],.0033,.00075)
    for k,tol,minimum in [("province",.0013,0), ("border",.0015,0),
                          ("major",.00098,.002),("road",.0012,.006),("river",.0012,.045)]:
        data[k] = curves(raw[k],tol,minimum)
    data["labels"]=labels(raw,water)
    for kind in ("coast","water","green"):
        for row in data[kind]:
            ring=sh.Polygon(list(zip(row[::2],row[1::2])))
            if not ring.is_valid or ring.is_empty or row[:2]!=row[-2:]:
                raise ValueError(f"Invalid polygon ring in {kind}")
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pbf", type=Path, nargs="?", default=ROOT/".cache"/"fujian.osm.pbf",help=DOWNLOAD)
    parser.add_argument("--out", type=Path, default=ROOT/"web"/"land.js")
    parser.add_argument("--check", action="store_true")
    args=parser.parse_args()
    if sha256(args.pbf.read_bytes()).hexdigest()!=PBF_SHA:
        raise ValueError("Expected Fujian 2026-12-25 extract: "+DOWNLOAD)
    data=build(read(args.pbf))
    for k,v in data.items():
        if type(v)==list:
            print(k,len(v),sum(map(len,v))//2)
    js="// © OpenStreetMap contributors · https://www.openstreetmap.org/copyright · ODbL 1.0\nwindow.LAND="
    payload=(js+json.dumps(data,ensure_ascii=False,separators=(",",":"))+";\n").encode("utf-8")
    if args.check:
        if args.out.read_bytes()!=payload:
            raise ValueError("Map cache differs from reference")
    else:
        args.out.write_bytes(payload)
    print(args.out,len(payload),sha256(payload).hexdigest())


if __name__=="__main__":
    main()
