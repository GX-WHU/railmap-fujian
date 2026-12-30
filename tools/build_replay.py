"""Create local file:// packs. Use --check to validate without rewriting."""
from railway import Network, SRC, ROOT, GATES, dump, xy, lonlat, read, dist
from collections import Counter, defaultdict
from datetime import datetime
from itertools import pairwise
from pathlib import Path
import argparse, io, csv, re

NEAR=read(SRC/'neighbors.json')
PINYIN={n:py for n,_,py,_ in read(SRC/'stations-extra.json')['station_name']}
SHORT=dict(zip('长乐南 邵武 三元区 厦门高崎 漳平 漳州东 安溪 长汀 古田 光泽 建宁南 蛟洋 来舟 闽清 麦园 顺昌 沙县 永安'.split(),
               'cln sw syq xmgq zp zzd ax ct gt gz jnn jy lz mq my sc sx ya'.split(),strict=True))
VERSIONS=['2026-11-22','2026-12-25','2027-01-01']
PORTS={
 '温州向':'苍南 平阳 瑞安 温州南 宁波',
 '潮汕向':'饶平 潮汕 汕头 潮安 惠阳 深圳北',
 '南昌向':'南丰 南城 抚州 南昌 南昌西 九江 丰城',
 '上饶向':'上饶 五府山 黄山北 婺源 德兴 玉山南 金华 义乌 江山 弋阳',
 '横峰向':'鹰潭','兴国向':'石城东 宁都','庆元向':'庆元','梅州向':'惠州',
 '瑞金向':'瑞金 于都 赣州 吉安',
}
def gateway(outside,inside,code):
    if inside=='武夷山':return '横峰向'
    if outside=='杭州东':return '温州向' if inside=='厦门北' else '上饶向'
    if outside=='吉安' and inside=='厦门北':return '兴国向'
    if outside=='南昌' and inside=='冠豸山南':return '瑞金向'
    for g,names in PORTS.items():
        if outside in names.split():return g
    raise ValueError(('unknown gateway',outside,inside,code))

def select_mode(a,b,minutes,stops,code,day):
    names={a,b}
    if names.intersection({'武夷山','建阳','建瓯','延平东','横峰向'}):return 'classic'
    if names.intersection({'平潭','长乐','长乐东'}) or ('平潭' in stops and names=={'福州','福州南'}):return 'pingtan'
    if names.intersection({'福清西','泉港','泉州东','泉州南'}):return 'express'
    if names.intersection({'泉州','晋江','仙游','惠安','涵江','福清','角美','三明北','永泰','尤溪','南昌向','建宁县北'}):return 'regular'
    if '上饶向' in names or names.issubset({'福州','闽清北','古田北','延平','建瓯西','南平市','武夷山北'}):return 'express'
    if names=={'福州南','莆田'}:return 'express' if minutes<=27 else 'regular'
    if names=={'福州','莆田'}:return 'express' if minutes<=39 else 'regular'
    if names=={'莆田','厦门北'}:return 'express' if minutes<=42 else 'regular'
    if names=={'厦门北','漳州'} and minutes>18:return 'regular'
    if '温州向' in names:return 'regular'
    if any(n in stops for n in ['福清西','泉港','泉州东','泉州南']):return 'express'
    if any(n in stops for n in ['泉州','晋江','仙游','惠安','涵江','福清']):return 'regular'
    fast=code[0]=='G' or day>'2026-12-27' and code[0]=='T'
    return 'express' if fast else 'regular'

