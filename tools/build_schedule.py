"""Extract Fujian passenger services on three civil dates from the Wuhan input releases."""
import argparse
from collections import Counter, defaultdict
import csv
from datetime import date, datetime, timedelta
from hashlib import sha256
import gzip
import io
import json
from pathlib import Path
from urllib.request import urlopen
import zipfile

ROOT = Path(__file__).resolve().parents[1]
SOURCES = ROOT / "sources"
NOTICE = ("data/app.json 中的列车时刻来自中国铁路 12306 公开发布的时刻表，仅作出行参考，"
          "与 12306 无任何关联。转载或再分发本数据时请保留此说明。")
LAST = "2027-01-01"


def read(path):
    return json.loads(path.read_bytes())


def encode(obj, indent=None):
    return (json.dumps(obj, ensure_ascii=False, indent=indent,
                       separators=None if indent else (",", ":")) + "\n").encode("utf-8")


STATIONS = read(SOURCES / "stations.json")
SPECS = read(SOURCES / "history-snapshots.json")
SPECS[LAST] = {
    "files": read(SOURCES / "snapshots-20261226.json"),
    "archive_sha256": "0505808a860b91db0d3abf2d531c5f3917a6fca1125a9ca144a374aabfd490f7",
    "sources": {
        "compass": "https://github.com/et4f/train-compass/tree/0f1e3e9f7296b78815443e38aec3590166b72896/data",
        "panorama": "https://github.com/linkboyx/railway-panorama/tree/496abcbe454204be1dcfaef03f923c5c956f1245/web/data",
        "gtfs": "https://github.com/wensimehrp/chinese-railway-gtfs/releases/tag/gtfs-20261226-081537",
    },
}


def validate_inputs(day, cache):
    folder = cache / ("20261226" if day == LAST else "history")
    folder.mkdir(parents=True, exist_ok=True)
    for name, meta in SPECS[day]["files"].items():
        path = folder / name
        if path.is_file():
            payload = path.read_bytes()
        else:
            with urlopen(meta["url"], timeout=180) as remote:
                payload = remote.read()
        if sha256(payload).hexdigest() != meta["sha256"]:
            raise ValueError(f"Source checksum mismatch: {path}")
        if not path.is_file():
            path.write_bytes(payload)
    return folder


def read_gtfs(path, dates):
    def records(name):
        with z.open(name + ".txt") as stream:
            reader = io.TextIOWrapper(stream, encoding="utf-8-sig", newline="")
            yield from csv.DictReader(reader)

    def minutes(text):
        h, m, s = map(int, text.split(":"))
        assert s == 0 and 0 <= m < 60
        return 60*h + m

    calendar = {d.strftime("%Y%m%d"): i for i, d in enumerate(dates)}
    with zipfile.ZipFile(path) as z:
        names = {r["stop_id"]: r["stop_name"].strip() for r in records("stops")}
        services = defaultdict(set)
        for r in records("calendar_dates"):
            if r["date"] in calendar and r["exception_type"] == "1":
                services[r["service_id"]].add(calendar[r["date"]])
        trips = {t["trip_id"]: t for t in records("trips") if t["service_id"] in services}
        rows = defaultdict(list)
        for r in records("stop_times"):
            if r["trip_id"] in trips:
                rows[r["trip_id"]].append((int(r["stop_sequence"]), names[r["stop_id"]],
                                           minutes(r["arrival_time"]), minutes(r["departure_time"])))
    for tid, trip in trips.items():
        seq = [r[1:] for r in sorted(rows[tid])]
        codes = list(dict.fromkeys([trip["trip_short_name"]] + trip["route_id"].split("/")))
        yield tid, codes, seq, sorted(services[trip["service_id"]])


def scoped(seq):
    return tuple((n, a, b) for n, a, b in seq if n in STATIONS and a < 1440 and b >= 0)


def crossing(seq):
    # Only a journey leg touching the date and joining an in-province stop
    # to an out-of-province stop is needed to estimate midnight crossings.
    return any((n in STATIONS) != (m in STATIONS) and a >= 0 and d < 1440
               for (n, _, d), (m, a, _) in zip(seq, seq[1:]))


