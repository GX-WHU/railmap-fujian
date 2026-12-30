"""Independently audit the supplied cross-sections against rendered geometry and stop evidence."""
import argparse
from collections import Counter, defaultdict
import csv
import json
from pathlib import Path
import re
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]


def read(name):
    return json.loads((ROOT / 'sources' / (name + '.json')).read_bytes())


def compare(name, sec, osm):
    """Require a complete bijection of track positions before checking the adjacent faces."""
    rows, plats = sec['rows'], sec['platforms']
    geo, tracks = osm['platforms'], osm['tracks']
    storage = set(sec.get('storage', {}).get('ways', []))
    tracks = [r for r in tracks if r['id'] not in storage]
    ids = [r['id'] for r in tracks]
    assert len(ids) == len(set(ids)), name
    mapped = [tuple(sorted(map(str, p['faces']))) for p in geo if p['faces']]
    shown = []
    edges = []
    for p in plats:
        touched = tuple(p['at'] - int(side < 0) for side in p['edges'])
        shown.append(tuple(sorted(rows[i].get('face', '?') for i in touched)))
        edges.append(touched)
    # A ref may contain both platform faces in either order.
    if mapped:
        assert mapped in ([g for g in seq if g in mapped] for seq in (shown, shown[::-1])), (name, mapped, shown)
    if not rows:
        return '无图'
    if not geo:
        return '缺台轮廓'
    if len(geo) != len(plats) or len(tracks) != len(rows):
        return '数量不同'
    adjacent = []
    for p in geo:
        adjacent.append(tuple(ids.index(osm['tracks'][p[side]]['id'])
                              for side in ('left', 'right') if p[side] is not None))
    reverse = [tuple(len(rows)-1-i for i in reversed(q)) for q in reversed(adjacent)]
    if edges not in (adjacent, reverse):
        # A negative gap is a conflict, even if the nearest track is obvious.
        assert name == '莆田' and geo[2]['leftGap'] < 0 and geo[2]['leftCandidate'] == 6, name
        assert edges[:2] == adjacent[:2] and edges[3:] == adjacent[3:]
        return '台边相交'
    return '邻接一致'


