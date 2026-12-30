"""Check OSM way identities and node connectivity independently from the route builder."""
import argparse
from collections import Counter, defaultdict
import gzip
from hashlib import sha256
import json
from pathlib import Path

import osmium

ROOT = Path(__file__).resolve().parents[1]
PIN = 'faf1e80a0602087f102efffd0a5e1bcdef719fd503d34d70419232b08a5e7366'


def check(path):
    with gzip.open(ROOT/'sources/rail-osm.json.gz') as f:
        data = json.load(f)
    with path.open('rb') as f:
        digest = sha256()
        for block in iter(lambda: f.read(1024*1024), b''):
            digest.update(block)
    assert digest.hexdigest() == data['sha256'] == PIN
    source = {i: (tags, pts) for i, tags, pts in data['ways']}
    assert len(data['ways']) == len(source) == 11184
    geo = json.loads((ROOT/'web/rail.js').read_text(encoding='utf8').split('=', 1)[1].rstrip(';\n'))
    vertices = {(x, y) for kind, name, coords in geo['parts'][1:] for x, y in zip(coords[::2], coords[1::2])}
    shared, coords = defaultdict(set), {}
    way_nodes, named = {}, {}
    counts = Counter()
    pbf = osmium.FileProcessor(str(path)).with_locations().with_filter(osmium.filter.KeyFilter('railway'))
    for obj in pbf:
        if not obj.is_way():
            continue
        kind = obj.tags.get('railway')
        if kind not in ('rail', 'disused', 'abandoned') and not (
                kind == 'construction' and obj.tags.get('construction') == 'rail'):
            continue
        wid = obj.id
        counts[kind] += 1
        tags, pts = source.pop(wid)
        assert tags == dict(obj.tags) and len(obj.nodes) == len(pts), wid
        ids = set()
        for node, raw in zip(obj.nodes, pts):
            key = round(node.lon, 6), round(node.lat, 6)
            assert list(key) == raw, (wid, node.ref, 'PBF geometry differs')
            assert (round(raw[0], 5), round(raw[1], 5)) in vertices, (wid, node.ref, 'Unrendered vertex')
            if key in coords:
                old_id, old_way = coords[key]
                # A few consecutive vertices on the same way round to a common position.
                assert old_id == node.ref or old_way == wid, (old_id, node.ref, 'Spurious junction')
            coords[key] = node.ref, wid
            ids.add(node.ref)
        name = tags.get('name', '')
        if kind != 'rail' or '废弃' in name or '铁路公园' in name:
            continue
        way_nodes[wid] = ids
        for node_id in ids:
            shared[node_id].add(wid)
        if name and not tags.get('service'):
            named[wid] = name
    assert not source, ('Missing from PBF', list(source)[:10])
    assert counts == dict(rail=10577, disused=346, abandoned=179, construction=82)
    # Flood by shared node IDs only. Do not join neighbouring tracks by distance.
    remaining = set(way_nodes)
    components = []
    while remaining:
        todo = [remaining.pop()]
        component = set()
        while todo:
            way = todo.pop()
            component.add(way)
            for ref in way_nodes[way]:
                for other in shared[ref]:
                    if other in remaining:
                        remaining.remove(other)
                        todo.append(other)
        components.append(component)
    national = max(components, key=len)
    coast = next(c for c in components if 1433966619 in c)
    assert national.isdisjoint(coast)
    for way, name in named.items():
        assert way in (coast if name == '滨海快线' else national), (way, name, 'Isolated named line')
    print('OSM ways:', dict(counts), 'rendered original positions:', len({(round(x, 5), round(y, 5)) for x, y in coords}))
    print('National connected ways:', len(national), 'Binhai:', len(coast),
          'other components:', len(components)-2, 'named non-service ways:', len(named))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--pbf', type=Path, default=ROOT/'.cache/fujian.osm.pbf')
    check(parser.parse_args().pbf)