def extract(day, cache):
    folder = validate_inputs(day, cache)
    if day == LAST:
        # Check all stations in the regional bounding rectangle in addition to
        # the city names, since several 12306 entries are labelled by county.
        rows = read(folder / "linkboyxstations.json")["rows"]
        sites = {r[0]: r for r in rows if r[0] in STATIONS}
        assert len(sites) == 79
        for name, row in sites.items():
            station = STATIONS[name]
            assert (row[1], row[5]/100000, row[6]/100000) == (station["code"], station["lon"], station["lat"])
        assert all(r[0] in STATIONS for r in rows if r[4] in {s["city"] for s in STATIONS.values()} | {"长汀", "建宁"})
        assert all(r[0] in STATIONS or r[4] in {"上饶", "丽水", "温州", "宜春", "抚州", "揭阳", "梅州", "潮州", "赣州", "鹰潭"}
                   for r in rows if r[5] and r[6] and 11580000 < r[5] < 12070000 and 2350000 < r[6] < 2830000)
    dates = [date.fromisoformat(day) - timedelta(days=i) for i in range(5)]
    result = {"compass": [], "panorama": [], "gtfs": []}

    def add(source, tid, codes, seq, indices):
        if not any(n in STATIONS for n, _, _ in seq):
            return
        # Discard the meaningless arrival at origin and departure at destination.
        seq[0] = (seq[0][0], seq[0][2], seq[0][2])
        seq[-1] = (seq[-1][0], seq[-1][1], seq[-1][1])
        for i in indices:
            shifted = [(n, a-1440*i, b-1440*i) for n, a, b in seq]
            if scoped(shifted) or crossing(shifted):
                result[source].append([i, tid, codes, shifted])

    pubs = defaultdict(list)
    for i, service in enumerate(dates):
        name = "linkboyx" if day == LAST else min(service, date(2026, 12, 24)).strftime("%m-%d-")
        pubs[name].append(i)
    for pub, indices in pubs.items():
        stations = read(folder / (pub + "stations.json"))["rows"]
        window = read(folder / (pub + "meta.json"))["dates"]
        lookup = {window.index(str(dates[i])): i for i in indices}
        for tid, main, joint, _, active, raw in read(folder / (pub + "trains.json"))["rows"]:
            indices = [lookup[d] for d in active if d in lookup]
            if indices:
                seq = [(stations[raw[j]][0].strip(), raw[j+1], raw[j+2]) for j in range(0, len(raw), 5)]
                codes = list(dict.fromkeys([main] + (joint.split("/") if joint else [])))
                add("panorama", tid, codes, seq, indices)
    if "app.json" in SPECS[day]["files"]:
        app = read(folder / "app.json")
        if day != LAST:
            app = app["previous"]
        assert all(app["meta"]["window"]["from"] <= str(d) <= app["meta"]["window"]["to"] for d in dates)
        active = [set(read(folder / f"{d}.json")) for d in dates]
        for t in app["trains"]:
            seq = [("".join(app["stations"][k][0].split()), a if a is not None else b,
                    b if b is not None else a) for k, a, b in t["s"]]
            add("compass", t["n"], [t["c"]] + t.get("a", []), seq,
                [i for i, ids in enumerate(active) if t["n"] in ids])
        if day == "2026-12-25":
            special, = (t for t in app["trains"] if t["n"] == "6e0000D9420Z")
            assert special["bc"] == ["D942", "D942", "D943", "D942", "D942", "D942", "D942", "D942"]
    file = next(n for n in SPECS[day]["files"] if n.endswith(".zip"))
    for tid, codes, seq, indices in read_gtfs(folder / file, dates):
        add("gtfs", tid, codes, seq, indices)
    return result

# GTFS only has an unambiguous service for these additional dated departures.
# Most other unmatched GTFS identifiers are timetable revisions or old prefixes.
GTFS_ONLY = {
    "2026-11-22": {"G1129", "G1130", "G4040", "G4042", "D9971", "D9972"},
    "2026-12-25": set(),
    LAST: {"K6693", "K9997"},
}
PINGTAN = {"C5192", "C5194", "C5196", "C5198"}
OMIT = {
    "2026-11-22": PINGTAN,
    "2026-12-25": PINGTAN | {"D6476"},
    LAST: {"K6694", "K6697"},
}


def verify_january(trains, boundary):
    services = defaultdict(list)
    od = json.loads(gzip.decompress((SOURCES / "timetable-od.json.gz").read_bytes()))
    for train in trains + boundary:
        for c in train["codes"]:
            services[c].append(train)
    count, unmatched = 0, []
    checked = set()
    for item in od["data"]:
        for code, origin, dep, destination, arr in item["pairs"]:
            assert item["page"].endswith("/" + dep[:10])
            assert arr[:10] == LAST
            matches = []
            for train in services[code]:
                stops = train["stops"]
                for i, x in enumerate(stops):
                    if x["station"] != origin or x["depart"] != dep:
                        continue
                    for j in range(i+1, len(stops)):
                        y = stops[j]
                        if y["station"] == destination and y["arrive"] == arr:
                            matches.append((train, i, j))
            if len(matches) != 1:
                unmatched.append([code, origin, dep, destination, arr])
                continue
            train, i, j = matches[0]
            count += 1
            checked.add(train["id"])
            for k, field in ((i, "depart"), (j, "arrive")):
                s = train["stops"][k]
                if s["in_scope"]:
                    checks = s.setdefault("checks", {})
                    checks.setdefault(field, dict(source=item["page"], code=code))
    print("OD matches", count, "records,", len(checked), "journeys, unmatched", len(unmatched), unmatched[:5])
    assert not unmatched and count == 6481 and len(checked) == 630
    assert all(t["id"] in checked for t in trains if t["source"] == "railgo")


