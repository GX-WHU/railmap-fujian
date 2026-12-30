"""Audit published station calls against the exact local source rows, offline."""
from collections import Counter, defaultdict
import csv
from datetime import datetime
import gzip
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATES = ('2026-11-22','2026-12-25','2027-01-01')


def minute(value, day):
    if value is not None:
        start = datetime.fromisoformat(day+'T00:00:00+08:00')
        return int((datetime.fromisoformat(value)-start).total_seconds()/60)


def sequence(t):
    day = t['service_date']
    return [(''.join(s['station'].split()),minute(s['arrive'],day),minute(s['depart'],day))
            for s in t['stops']]


def check():
    def load(name):
        return json.loads((ROOT/name).read_bytes())
    source = load('sources/platform-crh.json')
    old = json.loads(gzip.decompress((ROOT/'sources/platform-anchors.json.gz').read_bytes()))
    trains = {}
    for date in DATES:
        for t in load(f'data/{date}/timetable.json')['trains']:
            trains[date,t['id']] = t
            if date==DATES[1]:
                old['25-'+t['id']] = (t['codes'],sequence(t))
    with (ROOT/'docs/站台逐次核验.csv').open(encoding='utf-8-sig',newline='') as file:
        rows = list(csv.DictReader(file))
    assert len(rows)==12236
    seen,used,raw = set(),set(),set()
    reasons = Counter()
    putian = {}
    first_round = defaultdict(set)
    additions = []
    for r in rows:
        date,name,tid = r['日期'],r['车站'],r['行程ID']
        t = trains[date,tid]
        i = int(r['全程站序'])-1
        s = t['stops'][i]
        assert s['in_scope'] and name==s['station']
        assert (date,tid,i) not in seen
        seen.add((date,tid,i))
        ref,idx,face = r['对照行程及零基站序'],r['站台摘录行号（从零起）'],r['站台或模拟通道']
        if name=='莆田':
            putian[date,r['车次'].split('/')[0]] = r
        if r['依据分类']=='estimate':
            assert face.startswith('模拟') and not (ref or idx or r['查询地址'])
            assert 'M 行' in r['说明'] and '未匹配到可靠站台记录' not in r['说明']
            if name=='莆田':
                text = r['说明']
                if '缺少对应面号' in text:
                    assert all(not set(t['codes']).intersection(x[0]) for x in source[name]['rows'])
                    reasons['未收录面号'] += 1
                elif '没有始终站' in text:
                    reasons['无同起讫'] += 1
                elif '超过 10 分钟' in text:
                    reasons['时差'] += 1
                else:
                    assert '沿途停站或时刻证据不足' in text
                    reasons['沿途'] += 1
            continue
        key = date,t['service_date'],ref
        raw_key = date,t['service_date'],name,idx
        assert key not in used and raw_key not in raw
        used.add(key)
        raw.add(raw_key)
        assert source[name]['url']==r['查询地址']
        labels,start,end,a,b,p,update = source[name]['rows'][int(idx)]
        assert update[:10]<='2026-12-26' and p==face
        anchor,pos = ref.rsplit('/',1)
        j = int(pos)
        codes,stops = old[anchor]
        assert set(labels).intersection(codes)
        start,end = ("".join(n.split()) for n in (start,end))
        assert (start,end,name)==(stops[0][0],stops[-1][0],stops[j][0])
        cur = sequence(t)
        diffs = []
        for stamp,x,y in zip((a,b),stops[j][1:],cur[i][1:]):
            assert (stamp is None)==(x is None)==(y is None)
            if stamp is not None:
                assert minute(stamp,stamp[:10])==x%1440
                diffs.append(abs(x-y))
        ends = (start==cur[0][0])+(end==cur[-1][0])
        assert ends>=1 and max(diffs)<=(10 if ends==2 else 5)
        if '本站最大时差' in r['说明']:
            assert r['依据分类']=='similar'
            additions.append((date,tid,anchor,name,r['说明']))
        else:
            first_round[date,tid,anchor].add(name)
    for date,tid,anchor,name,note in additions:
        if '沿途另有' in note:
            count = len(first_round[date,tid,anchor]-{name})
            assert count>=4 and f'另有 {count} 站' in note
    assert len(additions)==53
    assert reasons=={'未收录面号':18,'无同起讫':22,'时差':18,'沿途':2}
    # Pin old row identities, including paired numbers and a short service.
    targets = {'C5204':5,'K2411':2,'G752':15,'K6502':24,'T104':47,
               'T3743':94,'T1663':128,'K3295':164,'K6519':175,'T647':221,
               'K3340':269,'K2312':271,'K6523':277,'K6528':286,'K6521':288}
    for code,idx in targets.items():
        r = putian[DATES[0] if code=='C5204' else DATES[-1],code]
        assert r['依据分类']=='similar' and int(r['站台摘录行号（从零起）'])==idx
    for code in ('T1613','T1670','K3249','K6571','K9992','G60'):
        assert putian[DATES[-1],code]['依据分类']=='estimate'
    print(f'{len(rows)} calls, {len(used)} unique reference uses, {len(additions)} additional similar calls')
    print('莆田面号待核',dict(reasons))


if __name__=='__main__':
    check()