def report():
    layouts = (ROOT / 'web/yard-layouts.js').read_text(encoding='utf8')
    secs = json.loads(layouts.removeprefix('window.YARD_LAYOUTS=').rstrip(';\n'))
    sites, osm, boards = read('stations'), read('yard-osm')['stations'], read('platform-boards')
    source = read('yard-north') | read('yard-south')
    assert len(secs) == 97 and set(secs) == set(sites) == set(osm) == set(source)
    counts, observed, refs = Counter(), defaultdict(set), defaultdict(Counter)
    with (ROOT / 'docs/站台逐次核验.csv').open(encoding='utf-8-sig', newline='') as f:
        for row in csv.DictReader(f):
            n, face = row['车站'], row['站台或模拟通道']
            assert n in secs
            if face.isdecimal():
                assert row['依据分类'] in ('reference', 'similar')
                observed[n].add(face)
                if row['依据分类'] == 'reference':
                    refs[n][face] += 1
    assert refs['周宁'] == {'1': 6, '2': 6} and refs['松溪'] == {'1': 8, '2': 4}
    table, mismatched, missing = [], [], []
    keys = ('站台数', '股道数', '邻靠站台股道', '独立正线')
    for n, s in secs.items():
        g, r, p = osm[n], s['rows'], s['platforms']
        dims = boards.get(n, {}).get('dimensions', {})
        nums = (len(p), len(r), sum(len(q['edges']) for q in p), sum(bool(x.get('main')) for x in r))
        if r:
            assert nums[:2] == (source[n]['p'], source[n]['t']), n
            counts.update(dict(zip(keys, nums)))
        counts['道号'] += sum(bool(x.get('track')) for x in r)
        counts['未知'] += sum(bool(x.get('unknown')) for x in r)
        counts['地图台'] += len(g['platforms'])
        counts['地图股'] += len(g['tracks'])
        counts['地图号'] += sum(bool(i['faces']) for i in g['platforms'])
        counts['侧'] += sum(len(i['edges']) == 1 for i in p)
        status = compare(n, s, g)
        counts[status] += 1
        faces = {i['face'] for i in r if i.get('face')}
        counts['有号'] += len(faces)
        if s['groups']:
            group_faces = []
            for group, label in s['groups']:
                start, end = map(int, re.findall(r'\d+', label))
                group_faces.extend(map(str, range(start, end+1)))
            assert sorted(group_faces) == sorted(faces), n
        fmt = lambda seq: '、'.join(sorted(seq, key=int))
        assert s['observed'] == fmt(observed[n]) and s['missing'] == fmt(observed[n] - faces), n
        if s['missing']:
            missing.append(n + '（' + s['missing'] + '）')
        diff = [label for key, label, num in zip(keys, '台线面正', nums)
                if dims.get(key) is not None and dims[key] != num]
        if diff:
            mismatched.append(n)
        shown = '/'.join(map(str, nums)) if r else '—'
        raw = f"{len(g['platforms'])}/{len(g['tracks'])}"
        marked = sum(bool(i['faces']) for i in g['platforms'])
        table.append(f"| [{n}](../站场核验.html#{quote(n)}) | {s['status']} | {shown} | "
                     f"{raw} | {marked or '—'} | {status} | {''.join(diff) or ('—' if not dims else '无')} | {s['missing'] or '—'} |")
    assert counts['有号'] + counts['未知'] == counts['邻靠站台股道']
    assert counts['地图台'] == 114 and counts['地图股'] == 516
    c = counts
    return f"""# 福建 97 站站场复核

[逐站配线和来源](站场布局.md) · [逐站核验表](逐站站场核验.csv) · [打开离线核验页](../站场核验.html)

在 97 个客运名录站中，{97-c['无图']} 站有可绘的站场截面，{c['无图']} 站缺少可靠的位置对应。图示合计 {c['站台数']} 座实体站台，其中单面 {c['侧']} 座、双面 {c['站台数']-c['侧']} 座。{c['邻靠站台股道']} 个临轨面中，{c['有号']} 个有图示面号（含推定），{c['未知']} 个保留问号。{c['股道数']} 条场内轨道中，{c['股道数']-c['邻靠站台股道']} 条不临台，包含 {c['独立正线']} 条图示独立正线。仅 {c['道号']} 条股道有可以定位的道号。莆田另有 3 条尽头式存车线。

## 核对方法

- [地图截面](../sources/yard-osm.json)来自 2026-12-25 的福建 OSM 快照。39 站绘有站台轮廓，合计 {c['地图台']} 座，其中 {c['地图号']} 座标有面号。按同一实体的面号集合逐一匹配，允许整站反向，所有有号轮廓均可对应。未标面号的轮廓无法验证号码。
- 地图共收录 {c['地图股']} 条截面轨道。仅在站台、股道数量均可对应时，才比较每座站台两侧的相邻轨道位置，莆田先扣除存车线。{c['邻接一致']} 站邻接一致，{c['数量不同']} 站数量不同，{c['台边相交']} 站台边与轨道相交，另有 {c['缺台轮廓']} 个可绘站缺少站台轮廓。邻接一致只说明横向相邻关系吻合，不能确认正线用途、道号、咽喉接续或列车进路。
- 将[原表](../sources/platform-boards.json)中有数值的四项分别比对，{len(mismatched)} 站至少一项有差异。常见原因是统计了扩建场、预留线或仅列某一场。差异均保留，取舍见逐站配线说明。
- 逐行读取[三日站台记录](站台逐次核验.csv)，仅对比数字面号。未能定位的记录仍单列为虚线，涉及{'、'.join(missing)}。没有面号的模拟停站不参与面号比对。

## 有差异或补充的站点

- [松溪](https://mbrb.greatwuyi.com/pad/content/c19391.html)依据站长介绍采用客运 2 台 4 线口径，货场另计。[周宁](https://bkso.baidu.com/item/%E5%91%A8%E5%AE%81%E7%AB%99/19966567)仅画两台之间的 4 条现有到发线，预留 1 条另计。两站三日各有 12 条同班次对照，均使用过 1、2 面。两侧面序属于推定，未确认正线位置。
- [漳州东](https://zh.wikipedia.org/wiki/漳州东站)站线表仅能定位 1 至 3 道。资料中的“2 站台”指整座岛台，未据此填入两个旅客面号。长乐地图有两条带道号的侧线，台面未标号，未将二者强行配对。
- [莆田](../莆田站核验.html)4/5 岛台边与相邻轨道的几何重叠约 0.06 米，按站场资料保留台面。三明北鹰厦线的临台属性、建宁县北第六股的位置及用途仍需更可靠的站线图确认。蛟洋单列截面外侧 3 条侧线，未据此断定全站规模。

## 复核步骤

在项目目录运行以下命令。前两项核对构建和来源，后两项检查三版动态行及浏览器实际绘制。浏览器测试需要 Playwright 和 Chrome。若已准备固定 PBF 和地图提取依赖，还可运行 `python -B tools/yard_osm.py --check` 复查原始截面。

```text
python -B tools/yard_layouts.py --check
python -B tests/yard-source-check.py
node tests/yard-sections.cjs
node tests/yard-review.cjs
```

## 逐站结果

图示各列依次为实体台数、股道数、临轨面数、独立正线数。地图列为有轮廓的台数和截面轨道数。有号台为地图标有面号的实体台数。原表差异用“台、线、面、正”表示对应项目，“无”表示原表已列项目均相符，破折号表示没有可比资料或无待定位面号。表中站名可打开对应站场图。

| 车站 | 证据状态 | 图示台/线/面/正 | 地图台/线 | 有号台 | 地图邻接 | 原表差异 | 未定位面号 |
|---|---|---|---|---|---|---|---|
""" + '\n'.join(table) + '\n'


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true', help='Regenerate the station audit report.')
    path = ROOT / 'docs/全站复核.md'
    result = report().encode('utf8')
    if parser.parse_args().write:
        path.write_bytes(result)
    elif path.read_bytes() != result:
        raise ValueError('Audit report has changed. Review, then use --write.')
    print('97 station cross-sections, mapped platform labels and observed faces checked')
