"""Rebuild the supplementary, non-routable construction overlay from the pinned OSM file."""
import argparse
import gzip
from hashlib import sha256
from itertools import pairwise
import json
from pathlib import Path

import osmium

ROOT = Path(__file__).resolve().parents[1]
PBF_SHA256 = 'faf1e80a0602087f102efffd0a5e1bcdef719fd503d34d70419232b08a5e7366'
BAIMA = (789340651, 789340653, 789340652, 789340654)
EXCLUDED = {766486602, 991779140, 991779145, 991779146, 1456198930}


def ensure(ok, message):
    if not ok:
        raise ValueError(message)


def extract(path):
    digest = sha256()
    with path.open('rb') as f:
        for block in iter(lambda: f.read(1024 * 1024), b''):
            digest.update(block)
    ensure(digest.hexdigest() == PBF_SHA256, 'Use the pinned Fujian 2026-12-25 PBF')
    candidates, included, relations, adjacent = {}, set(), {}, {}
    rails = osmium.FileProcessor(str(path)).with_locations().with_filter(
        osmium.filter.KeyFilter('railway', 'route'))
    for entity in rails:
        if entity.is_relation() and entity.id in (8520150, 10974821):
            relations[entity.id] = (entity.tags['name'], {m.ref for m in entity.members if m.type == 'w'})
        elif entity.is_way():
            if entity.id in (239429744, 1582002437):
                adjacent[entity.id] = {n.ref for n in entity.nodes}
            kind = entity.tags.get('railway')
            if kind == 'construction' and not entity.tags.get('construction'):
                candidates[entity.id] = (dict(entity.tags), [(n.ref, round(n.lon, 6), round(n.lat, 6))
                                                          for n in entity.nodes])
            elif kind in ('rail', 'disused', 'abandoned') or (
                    kind == 'construction' and entity.tags.get('construction') == 'rail'):
                included.add(entity.id)
    ensure(len(included) == 11184, 'Base rail coverage changed')
    ids = (186945838, *BAIMA, 1555072735)
    ensure(set(candidates) == set(ids) | EXCLUDED, 'Review all untyped construction ways')
    ensure(186945838 in relations[8520150][1], 'Xiuyu is not in the Dongwu relation')
    name, members = relations[10974821]
    ensure(name == '白马港铁路支线' and members == {*BAIMA, 1582002437}, 'Baima relation changed')
    refs = {i: [r[0] for r in v] for i, (t, v) in candidates.items()}
    ensure(refs[186945838][0] in adjacent[239429744], 'Missing Xiuyu junction')
    ensure(refs[789340651][-1] == refs[789340653][0] and refs[789340653][-1] == refs[789340652][0]
           and refs[789340654][-1] in refs[789340653] and refs[789340654][0] in adjacent[1582002437],
           'Missing Baima junction')
    ensure(refs[1555072735][0] == 14148306642 and refs[1555072735][-1] == 14148409799,
           'Unexpected F2 segment')
    data = []
    for i in ids:
        tags, vertices = candidates[i]
        label = name if i in BAIMA else tags['name']
        flat = [v for _, x, y in vertices for v in (x, y)]
        data.append(dict(id=i, name=label, coords=flat))
    return data, included


def validate(data, included):
    def edges(points):
        return {tuple(sorted((tuple(a), tuple(b)))) for a, b in pairwise(points) if a != b}

    with gzip.open(ROOT / 'sources/rail-osm.json.gz') as f:
        origin = json.load(f)
    ensure(origin['sha256'] == PBF_SHA256 and {i for i, _, _ in origin['ways']} == included,
           'Base ways differ from the original extract')
    existing = set()
    for _, _, geometry in origin['ways']:
        existing.update(edges(geometry))
    for entry in data:
        coords = entry['coords']
        pieces = edges(zip(coords[::2], coords[1::2]))
        ensure(entry['id'] not in included and len(pieces) == len(coords) // 2 - 1
               and pieces.isdisjoint(existing), f"Duplicated segment in way {entry['id']}")
        existing.update(pieces)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--pbf', type=Path, default=ROOT / '.cache/fujian.osm.pbf')
    p.add_argument('--check', action='store_true')
    args = p.parse_args()
    data, included = extract(args.pbf)
    validate(data, included)
    # The main layer uses five decimals. Only the two verified shared node IDs
    # may be matched to that precision. Never snap an unrelated line by proximity.
    geo = json.loads((ROOT/'web/rail.js').read_text(encoding='utf8').split('=', 1)[1].rstrip(';\n'))
    for row in data:
        part = {186945838: 1323, 789340654: 15560}.get(row['id'])
        if part is None:
            continue
        raw = geo['parts'][part][2]
        pair = tuple(round(v,5) for v in row['coords'][:2])
        ensure(pair in zip(raw[::2],raw[1::2]), 'Shared node not found in corresponding track')
        row['coords'][:2] = pair
        row['join'] = part
    encoded = json.dumps(data, ensure_ascii=False, separators=(',', ':'))
    payload = ('window.RAIL_WORKS=' + encoded + ';\n').encode()
    out = ROOT / 'web/construction.js'
    if args.check:
        ensure(out.read_bytes() == payload, 'Regenerate web/construction.js')
    else:
        out.write_bytes(payload)
    print(len(included), 'base ways,', len(data), 'construction ways,',
          sum(len(r['coords']) // 2 for r in data), 'vertices, no duplicated edges')


if __name__ == '__main__':
    main()
