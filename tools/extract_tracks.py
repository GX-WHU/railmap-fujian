"""Extract railway ways and labelled stations from the pinned Fujian OSM extract.
© OpenStreetMap contributors, ODbL 1.0. Rebuild with pyosmium 4.4.0.
"""
from pathlib import Path
import gzip, hashlib, json, osmium
root=Path(__file__).resolve().parents[1]
source=root/'.cache/fujian.osm.pbf'
digest=hashlib.sha256(source.read_bytes()).hexdigest()
ways=[]
stations=[]
class Tracks(osmium.SimpleHandler):
    def station(self, obj, loc):
        t=dict(obj.tags)
        if not t.get('name') or t.get('station') in ['tram','subway','light_rail','monorail'] or t.get('subway')=='yes': return
        stations.append([obj.id,t,loc])
    def node(self,n):
        if n.tags.get('railway') in ('station','halt','junction','yard','service_station','crossover','signal_box','depot'):
            self.station(n,[round(n.location.lon,6),round(n.location.lat,6)])
    def way(self,w):
        rail=w.tags.get('railway')
        if rail not in ['rail','station','halt','yard','depot','junction','construction','disused','abandoned']: return
        if rail=='construction' and w.tags.get('construction')!='rail':return
        pts=[[round(n.lon,6),round(n.lat,6)] for n in w.nodes if n.location.valid()]
        if len(pts)<2:return
        if rail in ['station','halt','yard','junction','depot']:
            self.station(w,[round(sum(v)/len(v),6) for v in zip(*pts)])
        else:
            ways.append([w.id,dict(w.tags),pts])
Tracks().apply_file(str(source),locations=True)
out=root/'sources/rail-osm.json.gz'
out.write_bytes(gzip.compress(json.dumps(dict(sha256=digest,ways=ways,stations=stations),ensure_ascii=False,separators=(',',':')).encode(),mtime=0))
print(digest,len(ways),len(stations))
