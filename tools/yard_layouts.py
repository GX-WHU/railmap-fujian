"""Compile fixed sections separately from the date-dependent timetable."""
import argparse
import csv
import io
import json
import re
from collections import Counter
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / 'sources'


def read(name):
    return json.loads((SRC / (name+'.json')).read_text(encoding='utf8'))


# Lists are in section order. Only M slots can be used for through animations.
# T slots have no reliable through assignment, even for a nearby train.
RUNS = {
    '杭深线': '福鼎 霞浦 太姥山 福安 宁德 罗源 连江 福清 涵江 仙游 惠安 泉州 晋江 漳浦 云霄 诏安',
    '甬广高速线': '福清西 泉港 泉州东 泉州南',
    '昌福线': '建宁县北 泰宁 将乐 尤溪 永泰',
    '南龙线': '延平西 三明 永安南 双洋 漳平西 雁石南',
    '合福高速线': '武夷山北 南平市 建瓯西 延平 古田北 闽清北',
    '福平线': '长乐 长乐东 长乐南',
    '赣瑞龙线': '长汀南 古田会址 冠豸山南',
    '龙漳线': '龙山镇 南靖',
    '龙龙高速线': '上杭 武平',
}
PAIRS = {n: [line, line] for line, names in RUNS.items() for n in names.split()}
for n in ('福州南', '厦门北', '莆田'):
    PAIRS[n] = ['杭深线']*2 + ['甬广高速线']*2
PAIRS.update({
    '厦门高崎': ['鹰厦线']*2,
    '三明北': ['南龙线']*2 + ['昌福线']*2 + ['鹰厦线'],
    '延平西': ['外南线','南龙线','南龙线'],
    '古田会址': ['赣瑞龙线','赣瑞龙线','龙龙高速线'],
    '冠豸山南': ['赣瑞龙线','赣瑞龙线','赣龙线'],
    '角美': ['鹰厦线', '杭深线', '杭深线', '鹰厦线'],
    '漳州': ['龙漳线', '杭深线', '杭深线', '龙漳线'],
})
# The sign of the predominant movement on the low-number side of each pair
# is derived from non-similar reference stops across all three replay days.
# It is a display convention, not a verified up/down working assignment.
LEFTWARD = set(('福州南 厦门北 长乐东 连江 闽清北 福清西 云霄 诏安 角美 龙山镇 涵江 泉州 惠安 '
                '泉州东 泉州南 漳平西 上杭 双洋 泰宁 宁德 霞浦 南平市 武夷山北 延平 永安南').split())
# Use only explicit track references or track numbers in station tables.
TRACK_NOS = {
    '古田会址': ['3','Ⅰ','Ⅱ','4','6','8'],
    '延平东': ['1','2','Ⅲ','4','5','6','7'],
    '邵武': ['1','Ⅱ','3','4','5','6','7','8','9','10','11'],
    '漳州东': ['1','2','3',None,None,None,None,None],
}
# Separate boarding edges facing each other at the boundary of the two fields.
BEFORE = {('福州南', '13')}
EXTRA_GROUPS = {'泉州': [['杭深场','1~7'],['兴泉场','8~9']], '延平西': [['外南场','1~2'],['南龙场','3~4']], '永安南': [['南龙场','1~2'],['兴泉场','3~4']]}
PARTIAL = set(('漳州 漳浦 连江 罗源 长汀南 冠豸山南 仙游 云霄 诏安 邵武 来舟 厦门高崎 '
               '周宁 松溪 建宁县北 三明北 霞浦').split())
INFERRED = set('福清 永泰 晋江 长乐 长乐东 上杭 雁石南 清流 宁化 周宁 松溪 屏南 太姥山 将乐 霞浦 福安 明溪 建瓯东 永春 德化 南平市'.split())
HISTORIC = set('邵武 三元区 厦门高崎 漳平 漳州东 安溪 长汀 古田 光泽 来舟 闽清 麦园 顺昌 沙县 永安'.split())


