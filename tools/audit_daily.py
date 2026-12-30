"""Check the locked 2026-12-27 passenger plan independently of the renderer.

No network required. Data in daily-audit.json.gz are normalized pre-selection rows
from dated publications, plus ticket pairs and query evidence. All minute fields
are relative to 27 Dec midnight Asia/Shanghai except RailGo and daily-additions,
which use the origin date. The report compares scheduled, never observed times.
"""
from argparse import ArgumentParser
from collections import Counter, defaultdict
import csv
from datetime import date
import gzip
from hashlib import sha256
import io
import json
from pathlib import Path

BASE = Path(__file__).resolve().parents[1]
SRC = BASE / "sources"
DAY = "2026-12-27"
DOC = BASE / "docs"
PLAN = BASE / "open-data" / DAY / "replay.json"


def read(path):
    return json.loads(path.read_bytes())


def compact(text):
    return "".join(text.split())


def delta(uid):
    return (date.fromisoformat(uid[:10]) - date.fromisoformat(DAY)).days * 1440


def local(seq, sites):
    return [r for r in seq if r[0] in sites and r[1] < 1440 and r[2] >= 0]


def rg_minutes(row, shift):
    n, a, b, offset, _ = row
    def stamp(value):
        h, m = map(int, value.split(":"))
        return shift + 1440 * offset + h * 60 + m
    return [n, stamp(a), stamp(b)]


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="compare the saved audit with a fresh calculation")
    parser.add_argument("--replay", type=Path, default=PLAN)
    args = parser.parse_args()
    rail = read(args.replay)["rail"]
    evidence = gzip.decompress((SRC / "daily-audit.json.gz").read_bytes())
    if sha256(evidence).hexdigest() != "031e59e9bf074b954469729a2649092455853e76f6f04f9fa9bbfcd226122086":
        raise ValueError("Changed daily source rows")
    raw = json.loads(evidence)
    sites = set(read(SRC / "stations.json"))
    assert rail["date"] == raw["date"] == DAY
    compass, pano = raw["compass"], raw["panorama"]
    candidates = pano | compass
    g2046 = "2026-12-27_58000G204607"
    assert len(compass[g2046][1]) == 19
    assert pano[g2046][1][-2] == ["漯河西", 950, 952]
    assert pano[g2046][1][:-2] + pano[g2046][1][-1:] == compass[g2046][1]
    assert all(any(r["total_num"] == "20" and r["train_no"] == g2046[11:]
                   for r in raw["official"]["20261227-"+code]["data"]) for code in ("G2046", "G2047"))
    candidates[g2046] = pano[g2046]
    calendar = read(SRC / "daily-calendar.json")["records"]
    labels = read(SRC / "daily-codes.json")
    clock_labels = read(SRC / "daily-labels.json")
    official, rg = raw["official"], raw["railgo"]
    additions = read(SRC / "daily-additions.json")
    for r in additions:
        uid = r["day"] + "_" + r["id"]
        key = r["day"].replace("-", "") + "-" + r["codes"][0]
        ev = rg[key]
        assert (key[:8] in ev["rundays"] and ev["url"] == r["url"]
                and [s[4] for s in ev["stops"]] == r["bc"])
        assert [rg_minutes(s, 0) for s in ev["stops"]] == r["stops"]
        assert any(a["train_no"] == r["id"] and int(a["total_num"]) == len(r["stops"])
                   for a in official[key]["data"])
        if uid in raw["compass_current"]:
            assert raw["compass_current"][uid] == r["stops"]
        candidates[uid] = [r["codes"], r["stops"]]
    exclusions = read(SRC / "daily-exclusions.json")[DAY]
    expected, skipped, tags = {}, {}, {}
    for uid, (cs, seq) in candidates.items():
        main_code = uid[13:-2].lstrip("0")
        cs = labels.get(uid, {}).get("codes", pano.get(uid, [cs])[0])
        if main_code not in cs:
            cs = list(dict.fromkeys([main_code] + cs))
        if uid[:10] == DAY and main_code in exclusions:
            skipped[uid] = exclusions[main_code]
        elif local(seq, sites):
            expected[uid] = seq
        elif uid.startswith("2026-12-26_") and main_code in {
                "D931", "D935", "D937", "D942", "G899", "G900", "D911", "D933"}:
            expected[uid] = seq
        else:
            continue
        tags[uid] = cs
    assert len(skipped) == len(exclusions)
    assert set(calendar) == set(exclusions) - {"D6476"}
    for code in calendar:
        assert official["20261227-" + code]["data"] == [], code
    assert pano["2026-12-27_58000D64760K"][1] == pano["2026-12-27_58000D91880C"][1]
    trains = {t["id"]: t for t in rail["trains"]}
    assert len(trains) == len(rail["trains"])
    assert trains.keys() == expected.keys(), ("missing", expected.keys()-trains.keys(),
                                                "extra", trains.keys()-expected.keys())
    by_code, calls, signatures = {}, Counter(), set()
    for uid, t in trains.items():
        seq = expected[uid]
        assert uid[:10] == t["day"] and len(t["stops"]) == len(seq), uid
        assert set(t["codes"]) == set(tags[uid]), (uid, t["codes"], tags[uid])
        assert len(t["codes"]) == len(set(t["codes"]))
        for code in t["codes"]:
            key = t["day"], code
            assert key not in by_code, key
            by_code[key] = uid
        signature = tuple(map(tuple, seq))
        assert signature not in signatures, uid
        signatures.add(signature)
        if uid in labels:
            proof = labels[uid]
            if uid in clock_labels:
                evidence = clock_labels[uid]
                assert proof["url"] == evidence["url"]
                clocks = [[n, "—" if i == 0 else f"{a//60%24:02d}:{a%60:02d}",
                            "—" if i+1 == len(seq) else f"{d//60%24:02d}:{d%60:02d}", proof["bc"][i]]
                          for i, (n, a, d) in enumerate(seq)]
                assert evidence["rows"] == clocks
            else:
                ev = next(row for row in rg.values() if row["url"] == proof["url"])
                assert uid[:10].replace("-", "") in ev["rundays"]
                assert seq == [rg_minutes(r, delta(uid)) for r in ev["stops"]]
                assert proof["bc"] == [r[4] for r in ev["stops"]]
        points = {tuple(s[:3]) for leg in t["paths"] for s in leg}
        assert any(leg[0][1] < 86400 and leg[-1][2] >= 0 for leg in t["paths"]), uid
        for i, ((n, a, d), row) in enumerate(zip(seq, t["stops"])):
            live = n in sites and a < 1440 and d >= 0
            assert row[:4] == [n, a*60 if i else None, d*60 if i+1<len(seq) else None, int(live)], (uid, row)
            assert a <= d and (not i or seq[i-1][2] < a), (uid, row)
            if uid in labels and i+1 < len(seq):
                assert row[4] == labels[uid]["bc"][i], (uid, row)
            if len(row) > 4 and row[4]:
                assert row[4] in t["codes"], (uid, row)
            if live:
                calls[n] += 1
                assert (n, a*60, d*60) in points, (uid, row)
        assert bool(local(seq, sites)) != bool(t.get("pass")), uid
    assert calls == Counter({n: k or 0 for n, k in rail["counts"].items()})
    for uid in skipped:
        for c in tags[uid]:
            by_code[uid[:10], c] = uid
    refs = defaultdict(lambda: defaultdict(list))
    for tag, journeys in raw["gtfs"].items():
        for key, (codes, seq) in journeys.items():
            matches = {by_code[(key[:10], c)] for c in codes if (key[:10], c) in by_code}
            if not matches:
                assert not local(seq, sites), (tag, key, codes, "unmatched GTFS")
                continue
            uid, = matches
            chosen = candidates[uid][1]
            level = "全程相符" if seq == chosen else "省内相符" if local(seq, sites) == local(chosen, sites) else "省内有异"
            refs[uid][tag].append(level)
    pairs = defaultdict(list)
    for page in raw["tickets"].values():
        for code, a, dep, z, arr in page["pairs"]:
            ids = [uid for uid, t in trains.items() if code in t["codes"] and
                   any(x[0] == a and x[2] == dep and any(y[0] == z and y[1] == arr for y in expected[uid][i+1:])
                       for i, x in enumerate(expected[uid]))]
            assert len(ids) == 1, (code, a, dep, z, arr, ids)
            pairs[ids[0]].append(page["url"])
    for uid in skipped:
        assert not refs[uid]["26"] and not refs[uid]["25"], uid
    stream = io.StringIO(newline="")
    writer = csv.writer(stream)
    writer.writerow(["始发日期", "行程ID", "车号", "回放分类", "罗盘前期库", "全景", "12月21日GTFS",
                     "12月25日GTFS", "12月26日GTFS", "省内当日停站", "12306同日检索", "12306检索链接",
                     "RailGo开行日", "RailGo链接", "相符区间票数", "示例区间", "逐站换号凭据", "去哪儿日历", "日历页面标注日期", "日历链接"])
    for uid in sorted(tags):
        cs, seq = tags[uid], candidates[uid][1]
        stamp = uid[:10].replace("-", "")
        lookups = [stamp+"-"+c for c in cs]
        def supported(key):
            return any(r["train_no"] == uid[11:] and int(r["total_num"]) == len(seq)
                       and compact(r["from_station"]) == seq[0][0] and compact(r["to_station"]) == seq[-1][0]
                       for r in official[key]["data"])
        q = next((k for k in lookups if k in official and supported(k)), next((k for k in lookups if k in official), None))
        r = next((k for k in lookups if k in rg and stamp in rg[k]["rundays"]), next((k for k in lookups if k in rg), None))
        if uid in trains and not any(refs[uid].values()):
            assert q and supported(q), (uid, "missing GTFS and 12306 confirmation")
        local_calls = local(seq, sites)
        def provider(table):
            return "" if uid not in table else "相符" if table[uid][1] == seq else "有异"
        status = skipped.get(uid) or ("过境推算" if not local_calls else "客停")
        cal = calendar.get(uid[13:-2].lstrip("0"), {})
        newest = next(iter(cal.get("versions", [])), {})
        writer.writerow([uid[:10], uid, "/".join(cs), status, provider(compass), provider(pano),
                         *["、".join(sorted(set(refs[uid][k]))) for k in ("21","25","26")],
                         "、".join(x[0] for x in local_calls), ("相符" if supported(q) else "未匹配") if q else "",
                         official[q]["url"] if q else "", ("列出" if stamp in rg[r]["rundays"] else "未列") if r else "",
                         rg[r]["url"] if r else "", len(pairs[uid]), next(iter(pairs[uid]), ""), labels.get(uid, {}).get("url", ""),
                         cal.get("status", ""), newest.get("page", ""), newest.get("url", "")])
    report = DOC / "当日覆盖-2026-12-27.csv"
    content = stream.getvalue().encode("utf-8-sig")
    def emit(path, payload):
        if args.check:
            assert path.read_bytes() == payload, f"{path} is out of date"
        else:
            path.write_bytes(payload)
    emit(report, content)
    diffs = io.StringIO(newline="")
    log = csv.writer(diffs)
    log.writerow(["始发日期", "行程ID", "车号", "异动范围", "罗盘前期库差异", "全景差异",
                  "回放采用", "逐站同刻GTFS版本", "备注"])
    def changed(seq, alt):
        def clock(n):
            return f"{(n//60)%24:02d}:{n%60:02d}"
        return "、".join(n + " " + clock(a) + "–" + clock(b) for n, a, b in seq if [n, a, b] not in alt)
    for uid in sorted(trains.keys() & compass.keys() & pano.keys()):
        first, second = compass[uid][1], pano[uid][1]
        if first == second:
            continue
        area = "当日省内" if local(first, sites) != local(second, sites) else "省外或邻日"
        choice = expected[uid]
        origin = "罗盘前期库" if choice == first else "全景" if choice == second else "复核补录"
        log.writerow([uid[:10], uid, "/".join(tags[uid]), area, changed(first, second), changed(second, first), origin,
                      "、".join("12/"+k for k in ("21","25","26") if "全程相符" in refs[uid][k]),
                      "国铁同日检索20站，保留漯河西" if uid == g2046 else ""])
    emit(DOC / "当日时刻分歧-2026-12-27.csv", diffs.getvalue().encode("utf-8-sig"))
    print("journeys", len(trains), "calls", sum(calls.values()), "stations", len(calls),
          "pass", sum(bool(t.get("pass")) for t in trains.values()), "excluded", len(skipped),
          "GTFS", {k:sum(bool(refs[u][k]) for u in trains) for k in raw["gtfs"]},
          "tickets", sum(map(len, pairs.values())), "ticket journeys", sum(bool(v) for v in pairs.values()))


if __name__ == "__main__":
    main()
