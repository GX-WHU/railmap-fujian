"""Read station dimensions and reference platform rows if present on China EMU."""
from datetime import datetime, timedelta, timezone
from html import unescape
import json
from pathlib import Path
import re
from time import sleep
from urllib.error import HTTPError
from urllib.parse import quote
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT/'sources/platform-boards.json'
URL = 'https://www.china-emu.cn/RailRoads/Station/?Station='


def fetch(station):
    address = URL + quote(station)
    with urlopen(address, timeout=12) as response:
        data = response.read().decode('utf8')
    if not (station+'站' in data or station+' - ' in data):
        raise ValueError("Unverified station")
    rows = []
    board = data.partition('车次与时刻')[2].partition('自动生成')[0]
    for table in re.findall(r'<table\b.*?</table>', board, re.I | re.S):
        names = re.findall(r'<th\b[^>]*>(.*?)</th>', table, re.I | re.S)
        if len(names)!=7 or names[-1].strip()!='站台':
            continue
        for tr in re.findall(r'<tr\b.*?</tr>', table, re.I | re.S):
            fields = [''.join(unescape(re.sub(r'<[^>]+>','',x)).split()) for x in
                      re.findall(r'<td\b[^>]*>(.*?)</td>',tr,re.I | re.S)]
            if len(fields)==7 and fields[-1].isdigit():
                codes, start, end, arrive, depart, _, face = fields
                rows.append([codes,start,end,arrive,depart,face])
    counts = {}
    scale = data.partition("站场规模")[2].partition('bi-bookshelf')[0].partition("车次与时刻")[0]
    groups = re.findall(r'bi-bookshelf"></i>\s*([^<]+)</div>\s*<div[^>]+>\s*\[\s*([^\]]+?)\s*\]',data)
    for n, field in re.findall(r'<div class="para-N[^"]*">(\d+)</div>\s*<div class="para-M[^"]*">([^<]+)</div>', scale):
        if field in ('站台数','邻靠站台股道','股道数','贯通正线','独立正线'):
            counts[field] = int(n)
    return {'url': address, 'accessed':datetime.now(timezone(timedelta(hours=8))).isoformat(timespec='seconds'),
            'dimensions': counts, 'groups':groups, 'rows': rows}


if __name__ == '__main__':
    stations = json.loads((ROOT/'sources/stations.json').read_text(encoding='utf8'))
    results = json.loads(CACHE.read_text(encoding='utf8')) if CACHE.exists() else {}
    for n in stations:
        if n in results and results[n]['rows'] and 'groups' in results[n]:
            continue
        try:
            result = fetch(n)
            print(n,result['dimensions'],len(result['rows']),flush=True)
            if result['dimensions'] or result['rows']:
                if n in results and results[n]['rows'] and not result['rows']:
                    result['rows'] = results[n]['rows']
                    result['accessed'] = results[n]['accessed']
                results[n]=result
                CACHE.write_text(json.dumps(results,ensure_ascii=False,indent=1)+'\n',encoding='utf8')
        except (OSError,ValueError) as exc:
            print(n,str(exc))
            if isinstance(exc,HTTPError) and exc.code in (403,429):
                break
        sleep(2.3)