def compile_section(n, layout):
    """S is a side with one track, I an island with two, M/T a track only.
    at counts the number of physical tracks preceding the platform.
    Edges -1 and +1 border the preceding and following tracks respectively."""
    rows, platforms, labels = [], [], []
    for token in layout.split():
        if token in ('T','M'):
            rows.append({'main': token=='M'})
            labels.append('正线' if token=='M' else '无台线')
            continue
        assert re.fullmatch(r'[SUD](?:\d+|\?)|I(?:\d+|\?),(?:\d+|\?)',token), (n,token)
        numbers = token[1:].split(',')
        island = len(numbers)==2
        before = token[0]=='U' or (token[0]=='S' and (not platforms or (n, numbers[0]) in BEFORE))
        at = len(rows) + (0 if before else 1)
        edges = [-1,1] if island else [1 if before else -1]
        platforms.append({'at':at,'edges':edges})
        labels.append(('岛 ' if island else '侧 ')+'/'.join(numbers))
        rows.extend({'face':f} if f!='?' else {'unknown':True} for f in numbers)
    mains = [r for r in rows if r.get('main')]
    lines = PAIRS.get(n,[])
    if len(lines)==len(mains):
        for i,(line,r) in enumerate(zip(lines,mains)):
            if lines.count(line)==2:
                first=-1 if n in LEFTWARD else 1
                r.update(via=line,dir=first if lines.index(line)==i else -first)
    if n in TRACK_NOS:
        for r,num in zip(rows,TRACK_NOS[n],strict=True):
            if num:
                r['track']=num
    faces = [r['face'] for r in rows if 'face' in r]
    assert len(faces)==len(set(faces)), (n,faces)
    counts = Counter(p['at'] for p in platforms)
    for p in platforms:
        if counts[p['at']]>1:
            assert len(p['edges'])==1 and counts[p['at']]==2,(n,p)
            p['paired']=True
    adj = [p['at']-(edge<0) for p in platforms for edge in p['edges']]
    assert sorted(adj)==[i for i,r in enumerate(rows) if 'face' in r or 'unknown' in r], n
    return rows, platforms, ' · '.join(labels), faces


def references(info, loc):
    labels={'china-emu.cn':'中国动车组','wikipedia.org':'车站条目','baidu.com':'百度百科',
            'openstreetmap.org':'轨道地图','fjdaily.com':'福建日报','mbrb.greatwuyi.com':'闽北日报'}
    links,hosts = [],set()
    for link in [info.get('url'),*(info.get('urls') or [])]:
        if not link or link in [pair[1] for pair in links]:
            continue
        assert link.startswith(('https://','http://')),link
        host=urlsplit(link).hostname
        label=next((v for k,v in labels.items() if host.endswith(k)),host.removeprefix('www.'))
        label={'content_31184995.htm':'两场建设资料','content_11591115.htm':'向莆接轨资料',
               'content_12851138_all.htm':'港口支线资料'}.get(urlsplit(link).path.split('/')[-1],label)
        links.append([label,link])
        hosts.add(label)
    if '轨道地图' not in hosts:
        links.append(['轨道地图', f"https://www.openstreetmap.org/#map=17/{loc['lat']}/{loc['lon']}"])
    return links


