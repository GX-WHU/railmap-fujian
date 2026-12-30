"""Assemble OSM track topology and match physical rail sites. Units are km."""
from pathlib import Path
from collections import Counter, defaultdict
from functools import lru_cache
from heapq import heappop, heappush
from itertools import pairwise
import json, gzip, math
ROOT=Path(__file__).resolve().parents[1]
SRC=ROOT/'sources'
read=lambda f:json.loads(Path(f).read_bytes())
def dump(obj):
    return json.dumps(obj,ensure_ascii=False,separators=(',',':'))
def xy(p):
    return ((p[0]-118)*100,(p[1]-26)*111.2)
def lonlat(p):
    return [round(p[0]/100+118,6),round(p[1]/111.2+26,6)]
dist=math.dist
OSM=json.load(gzip.open(SRC/'rail-osm.json.gz'))
assert OSM['sha256']=='faf1e80a0602087f102efffd0a5e1bcdef719fd503d34d70419232b08a5e7366'
GATES={
 '温州向':('杭深线',[120.273,27.451]), '潮汕向':('杭深线',[117.027,23.754]),
 '上饶向':('合福高速线',[118.036,28.062]), '南昌向':('昌福线',[116.776,27.035]),
 '瑞金向':('赣瑞龙线',[116.136,25.876]), '兴国向':('兴泉线',[116.4,26.3]),
 '庆元向':('衢宁线',[118.944,27.611]),'梅州向':('漳龙线',[116.62,24.635]),
 '横峰向':('峰福线',[117.813,27.955]), '鹰潭向':('鹰厦线',[117.08,27.716]),
 '赣州向':('赣龙线',[116.138,25.877])
}
SLOW={'峰福线','鹰厦线','赣龙线','漳龙线','外南线','永嘉线','漳泉线','天湖山线','雪肖线'}
HSL={'合福高速线','甬广高速线','龙龙高速线'}
FAST={'杭深线','昌福线','南龙线','龙漳线','赣瑞龙线','福平线','永莆线'}
def style(t):
    name=t.get('name','')
    if t['railway']=='construction':return 6
    if t['railway']!='rail' or '废弃' in name or '铁路公园' in name:return 7
    if t.get('service') in ('yard','spur','siding'):return 5
    if name in HSL:return 0
    if name in FAST:return 1
    if name in SLOW:return 3
    if '疏解' in name or '联络' in name or t.get('service'):return 4
    return 2
def closest(p,points):
    """Perpendicular projection onto a polyline, with exact endpoint identity."""
    best=(float('inf'),0,None)
    total=0.
    for a,b in pairwise(points):
        x,y=b[0]-a[0],b[1]-a[1]
        length=dist(a,b)
        if not length:continue
        ratio=((p[0]-a[0])*x+(p[1]-a[1])*y)/(x*x+y*y)
        f=max(0.,min(1.,ratio))
        q=a if f==0 else b if f==1 else (a[0]+x*f,a[1]+y*f)
        d=dist(p,q)
        if d<best[0]:best=(d,total+length*f,q)
        total+=length
    d,along,q=best
    if along<.002:along,q=0,points[0]
    elif along>total-.002:along,q=total,points[-1]
    return d,along,q

