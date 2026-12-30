"""Cross-check the saved day directly against the station archives and exported table."""
import csv
import io
import json
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path
import sys
from urllib.parse import quote

root = Path(__file__).resolve().parents[1]
day = "2026-12-27"
folder = root / "open-data" / day
read = lambda name: json.loads(name.read_text("utf-8"))
source = read(root / "sources/daily-platforms.json")
packet = read(folder / "replay.json")
rail = packet["rail"]
trains = {t["id"]: t for t in rail["trains"]}
midnight = datetime.fromisoformat(day + "T00:00:00+08:00")
stamp = lambda ts: None if not ts else (datetime.fromisoformat(ts)-midnight).total_seconds()
assert set(source) == {n for n, count in rail["counts"].items() if count}
with (folder/"platforms.csv").open(encoding="utf-8-sig", newline="") as f:
    exported = {(r["行程ID"],int(r["全程站序"])-1):r for r in csv.DictReader(f)
                if r["类型"] in ("经停","始发","终到")}
assert len(exported) == 3869
buf = io.StringIO(newline="")
out = csv.writer(buf)
out.writerow(["日期","站名","客运站次","同日面号","历史参考","面号待核","待核车次","站表返回条数","有面号条数","站表来源"])
total = Counter()
for n, st in packet["platforms"]["stations"].items():
    info = source.get(n, {})
    assert not info.get("next")
    by_code = defaultdict(set)
    pages = info.get("pages",[])
    if pages:
        assert info["url"] == "https://crh.lihugang.top/api/v2/timetable/station/" + quote(n)
        assert sum(page[3] for page in pages) == len(info["rows"])
        for codes,start,end,a,b,face,seen in info["rows"]:
            if not (a or b).startswith(day):
                continue
            for code in codes:
                by_code[(code,"".join(start.split()),"".join(end.split()),stamp(a),stamp(b))].add(face)
    count = Counter()
    uncertain = []
    for row in st["rows"]:
        t = trains[row["id"]]
        calls = t["stops"]
        x,a,b,inside = calls[row["k"]][:4]
        assert (x,a,b,inside)==(n,row["a"],row["b"],1)
        e = exported.pop((row["id"],row["k"]))
        assert e["车站"]==n and e["全程车次"]==row["code"]
        faces = set().union(*(by_code[code,calls[0][0],calls[-1][0],a,b] for code in t["codes"]))
        if row["quality"]=="estimate":
            assert not e["站台面"] and not e["对应股道"] and not row["source"]
            assert len(faces)!=1 or "冲突" in row["note"]
            count["unknown"] += 1
            uncertain.append(row["code"])
        else:
            assert e["站台面"] == row["p"] and e["站台参考链接"] == info["url"]
            if "同日计划" in row["note"]:
                assert faces=={row["p"]}, (n,row["code"],faces)
                count["same"] += 1
            else:
                assert not faces and row["note"].startswith("对照 ")
                count["old"] += 1
    total.update(count)
    assert sum(count.values())==rail["counts"][n]
    out.writerow([day,n,len(st["rows"]),count["same"],count["old"],count["unknown"],"、".join(uncertain),
                  sum(page[2] for page in pages),len(info.get("rows",[])),info.get("url","")])
assert not exported and total["same"]==packet["report"]["todayFaces"]
assert total["unknown"]==packet["platforms"]["counts"]["estimate"]
table = root / "docs" / ("当日站台-"+day+".csv")
body = buf.getvalue().encode("utf-8-sig")
if "--export" in sys.argv:
    table.write_bytes(body)
else:
    assert table.read_bytes()==body
print("Stations",len(source),"passenger calls",sum(total.values()),dict(total))