def add_checks(day, raw):
    evidence = read(SOURCES / "timetable-railgo.json")
    records = evidence["records"]

    def mins(x):
        h, m = map(int, x.split(":"))
        return h*60 + m

    def sequence(r):
        return [(n, mins(a) + 1440*d, mins(b) + 1440*d) for n, a, b, _, d in r["stops"]]

    if day == LAST:
        new = []
        for c in evidence["extra"]:
            r = records[c]
            assert "20270101" in r["rundays"] and r["stops"][0][3] == c
            codes = list(dict.fromkeys(row[3] for row in r["stops"]))
            assert set(codes) == set(r["numberFull"])
            new.append((0, "railgo-" + c, codes, sequence(r)))
        raw["railgo"] = new
    elif day == "2026-11-22":
        for i, tid, codes, seq in raw["gtfs"]:
            if codes[0] in ("G4040", "G4042"):
                r = records[codes[0]]
                assert tuple(sequence(r)) == tuple(map(tuple, seq))
                codes[:] = list(dict.fromkeys([codes[0]] + r["numberFull"]))


def select(day, raw):
    add_checks(day, raw)
    base = date.fromisoformat(day)
    midnight = datetime.combine(base, datetime.min.time())

    def stamp(t):
        return (midnight + timedelta(minutes=t)).isoformat(timespec="minutes") + "+08:00"

    tables = {}
    for name, rows in raw.items():
        tables[name] = {(i, tid): (codes, tuple(map(tuple, seq))) for i, tid, codes, seq in rows}
        assert len(tables[name]) == len(rows)
    panorama, gtfs = tables["panorama"], tables["gtfs"]
    primary = panorama | tables["compass"]
    if day == "2026-12-25":
        assert panorama[0, "58000D64760K"][1] == panorama[0, "58000D91880C"][1] == gtfs[0, "58000D91880C"][1]
    keys = set(primary) | set(tables.get("railgo", {}))
    keys.update(k for k, (c, seq) in gtfs.items() if c[0] in GTFS_ONLY[day] and scoped(seq))
    rows, boundary, differences = [], [], []
    for key in sorted(keys):
        i, tid = key
        found = [(s, *table[key]) for s, table in tables.items() if key in table]
        src, labels, seq = found[0]
        codes = panorama.get(key, gtfs.get(key, (labels,)))[0]
        if not set(labels) <= set(codes):
            raise ValueError(("Alias mismatch", day, key, codes, labels))
        # During the recoding, one GTFS copy of K933 has a different
        # identifier suffix but exactly the same full itinerary as Compass.
        if day == LAST and key == (0, "700000K93302"):
            alt_codes, alt = gtfs[0, "700000K93303"]
            assert alt == seq and alt_codes == ["K933", "K932"]
            codes = alt_codes
        if codes[0] in OMIT[day]:
            continue
        local = scoped(seq)
        service = str(base - timedelta(days=i))
        uid = service + "_" + tid
        compare = {}
        for name, _, alt in found[1:]:
            other = scoped(alt)
            status = "full" if seq == alt else "local" if local == other else "differs"
            compare[name] = status
            if local and status == "differs":
                differences.append(dict(id=uid, train="/".join(codes), selected=src, other=name,
                                        calls=local, alternate=other))
        stops = []
        for j, (n, a, b) in enumerate(seq):
            stops.append(dict(station=n, arrive=stamp(a) if j else None,
                              depart=stamp(b) if j+1 < len(seq) else None,
                              in_scope=n in STATIONS and a < 1440 and b >= 0))
        (rows if local else boundary).append(dict(codes=codes, source=src, comparisons=compare, id=uid,
                                                  service_date=service, stops=stops))
    if day == LAST:
        verify_january(rows, boundary)
    return rows, boundary, differences