class Compiler:
    def __init__(self):
        self.net=Network()
        self.edges=[]
        self.lookup={}
        self.review=[]
        self.paths={}
        # Reference platforms distinguish adjacent main lines, never allocate from simulations.
        self.platform={}
        with (ROOT/'docs/站台逐次核验.csv').open(encoding='utf-8-sig') as f:
            for r in csv.DictReader(f):
                if r['依据分类']=='reference' and r['车站'] in ('厦门北','福州南'):
                    self.platform[r['日期'],r['行程ID'],int(r['全程站序'])-1]=int(r['站台或模拟通道'])

    def route(self,a,b,mode):
        key=(a,b,mode)
        if key in self.lookup:return self.lookup[key]
        if (b,a,mode) in self.lookup:return self.lookup[b,a,mode]
        net=self.net
        # The Yongpu–Hangshen connection runs through the old Putian yard.
        # Route via the same station anchor as a calling train, without adding
        # a timed stop. A ~0.16 m shorter alternative is tagged as port freight.
        points=[a,b]
        if {a,b} in ({'三明北','厦门北'},{'永泰','仙游'},{'永泰','惠安'}):
            points.insert(1,'莆田')
        if {a,b}=={'兴国向','厦门北'}:points.insert(1,'龙岩')
        path=[i for x,y in pairwise(points) for i in net.path(x,y,mode)]
        assert path,(a,b,mode)
        total=sum(net.parts[abs(i)][3] for i in path)
        lines=[n for n,d in net.summary(path) if d>=.45]
        if not lines:lines=['站场联络线']
        ids=tuple(path)
        if ids not in self.paths:
            self.paths[ids]=len(self.edges)
            self.edges.append(dict(a=a,b=b,line=lines,parts=path,km=round(total,3)))
        idx=self.paths[ids]
        edge=self.edges[idx]
        assert {edge['a'],edge['b']}=={a,b}
        self.lookup[key]=(idx,total)
        return idx,total

    def transit(self,t,stops,day):
        # Both timetable anchors are outside the map. Split the interval only
        # once, along the mapped Hangshen corridor plus the two external legs.
        i=t['transit_index']
        origin,_,depart,_=stops[i]
        dest,arrive,_,_=stops[i+1]
        assert not any(r[0] in self.net.passenger or r[3] for r in stops)
        north="苍南 平阳 瑞安 温州南 温州北 乐清 乐清东 雁荡山 温岭 台州西 临海 三门县 宁海 奉化 宁波 庄桥 余姚北 绍兴东 绍兴北 杭州南 杭州东".split()
        south="饶平 潮汕 潮阳 普宁 葵潭 陆丰 汕尾 鲘门 惠东南 惠阳 深圳坪山 深圳北".split()
        coords=read(SRC/'transit-coords.json')
        def external(n):
            chain,gate=(north,'温州向') if n in north else (south,'潮汕向')
            p=[self.net.positions[gate]]+[xy(coords[q]) for q in chain[:chain.index(n)+1]]
            # A small allowance for curvature between successive station coordinates.
            return gate,1.04*sum(dist(x,y) for x,y in pairwise(p))
        a,pre=external(origin)
        b,post=external(dest)
        assert a!=b and arrive>depart
        idx,km=self.route(a,b,'regular')
        assert self.edges[idx]['line']==['杭深线']
        rate=(arrive-depart)/(pre+km+post)
        start=depart+round(pre*rate)
        end=arrive-round(post*rate)
        assert depart<start<end<arrive and 3600/rate<250
        if start>=86400 or end<=0:return None
        code='/'.join(t['codes'])
        self.review.append([day,t['id'],code,a,b,start,end,round(km,2),round(3600*km/(end-start),1),'杭深线',idx])
        return dict(id=t['id'],codes=t['codes'],day=t['service_date'],src=t['source'],stops=stops,
                    paths=[[[a,start,start,idx],[b,end,end]]],transit=[origin,dest],**{'pass':code})

    def train(self,t,day,extra):
        z=datetime.fromisoformat(day+'T00:00+08:00')
        seconds=lambda x:int((datetime.fromisoformat(x)-z).total_seconds()) if x else None
        stops=[[s['station'],seconds(s['arrive']),seconds(s['depart']),int(s['in_scope'])] for s in t['stops']]
        if 'transit_index' in t:return self.transit(t,stops,day)
        sn=[x[0] for x in stops]
        code=t['codes'][0]
        for order,label in self.codes.get(t['id'],{}).items():
            idx=int(order)-1
            assert 0<=idx<len(stops)-1 and label in t['codes'],(t['id'],idx,label)
            stops[idx].append(label)
        # Preserve complete cross-province itineraries, but only animate the Fujian section.
        ids=[i for i,n in enumerate(sn) if n in self.net.passenger]
        assert ids==list(range(ids[0],ids[-1]+1)),(code,sn)
        p=[[n,a if a!=None else b,b if b!=None else a] for n,a,b,*_ in stops[ids[0]:ids[-1]+1]]
        head=ids[0]>0
        tail=ids[-1]<len(stops)-1
        if head:
            neighbor,_,d,*_=stops[ids[0]-1]
            p.insert(0,[gateway(neighbor,p[0][0],code),d,d])
        if tail:
            neighbor,d,*_=stops[ids[-1]+1]
            p.append([gateway(neighbor,p[-1][0],code),d,d])
        assert len(p)>1
        review=[]
        for k,(left,right) in enumerate(pairwise(p)):
            a,b=left[0],right[0]
            minutes=(right[1]-left[2])/60
            mode=select_mode(a,b,minutes,sn,code,day)
            local={a,b}
            pos=ids[0]-int(head)+k
            if local=={'福州南','福州'} and mode!='pingtan':
                j=pos+int(b=='福州南')
                ref=self.platform.get((day,t['id'],j))
                if j==0 or j==len(sn)-1:
                    high=code[0]=='G' or day>'2026-12-27' and code[0]=='T'
                else:
                    q=j-1 if a=='福州南' else j+1
                    m=(stops[max(j,q)][1]-stops[min(j,q)][2])/60
                    high=select_mode('福州南',sn[q],m,sn,code,day)=='express'
                if (ref>12 if ref else high):mode='express-fz'
            if '厦门北' in local:
                ref=self.platform.get((day,t['id'],pos+int(b=='厦门北')))
                if local.intersection({'漳州','潮汕向','漳浦','云霄','诏安'}) and ref:
                    mode='express' if ref>10 else 'regular'
                elif mode=='express' and local.intersection({'泉州南','泉州东','泉港','莆田','福州','福州南'}) and (
                    ref<=10 if ref else '厦门' in sn):
                    mode='express-xm'
            idx,km=self.route(a,b,mode)
            left.append(idx)
            entrance=k==0 and head
            if entrance or k==len(p)-2 and tail:
                gate=a if entrance else b
                out=sn[ids[0]-1] if entrance else sn[ids[-1]+1]
                remote=xy(NEAR['coords'][out])
                rest=1.18*dist(self.net.positions[gate],remote)
                # Split scheduled travel time by approximate rail distance on either side.
                elapsed=max(1,round(60*minutes*km/(km+rest)))
                if entrance:left[1]=left[2]=right[1]-elapsed
                else:right[1]=right[2]=left[2]+elapsed
            assert left[2]<right[1],(code,left,right)
            speed=km*3600/(right[1]-left[2])
            if speed>=355:raise ValueError(('route speed',code,a,b,km,speed))
            names=self.edges[idx]['line']
            if self.edges[idx]['a']!=a:names=names[::-1]
            review.append([day,t['id'],'/'.join(t['codes']),a,b,left[2],right[1],round(km,2),round(speed,1),' / '.join(names),idx])
        if extra and (p[0][1]>=86400 or p[-1][2]<0):return None
        self.review.extend(review)
        r=dict(id=t['id'],codes=t['codes'],day=t['service_date'],src=t['source'],stops=stops,paths=[p])
        if extra:r['pass']='/'.join(t['codes'])
        return r

    def schedule(self,day):
        folder=ROOT/'data'/day
        data=read(folder/'timetable.json')
        raw=data['trains']
        self.codes=read(folder/'codes.json') if (folder/'codes.json').is_file() else {}
        trains=[self.train(t,day,False) for t in raw]
        extra=[r for t in read(folder/'boundary.json') if (r:=self.train(t,day,True))]
        transit=[r for t in read(folder/'transit.json') if (r:=self.train(t,day,True))]
        print('coastal transit',day,[(t['pass'],t['day'],t['paths'][0][0][1],t['paths'][0][1][1]) for t in transit])
        extra+=transit
        trains+=extra
        assert len({tr['id'] for tr in trains})==len(trains)
        counts=Counter(s[0] for t in trains for s in t['stops'] if s[3])
        assert all(counts[n]==(v or 0) for n,v in data['station_counts'].items())
        events=Counter('到' if k==1 else '发' for t in trains for s in t['stops'] if s[3] for k in (1,2) if s[k]!=None and 0<=s[k]<86400)
        print(day,len(raw),sum(counts.values()),len(counts),events,'boundary', [t['pass'] for t in extra])
        pending=[]
        for row in read(SRC/'timetable-disputes.json')['omitted_panorama'][day]:
            if row['codes'][0]=='D6476':reason='与 D9188 全程时刻重合，已按 D9188 计入'
            else:reason='各来源的开行日期存在分歧，未计入回放'
            pending.append({'code':'/'.join(row['codes']),'from':row['stops'][0][0],'to':row['stops'][-1][0],'reason':reason})
        return dict(date=day,counts={n:counts[n] for n in self.net.sites},asof=data['as_of'],notice=data['notice'],sources=data['sources'],trains=trains,through=len(extra),transit=len(transit),pending=pending)

    def geography(self):
        net=self.net
        records={}
        nodes={k:lonlat(v) for k,v in net.positions.items()}
        csv_rows=[['名称','类别','设区市（客站）','电报码','经度','纬度','附近轨道（非接轨证明）','OSM ID']]
        for n,v in net.sites.items():
            cat={'station':'铁路站点','halt':'乘降点','junction':'线路所','yard':'站场'}.get(v.get('kind'),'客运名录')
            if n=='沙县':cat='旧站'
            if n=='浮宫':cat='在建线站点'
            if n=='安溪':cat='旧线站点'
            if v.get('kind')=='historical':cat='旧站 · '+v['status']
            if v.get('kind')=='metro':cat='滨海快线 · '+v['status']
            if v.get('kind')=='station' and v.get('status'):cat=v['status']
            lines=net.near[n] if v.get('kind')!='metro' else ['滨海快线']
            if cat.startswith('旧'):lines=[]
            if n=='浮宫':lines=['漳州港尾线']
            if n in ('诏安南','东山县'):lines=['漳汕高铁（在建）']
            if n in ('柘荣','福鼎西','福安南'):lines=['温福高铁（在建）']
            if n=='丹阳（物流中心）':lines=['福州港口后方铁路']
            records[n]=[v.get('city',''),v.get('code',''),NEAR['pinyin'].get(n,(PINYIN.get(n,'')+' '+SHORT.get(n,'')).strip()),cat,lines,v.get('osm'),v.get('source','')]
            csv_rows.append([n,cat,v.get('city',''),v.get('code',''),*nodes[n],' / '.join(lines),v.get('osm','')])
        parts=[None]
        for way,name,kind,km,ps in net.parts[1:]:
            parts.append([kind,name,[round(v,5) for p in ps for v in lonlat(p)]])
        return dict(sites=records,nodes=nodes,parts=parts,edges=self.edges),csv_rows

def make(check=False):
    c=Compiler()
    def write(f,s):
        if check:
            if (ROOT/f).read_bytes()!=s.encode('utf-8'):raise ValueError('outdated '+f)
        else:(ROOT/f).write_bytes(s.encode('utf-8'))
    def table(f,rows):
        buf=io.StringIO()
        csv.writer(buf).writerows(rows)
        write(f,'\ufeff'+buf.getvalue())
    for day in VERSIONS:
        schedule=c.schedule(day)
        write('web/data-'+day+'.js','window.RAIL='+dump(schedule)+';\n')
    geo,stations=c.geography()
    write('web/rail.js','window.GEO='+dump(geo)+';\n')
    table('docs/站点索引.csv',stations)
    table('docs/走线复核.csv',[['日期','行程ID','车次','区间起点','区间终点','起点秒','终点秒','参考公里','估算均速','推算线路','路径索引']]+c.review)
    print('sites',len(stations)-1,'paths',len(c.edges),'legs',len(c.review))
    print('peak',sorted(c.review,key=lambda r:-r[8])[:4])

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--check',action='store_true')
    make(p.parse_args().check)