def build(check):
    def emit(dest, content, encoding='utf8'):
        buf=content.encode(encoding)
        path=ROOT/dest
        if check:
            if path.read_bytes()!=buf:
                raise ValueError(f'Out of date: {path}')
        else:
            path.write_bytes(buf)
    stations=read('stations')
    osm=read('yard-osm')['stations']
    old=read('platform-boards')
    south,north=read('yard-south'),read('yard-north')
    assert set(south).isdisjoint(north)
    records={**south,**north}
    assert set(stations)==set(records)==set(osm) and len(records)==97
    observed={n:set() for n in stations}
    with (ROOT/'docs/站台逐次核验.csv').open(encoding='utf-8-sig',newline='') as visits:
        for row in csv.DictReader(visits):
            f=row['站台或模拟通道']
            if f.isnumeric():
                observed[row['车站']].add(f)
    output={}
    buf=io.StringIO(newline='')
    tab=csv.writer(buf)
    tab.writerow(['车站','设区市','状态','资料台数','资料线数','图示台数','图示线数','图示站台面数',
        '不临台股道','其中独立正线','站场顺序（图上至下）','有依据的股道编号（图上至下）','三日有记录面号','未定位面号','地图截面站台数','地图截面轨道数',
        '原表站台数','原表股道数','说明','资料链接'])
    report=[]
    for n,loc in stations.items():
        info=records[n]
        geo=osm[n]
        p,t=info.get('p'),info.get('t')
        layout=info.get('layout') or ''
        note=info['note']
        rows,plats,descr,faces=compile_section(n,layout)
        missing=observed[n]-set(faces)
        fmt=lambda s:'、'.join(sorted(s,key=int))
        if rows:
            assert p==len(plats) and t==len(rows),(n,p,t,len(plats),len(rows))
            if n in PARTIAL or missing or '?' in layout or info.get('totalT'):
                state='局部参考'
            elif n in INFERRED or '推定' in note or '推测' in note:
                state='位置推定'
            else:
                state='配线参考'
        else:
            state='仅有规模' if p and t else '位置待核'
        status=f'{p} 台 {t} 线 · {state}' if p and t else state
        if n in HISTORIC:
            status='旧场 · '+status
        if missing:
            note+=' '+fmt(missing)+' 号面有时刻记录，位置待核，另列虚线。'
        if not rows:
            note+=' 缺少可靠的站台与轨道对应关系。'
        urls=references(info,loc)
        dims=old.get(n,{}).get('dimensions',{})
        groups = EXTRA_GROUPS.get(n,old.get(n,{}).get('groups',[]))
        output[n]=dict(summary=status,status=state,rows=rows,platforms=plats,description=descr,note=note,urls=urls,
                       city=loc['city'],groups=groups,old=[dims.get('站台数'),dims.get('股道数')],
                       cross=[len(geo['platforms']),len(geo['tracks'])],observed=fmt(observed[n]),missing=fmt(missing))
        if 'storage' in info:
            depot=info['storage']
            cut=depot['after']
            yard=geo['tracks'][cut:cut+len(depot['ways'])]
            assert [q['id'] for q in yard]==depot['ways'] and all(q['service']=='yard' for q in yard)
            assert len(rows)+len(yard)==len(geo['tracks']) and not any(b['at']==cut for b in plats)
            assert depot['buffer']=='left' and 0<cut<len(rows)
            for key in ('storage','ends','passengerLines','freightLines'):
                output[n][key]=info[key]
        pc=len(plats)
        fc=sum(len(i['edges']) for i in plats)
        tc=len(rows)
        mc=sum(r.get('main',False) for r in rows)
        tab.writerow([n,loc['city'],state,p,info.get('totalT',t),pc if rows else '',tc if rows else '',fc if rows else '',tc-fc if rows else '',mc if rows else '',
            descr,'、'.join(num or '—' for num in TRACK_NOS.get(n,[])),fmt(observed[n]),fmt(missing),len(geo['platforms']),len(geo['tracks']),dims.get('站台数'),dims.get('股道数'),note,
            ' '.join(u for label,u in urls)])
        links=' · '.join(f'[{label}]({url})' for label,url in urls)
        report.append(f"| {n} | {status.replace(' · ', ' ')} | {descr or '—'} | {note} {links} |")
    emit('web/yard-layouts.js','window.YARD_LAYOUTS='+json.dumps(output,ensure_ascii=False,separators=(',',':'))+';\n')
    emit('docs/逐站站场核验.csv',buf.getvalue(),'utf-8-sig')
    counts=Counter(s['status'] for s in output.values())
    coverage='，'.join(f'{k} {v} 站' for k,v in sorted(counts.items()))
    print(coverage)
    emit('docs/站场布局.md',(ROOT/'tools/yard_intro.md').read_text(encoding='utf8').replace('{coverage}',coverage).rstrip()+'\n'+'\n'.join(report)+'\n')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    build(parser.parse_args().check)
