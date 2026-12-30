"""Archive the relevant, public Open CRH Tracker station timetable fields for replay."""
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
from time import sleep
from urllib.error import HTTPError
from urllib.parse import quote, urlencode
from urllib.request import urlopen, Request

ROOT = Path(__file__).resolve().parents[1]
URL = 'https://crh.lihugang.top/api/v2/timetable/station/'
CACHE = ROOT/'sources/platform-crh.json'
TZ = timezone(timedelta(hours=8))


def stamp(value):
    if value:
        return datetime.fromtimestamp(value,TZ).isoformat(timespec='seconds')


def label(code):
    return code["prefix"] + str(code["number"])


def collect():
    active = set()
    for day in ("2026-11-22","2026-12-25","2027-01-01"):
        timetable = json.loads((ROOT/"data"/day/"timetable.json").read_text(encoding="utf8"))
        active.update(n for n,count in timetable["station_counts"].items() if count)
    stations = json.loads((ROOT/'sources/stations.json').read_text(encoding='utf8'))
    results = json.loads(CACHE.read_text(encoding='utf8')) if CACHE.exists() else {}
    priority = '福州 厦门北 福州南 厦门 泉州 龙岩 莆田 宁德 三明北 漳州 南平市 泉州南 平潭'.split()
    for n in dict.fromkeys([*priority,*stations]):
        if n not in active or (n in results and not results[n].get('next')):
            continue
        base = URL + quote(n)
        info = results.setdefault(n,dict(url=base,pages=[],rows=[]))
        while True:
            params = dict(limit=200)
            if info.get('next'):
                params['cursor']=info['next']
            req = Request(base+'?'+urlencode(params),
                    headers={'User-Agent':'Fujian-Railmap/1.0 (offline public timetable research)','Accept':'application/json'})
            try:
                with urlopen(req,timeout=20) as resp:
                    remaining = int(resp.headers.get('x-api-remain','0'))
                    doc = json.load(resp)
                page = doc['data']
                if not doc.get('ok') or page.get('stationName') != n:
                    raise ValueError('Unexpected station')
                count = 0
                rows = []
                for item in page['items']:
                    face = item.get('platformNo')
                    if not isinstance(face,int) or face<1:
                        continue
                    codes = list(dict.fromkeys([label(item['trainCode'])]+[label(c) for c in item['allCodes']]))
                    rows.append([codes, item['startStation'],item['endStation'], stamp(item.get('arriveAt')),
                                 stamp(item.get('departAt')),str(face),stamp(item['updatedAt'])])
                    count+=1
                info['rows'].extend(rows)
                info['pages'].append([stamp(datetime.now(TZ).timestamp()),page.get('cursor'),len(page['items']),count])
                info['next'] = page.get('nextCursor')
                results[n] = info
                tmp = CACHE.with_suffix('.tmp')
                tmp.write_text(json.dumps(results,ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf8')
                tmp.replace(CACHE)
                print(n,len(page['items']),count,remaining,rows[0][3:6] if rows else '',flush=True)
                sleep(1.5)
                if remaining<20:
                    sleep(120)
                if not info['next']:
                    break
            except (OSError,ValueError,KeyError) as exc:
                print(n,str(exc),flush=True)
                if isinstance(exc,HTTPError) and exc.code in (400,404):
                    break
                return


if __name__ == '__main__':
    collect()