def boarding_numbers(day, trains, boundary):
    """Known departure numbers only. Keys are one-based full-itinerary stop indices."""
    evidence = read(SOURCES / "timetable-railgo.json")["records"]
    numbers = defaultdict(lambda: defaultdict(set))
    for train in trains + boundary:
        if len(train["codes"]) == 1:
            continue
        uid = train["id"]
        calls = train["stops"]
        codes = train["codes"]
        tid = uid.split("_", 1)[1]
        data = numbers[uid]
        # Only use the first code when it agrees with the full train ID.
        if not tid.startswith("railgo-"):
            assert codes[0] == tid[2:-2].lstrip("0")
            data[1].add(codes[0])
        if uid == "2026-12-25_6e0000D9420Z":
            # Train Compass previous.trains[].bc, pinned and checked in extract().
            for i, c in enumerate(["D942", "D942", "D943", "D942", "D942", "D942", "D942", "D942"], 1):
                assert c in codes and calls[i-1]["depart"]
                data[i].add(c)
        if day == LAST:
            for i, call in enumerate(calls[:-1], 1):
                proof = call.get("checks", {}).get("depart")
                if proof:
                    data[i].add(proof["code"])
        r = evidence.get(codes[0])
        if not r or not r["url"].endswith(train["service_date"].replace("-", "")):
            continue
        # A historical departure code is only reused for the same train, date,
        # station order and clocks. Do not infer its exact switch location.
        assert set(r["numberFull"]) == set(codes)
        assert len(calls) == len(r["stops"])
        for i, (s, (n, a, b, c, _)) in enumerate(zip(calls, r["stops"]), 1):
            assert n == s["station"] and a == (s["arrive"] or s["depart"])[11:16]
            assert b == (s["depart"] or s["arrive"])[11:16] and c in codes
            if s["depart"]:
                data[i].add(c)
    if day == LAST:
        # A dated ticket result identifies the boarding code only at the
        # queried origin. An arrival in the same result is not code evidence.
        pages = json.loads(gzip.decompress((SOURCES / "timetable-od.json.gz").read_bytes()))["data"]
        index = defaultdict(list)
        for train in trains:
            if len(train["codes"]) <= 1:
                continue
            for i, s in enumerate(train["stops"][:-1], 1):
                for code in train["codes"]:
                    index[code, s["station"], s["depart"]].append((train, i))
        for page in pages:
            for code, x, dep, y, arr in page["pairs"]:
                for train, i in index[code, x, dep]:
                    if any(s["station"] == y and s["arrive"] == arr for s in train["stops"][i:]):
                        numbers[train["id"]][i].add(code)
    out = {}
    for uid, seen in sorted(numbers.items()):
        table = {str(i): next(iter(c)) for i, c in sorted(seen.items()) if len(c) == 1}
        if table:
            out[uid] = table
    return out