class Network:
    def __init__(self):
        self.sites=sites=read(SRC/'stations.json')
        self.passenger=set(sites)
        self.positions={n:xy((r['lon'],r['lat'])) for n,r in sites.items() if r.get('lon')}
        # Exclude planned intercity POIs and tourist park exhibits detached from the railway.
        for i,t,p in OSM['stations']:
            n=t['name']
            if 'abandoned:railway' in t or 'building' in t or 14486288300<=i<=14488640600 or n in ('建国站','文昌站','线路所','太姥山动车站','古田会址站','福州南站甬广场','仙游站','漳州站'):continue
            if n in sites and n in self.positions:
                if dist(xy(p),self.positions[n])<.7:sites[n].setdefault('osm',i)
                continue
            sites[n]=dict(osm=i,lon=p[0],lat=p[1],kind=t['railway'])
            self.positions[n]=xy(p)
        for n,v in read(SRC/'additional.json').items():
            assert n not in sites,n
            sites[n]=v
            self.positions[n]=xy((v['lon'],v['lat']))
        self.raw=[]
        for i,t,p in OSM['ways']:
            pts=[xy(q) for q in p]
            if sum(dist(a,b) for a,b in pairwise(pts))>0:self.raw.append((i,t,pts))
        # A one-kilometre cell plus its eight neighbours covers the 360 m search.
        index=defaultdict(set)
        for k,(_,t,points) in enumerate(self.raw):
            if style(t)>=6 or t.get('name')=='滨海快线':continue
            for a,b in pairwise(points):
                x1,x2=sorted((math.floor(a[0]),math.floor(b[0])))
                y1,y2=sorted((math.floor(a[1]),math.floor(b[1])))
                for x in range(x1,x2+1):
                    for y in range(y1,y2+1):index[x,y].add(k)
        self.near={}
        self.snap=defaultdict(list)
        cuts=defaultdict(set)
        for name,p in self.positions.items():
            col,row=map(math.floor,p)
            nearby=set()
            for x in range(col-1,col+2):
                for y in range(row-1,row+2):nearby.update(index.get((x,y),()))
            found={}
            for k in sorted(nearby):
                i,t,_=self.raw[k]
                if style(t)>=6 or t.get('name')=='滨海快线':continue
                road=t.get('name','')
                d,pos,q=closest(p,self.raw[k][2])
                if road and d<.35:found[road]=min(found.get(road,10),d)
                if name not in self.passenger or d>.36 or (t.get('service') and name!='建宁县北'):continue
                if name in ('建瓯西','闽清北') and road!='合福高速线':continue
                if name=='莆田' and road=='东吴支线':continue
                if name in ('三明北','三明','永安南','角美') and road=='鹰厦线':continue
                if name in ('冠豸山南','长汀南') and road=='赣龙线':continue
                if name=='延平西' and road=='外南线':continue
                self.snap[name].append((q,d))
                cuts[k].add((pos,q))
            self.near[name]=sorted(found,key=found.get)
        for n,(line,at) in GATES.items():
            q=min((p for i,t,ps in self.raw if t.get('name')==line and style(t)<5 for p in (ps[0],ps[-1])),key=lambda p:dist(p,xy(at)))
            self.positions[n]=q
            self.snap[n]=[(q,0)]
        counts=Counter(p for _,_,ps in self.raw for p in ps)
        self.adj=defaultdict(list)
        self.parts=[None]
        for k,(way,t,pts) in enumerate(self.raw):
            if cuts[k]:
                order=list(cuts[k])
                length=0
                for j,p in enumerate(pts):
                    if j:length+=dist(pts[j-1],p)
                    order.append((length,p))
                pts=list(dict.fromkeys(p for _,p in sorted(order)))
            chunk=[pts[0]]
            for j,p in enumerate(pts[1:],1):
                if p==chunk[-1]:continue
                chunk.append(p)
                if j<len(pts)-1 and counts[p]<2 and (not cuts[k] or all(p!=q for _,q in cuts[k])):continue
                a,b=chunk[0],chunk[-1]
                road=t.get('name','')
                l=sum(dist(x,y) for x,y in pairwise(chunk))
                kind=style(t)
                idx=len(self.parts)
                self.parts.append((way,road,kind,l,chunk))
                if kind<6 and road!='滨海快线':
                    penalty=1 if kind<5 else 2.3
                    if t.get('service')=='crossover':penalty=1.3
                    self.adj[a].append((b,idx,l*penalty))
                    self.adj[b].append((a,-idx,l*penalty))
                chunk=[p]
    def anchors(self,n,mode):
        allowed=None
        if n=='福州南' and mode=='express-fz':
            allowed={'甬广高速线','福樟联络线'}
        if n=='厦门北' and mode=='express-xm':
            allowed={'杭深线','厦禾联络线'}
        if not allowed:return self.snap[n]
        return [(q,d) for q,d in self.snap[n] if any(self.parts[abs(i)][1] in allowed for _,i,_ in self.adj[q])]
    @lru_cache(40)
    def paths(self,origin,mode):
        queue=[]
        best={}
        parent={}
        # Opposite arrivals at a switch have different onward movements.
        # Search by directed arc, rejecting a reversal through the back of a turnout.
        for q,d in self.anchors(origin,mode):
            heappush(queue,(d*3,q,0,None))
        while queue:
            g,u,idx,prev=heappop(queue)
            state=(u,idx)
            if state in parent:continue
            parent[state]=prev
            if u not in best:best[u]=(g,state)
            if idx:
                ps=self.parts[abs(idx)][4]
                before=ps[-2] if idx>0 else ps[1]
                dx,dy=u[0]-before[0],u[1]-before[1]
            for v,i,d in self.adj[u]:
                if i==-idx or (v,i) in parent:continue
                if idx:
                    ps=self.parts[abs(i)][4]
                    after=ps[1] if i>0 else ps[-2]
                    if dx*(after[0]-u[0])+dy*(after[1]-u[1])<=0:continue
                _,name,kind,_,_=self.parts[abs(i)]
                # Train family and observed calls constrain parallel corridors.
                if mode=='classic':
                    cost=1 if name in SLOW else 4 if kind==0 else 1.9
                else:
                    cost=1.85 if kind==3 else 1
                    if name=='甬广高速线':cost=.75 if mode.startswith('express') else 1.55
                    if name=='合福高速线':cost=.84 if mode!='regular' else 1.6
                    if name=='福平线':cost=.76 if mode=='pingtan' else 1.0
                    if name=='兴泉线':cost=1.28 if mode!='regular' else 1
                heappush(queue,(g+d*cost,v,i,state))
        return best,parent
    def path(self,a,b,mode):
        found,parent=self.paths(a,mode)
        ends=[(found[q][0]+d*3,found[q][1]) for q,d in self.anchors(b,mode) if q in found]
        if not ends:raise ValueError(('unconnected',a,b,mode,self.near.get(a),self.near.get(b)))
        _,q=min(ends)
        path=[]
        while q[1]:
            path.append(q[1])
            q=parent[q]
        return path[::-1]
    def summary(self,path):
        groups=[]
        for i in path:
            _,n,_,d,_=self.parts[abs(i)]
            if not n:continue
            if not groups or groups[-1][0]!=n:groups.append([n,d])
            else:groups[-1][1]+=d
        return [(k,round(l,2)) for k,l in groups if l>.2]
if __name__=='__main__':
    net=Network()
    print(len(net.sites),len(net.adj),len(net.parts))
    for n in net.positions:
        if n not in net.passenger and n not in GATES:continue
        print(n,net.near.get(n),len(net.snap[n]),min([round(d,3) for _,d in net.snap[n]] or [None]),len(net.paths(n,'express')[0]))
    print([(n,d) for n,d in net.near.items() if not d])


