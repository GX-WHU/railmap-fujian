"""Derive routing indexes from the exact offline rail geometry and departure-day evidence."""
import argparse, json
from datetime import datetime
import build_replay as br
from railway import ROOT, SRC, read, dump, dist, xy


def output(name, text):
    target = ROOT/'web'/name
    if args.check:
        if target.read_bytes()!=text.encode():
            raise ValueError('out of date: '+name)
    else:
        target.write_bytes(text.encode())


def build():
    c = br.Compiler()
    for day in br.VERSIONS:
        c.schedule(day)
    geo = json.loads((ROOT/'web/rail.js').read_text('utf8').split('=',1)[1].rstrip(';\n'))
    assert geo['edges']==c.edges
    modes = {}
    for (a,b,mode),(i,km) in c.lookup.items():
        modes.setdefault('|'.join(sorted([a,b])),{})[mode]=i
    km = [None]*len(c.edges)
    for i,d in c.lookup.values():
        km[i]=round(d,8)
    assert all(km)
    coastal={}
    coords=read(SRC/'transit-coords.json')
    for gate,chain in [('温州向','苍南 平阳 瑞安 温州南 温州北 乐清 乐清东 雁荡山 温岭 台州西 临海 三门县 宁海 奉化 宁波 庄桥 余姚北 绍兴东 绍兴北 杭州南 杭州东'),
                       ('潮汕向','饶平 潮汕 潮阳 普宁 葵潭 陆丰 汕尾 鲘门 惠东南 惠阳 深圳坪山 深圳北')]:
        p=c.net.positions[gate]
        length=0
        for n in chain.split():
            q=xy(coords[n])
            length+=dist(p,q)*1.04
            coastal[n]=[gate,round(length,8)]
            p=q
    body=dict(modes=modes,km=km,coast=coastal,ports=br.PORTS,coords=br.NEAR['coords'])
    output('daily-routes.js','const routeIndex='+dump(body)+';\n')
    evidence()


def evidence():
    proofs={}
    for n in ('additions','codes','exclusions','coverage'):
        f=SRC/f'daily-{n}.json'
        proofs[n]=read(f) if f.exists() else ([] if n=='additions' else {})
    current = SRC/'daily-platforms.json'
    matched = {}
    if current.exists():
        day = "2026-12-27"
        origin = datetime.fromisoformat(day+'T00:00:00+08:00')
        def seconds(ts):
            return None if not ts else int((datetime.fromisoformat(ts)-origin).total_seconds())
        for n,info in read(current).items():
            if info.get('next'):
                continue
            rows=[]
            for codes,departure,end,a,b,face,updated in info['rows']:
                if not (a or b) or not (a or b).startswith(day) or not face.isdigit() or not 1<=int(face)<=99:
                    continue
                rows.append([codes,''.join(departure.split()),''.join(end.split()),seconds(a),seconds(b),face,updated[:10]])
            if rows:
                matched[n]=rows
    output('daily-platforms.js','const observedPlatforms={"2026-12-27":'+dump(matched)+'};\n')
    text='const datedAdditions={"2026-12-27":'+dump(proofs.pop('additions'))+'};\n'
    output('checked-calls.js',text+'const dailyProofs='+dump(proofs)+';\n')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check',action='store_true')
    parser.add_argument('--evidence-only',action='store_true')
    args=parser.parse_args()
    evidence() if args.evidence_only else build()