def export(day, raw, out, check=False):
    trains, boundary, differences = select(day, raw)
    rows, labels, ids, sequences = [], set(), set(), set()
    arrivals = departures = 0
    for train in trains + boundary:
        uid, service, calls = train["id"], train["service_date"], train["stops"]
        assert uid not in ids
        ids.add(uid)
        seq = tuple((s["station"], s["arrive"], s["depart"]) for s in calls)
        assert seq not in sequences, (day, uid)
        sequences.add(seq)
        assert calls[0]["depart"][:10] == service
        for code in train["codes"]:
            assert (service, code) not in labels, (day, uid, code)
            labels.add((service, code))
        for j, stop in enumerate(calls):
            n, a, b = stop["station"], stop["arrive"], stop["depart"]
            assert n and n == "".join(n.split()), (day, uid, n)
            assert (a is None) == (j == 0) and (b is None) == (j+1 == len(calls))
            assert not j or calls[j-1]["depart"] < a, (day, uid, n)
            assert not (a and b) or a <= b, (day, uid, n)
            assert stop["in_scope"] == (n in STATIONS and (a or b)[:10] <= day <= (b or a)[:10])
            if not stop["in_scope"]:
                continue
            arrivals += int((a or "").startswith(day))
            departures += int((b or "").startswith(day))
            rows.append([n, a or "", b or "", "/".join(train["codes"]), calls[0]["station"],
                         calls[-1]["station"], service, train["source"], "开行日及区间复核" if train["source"] == "railgo" else "逐日开行计划",
                         "、".join("到" if k == "arrive" else "发" for k in sorted(stop.get("checks", {}))), uid, j+1])
    trains.sort(key=lambda t: next(s["arrive"] or s["depart"] for s in t["stops"] if s["in_scope"]))
    assert all(not any(s["in_scope"] for s in t["stops"]) for t in boundary)
    rows.sort(key=lambda row: (row[1] or row[2], row[0], row[3]))
    counts = Counter(r[0] for r in rows)
    expected = {"2026-11-22": (618, 4106, 3753, 3748, 10), "2026-12-25": (603, 4051, 3709, 3700, 7),
                LAST: (634, 4079, 3719, 3715, 11)}
    assert len(counts) == 79 and len(STATIONS) == 97
    assert (len(trains), len(rows), arrivals, departures, len(boundary)) == expected[day]
    obj = dict(date=day, timezone="Asia/Shanghai", as_of="2026-12-26", kind="passenger_plan_draft",
               notice=NOTICE if "compass" in SPECS[day]["sources"] else "历史客运计划时刻，仅供回放参考。",
               sources=dict(SPECS[day]["sources"]), station_counts={n: counts.get(n) for n in STATIONS}, trains=trains)
    if day == LAST:
        obj["supplement_checked"] = "2026-12-27"
        obj["sources"].update(railgo="https://api.railgo.dev/", qunar="https://train.qunar.com/")
    buf = io.StringIO(newline="")
    w = csv.writer(buf)
    w.writerow(["本站", "计划到达", "计划开车", "全程车次号集合", "始发站", "终到站", "始发日期",
                "时刻来源", "行程核对依据", "本站额外核对字段", "行程ID", "站序"])
    header = buf.getvalue()
    w.writerows(rows)
    directory = out / day
    if not check:
        directory.mkdir(parents=True, exist_ok=True)
    files = {"timetable.json": encode(obj, 2), "stations.csv": buf.getvalue().encode("utf-8-sig"),
             "boundary.json": encode(boundary, 2), "differences.json": encode(differences, 2),
             "codes.json": encode(boarding_numbers(day, trains, boundary))}
    if day == LAST:
        baseline = [r for r in rows if r[7] != "railgo"]
        assert len(baseline) == 4027 and len({r[10] for r in baseline}) == 623
        assert [sum(str(r[k]).startswith(day) for r in baseline) for k in (1, 2)] == [3675, 3672]
        clean = io.StringIO(newline="")
        clean.write(header)
        csv.writer(clean).writerows(baseline)
        files["stations-baseline.csv"] = clean.getvalue().encode("utf-8-sig")
    for name, data in files.items():
        f = directory / name
        if check:
            if f.read_bytes() != data:
                raise ValueError(f"Outdated generated file: {f}")
        else:
            f.write_bytes(data)
    print(day, len(trains), len(counts), len(rows), arrivals, departures, Counter(t["source"] for t in trains),
          "differences", len(differences), "boundary", len(boundary), [t["codes"] for t in boundary])


def validate_sources():
    station_rows = read(SOURCES / "stations-extra.json")["station_name"]
    assert {r[0]: r[1] for r in station_rows} == {n: s["code"] for n, s in STATIONS.items()}
    assert len({s["code"] for s in STATIONS.values()}) == 97
    conflicts = read(SOURCES / "timetable-disputes.json")
    assert {day: {r["codes"][0] for r in rows}
            for day, rows in conflicts["omitted_panorama"].items()} == OMIT
    for calendar in conflicts["gtfs_days"].values():
        assert not any("20261122" in calendar[c]["calendar"] for c in PINGTAN if c in calendar)
    for name, expected in read(SOURCES / "timetable-inputs.json").items():
        blob = (SOURCES / name).read_bytes()
        if name.endswith(".gz"):
            blob = gzip.decompress(blob)
        if sha256(blob).hexdigest() != expected:
            raise ValueError("Unrecognized input " + name)


def verify_archive(day, value):
    if sha256(value).hexdigest() != SPECS[day]["archive_sha256"]:
        raise ValueError("Unexpected regional extract " + day)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh", action="store_true", help="Re-extract from pinned national releases")
    parser.add_argument("--check", action="store_true", help="Compare generated files without modifying them")
    parser.add_argument("--cache", type=Path, default=ROOT / ".cache")
    parser.add_argument("--out", type=Path, default=ROOT / "data")
    parser.add_argument("--date", choices=SPECS)
    args = parser.parse_args()
    if not __debug__:
        raise SystemExit("Validation requires Python without -O")
    validate_sources()
    for day in SPECS:
        if args.date is not None and day != args.date:
            continue
        f = SOURCES / f"timetable-{day}.json.gz"
        if args.refresh:
            value = encode(extract(day, args.cache))

        else:
            value = gzip.decompress(f.read_bytes())
        verify_archive(day, value)
        if args.refresh and not args.check:
            f.write_bytes(gzip.compress(value, mtime=0))
        export(day, json.loads(value), args.out, args.check)

