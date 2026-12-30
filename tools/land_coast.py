"""Archive the neighboring portions missing from the Geofabrik Fujian clip.
Same OSM date as the PBF. To reproduce the supplement, pass --fetch.
"""
import argparse
import gzip
from hashlib import sha256
import json
from pathlib import Path
from urllib.parse import quote
from urllib.request import Request, urlopen

import osmium
import shapely as sh

from build_land import ROOT, PBF_SHA, DATE

CLIPS = {
    "kinmen":"24.369,118.163,24.56,118.49",
    "matsu":"25.909,119.894,26.4,120.12",
    "dongyin":"26.3,120.424,26.39,120.53",
    "gd":"22.1,113.95,23.68,117.206",
    "zj":"27.1,120.34,30.46,122.41",
    "tw":"21.661,119.213,25.4,122.01",
}


def extract(pbf,folder,fetch):
    if sha256(pbf.read_bytes()).hexdigest()!=PBF_SHA:
        raise ValueError("Wrong Fujian PBF")
    base = osmium.FileProcessor(pbf,osmium.osm.WAY).with_filter(osmium.filter.TagFilter(("natural","coastline")))
    known = {e.id for e in base}
    ways = {}
    for name,bbox in CLIPS.items():
        path = folder / (name+".json")
        if fetch:
            folder.mkdir(parents=True,exist_ok=True)
            query=f'[out:json][timeout:90][date:"{DATE}"];way[natural=coastline]({bbox});out geom;'
            url="https://overpass-api.de/api/interpreter?data="+quote(query)
            req=Request(url,headers={"User-Agent":"FujianRail/1.0 personal offline map research"})
            with urlopen(req,timeout=180) as f:
                payload=f.read()
            if not json.loads(payload).get("elements"):
                raise ValueError("Missing OSM content in "+name)
            path.write_bytes(payload)
        body=json.loads(path.read_bytes())
        if body.get("remark") or not body.get("elements"):
            raise ValueError("Incomplete OSM data for "+name)
        for e in body["elements"]:
            if e["id"] not in known:
                ways[e["id"]]=sh.LineString([(v["lon"],v["lat"]) for v in e["geometry"]])
    out=[]
    near=sh.box(117.145,23.5,120.65,27.3)
    for line in sh.get_parts(sh.line_merge(sh.MultiLineString(list(ways.values())))):
        if line.is_closed:
            threshold=.000009 if near.intersects(line) else .00015
            if sh.Polygon(line).area < threshold:
                continue
        elif line.length<10:
            # Distant partial islands at the outer edge of the context window.
            continue
        rounded=line.simplify(.00045 if near.contains(line) else .0026,preserve_topology=True)
        out.append(list(rounded.coords))
    return json.dumps(out,separators=(",",":")).encode("ascii")


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--fetch",action="store_true")
    p.add_argument("--pbf",type=Path,default=ROOT/".cache"/"fujian.osm.pbf")
    p.add_argument("--folder",type=Path,default=ROOT/".cache"/"land")
    p.add_argument("--out",type=Path,default=ROOT/"tools"/"land_coast.json.gz")
    args=p.parse_args()
    raw=extract(args.pbf,args.folder,args.fetch)
    print("uncompressed sha256",sha256(raw).hexdigest())
    args.out.write_bytes(gzip.compress(raw,mtime=0))


if __name__=="__main__":
    main()
