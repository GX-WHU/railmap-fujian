"""Rebuild freight corridors from the Fujian OSM network. No online requests."""
import argparse
from collections import defaultdict
from itertools import pairwise
import sys

sys.dont_write_bytecode = True
from railway import ROOT, Network, closest, dist, lonlat, dump

OUTPUT = ROOT / "web/freight-geo.js"
EAST = "杏林 前场 东孚 角美 漳州东 长泰 华安 漳平"
ROUTES = [
    ("fj_west", "鹰厦线 · 厦门至漳平", EAST, "鹰厦线"),
    ("fj_qian", "鹰厦线 · 前场至漳平", EAST.split(" ", 1)[1], "鹰厦线"),
    ("fj_north", "鹰厦线 · 赣闽省界至漳平", "鹰潭向 光泽 邵武 顺昌 来舟 三明东 三元区 永安 漳平", "鹰厦线"),
    ("fj_putian", "东吴支线", "莆田东 月塘 东埔 东吴", "东吴支线"),
    ("fj_luoyu", "东吴支线 · 罗屿支线", "莆田东 月塘 罗屿", "东吴支线 罗屿支线"),
    ("fj_port", "海沧支线", "海沧 白礁 东孚", "海沧支线 鹰厦线"),
    ("fj_fuzhou", "江阴港支线 · 福州联络线", "江阴港 渔溪 福清 福州南 福州东", "江阴港支线 杭深线 福州联络线 福马线"),
    ("fj_heng", "峰福线 · 外南线 · 鹰厦线", "横峰向 武夷山 建阳 建瓯 三明东 三元区 永安 漳平", "峰福线 横南联络线 外南线 外洋联络线 鹰厦线"),
]


def terminal(net, site, lines):
    """Split terminal sections at their nearest rail point, never across tracks."""
    pin = net.positions[site]
    matches = {}
    for _, line, kind, _, chunk in net.parts[1:]:
        if kind >= 5 or line not in lines:
            continue
        d, along, q = closest(pin, chunk)
        if d > .25:
            continue
        matches[q] = d
        if q in net.adj:
            continue
        walked = 0
        for i, (a, b) in enumerate(pairwise(chunk)):
            walked += dist(a, b)
            if walked < along:
                continue
            for half in (chunk[:i+1] + [q], [q] + chunk[i+1:]):
                points = list(dict.fromkeys(half))
                length = sum(dist(a, b) for a, b in pairwise(points))
                if not length:
                    continue
                idx = len(net.parts)
                net.parts.append((0, line, kind, length, points))
                net.adj[points[0]].append((points[-1], idx, length))
                net.adj[points[-1]].append((points[0], -idx, length))
            break
    if not matches:
        raise ValueError(("No adjacent corridor", site))
    net.snap[site] = list(matches.items())


def extract(net, original, sites, lines):
    net.paths.cache_clear()
    net.adj = defaultdict(list)
    for node, edges in original.items():
        for other, idx, cost in edges:
            name = net.parts[abs(idx)][1]
            if name in lines or not name:
                net.adj[node].append((other, idx, cost))
    count = len(net.parts)
    terminal(net, sites[0], {lines[0]})
    terminal(net, sites[-1], {lines[-1]})
    path = net.path(sites[0], sites[-1], "classic")
    seen = iter(net.parts[abs(i)][1] for i in path)
    if not all(line in seen for line in lines):
        raise ValueError(("Missing section", sites, net.summary(path)))
    points = []
    for idx in path:
        section = net.parts[abs(idx)][4]
        if idx < 0:
            section = section[::-1]
        if points and points[-1] != section[0]:
            raise ValueError(("Track break", idx))
        points.extend(section[1:] if points else section)
    del net.parts[count:]
    return points


def build():
    net = Network()
    original = net.adj
    paths, anchors = {}, {}
    for key, label, names, corridor in ROUTES:
        sites = names.split()
        lines = corridor.split()
        points = extract(net, original, sites, lines)
        for a, b, c in zip(points, points[1:], points[2:]):
            if dist(a, c)**2 < dist(a, b)**2 + dist(b, c)**2:
                raise ValueError(("Direction reversed at turnout", key, b))
        stops = []
        for name in sites:
            offset, at, p = closest(net.positions[name], points)
            anchor = lonlat(p)
            if offset > .16 or anchor != anchors.setdefault(name, anchor):
                raise ValueError(("Station does not match corridor", name, anchor))
            stops.append(dict(name=name, km=round(at, 3)))
        km = round(sum(dist(a, b) for a, b in pairwise(points)), 3)
        if not (stops[0]["km"] == 0 and stops[-1]["km"] == km
                and all(a["km"] < b["km"] for a, b in pairwise(stops))):
            raise ValueError(("Station sequence", key, stops))
        coordinates = [lonlat(p) for p in points]
        if any(a == b for a, b in pairwise(coordinates)):
            raise ValueError(("Collapsed segment", key))
        paths[key] = {"name": label, "from": sites[0], "to": sites[-1], "via": sites[1:-1],
                      "stops": stops, "km": km, "lines": lines, "points": coordinates}
    return dict(stations=anchors, paths=paths, credit="© OpenStreetMap contributors · ODbL 1.0",
                source="sources/rail-osm.json.gz", crs="WGS84")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    data = build()
    script = "window.FREIGHT_GEO=" + dump(data) + ";\n"
    if parser.parse_args().check:
        if OUTPUT.read_text("utf-8") != script:
            raise ValueError("Freight geometry changed")
    else:
        OUTPUT.write_text(script, encoding="utf-8", newline="\n")
    print({k: v["km"] for k, v in data["paths"].items()})
