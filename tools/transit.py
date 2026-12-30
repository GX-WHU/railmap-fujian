"""Build the through-only overlay from the same national snapshots as build_schedule."""
import argparse
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from hashlib import sha256
from pathlib import Path

from build_schedule import LAST, ROOT, SOURCES, SPECS, STATIONS, encode, read, read_gtfs

EVIDENCE = SOURCES / "transit-evidence.json"
COORDS = SOURCES / "transit-coords.json"
DIGESTS = {
    EVIDENCE: "360e44a0e3c7f6857527fd49649a024b8e04ba8303fc6ed6cbc26fec4ae16245",
    COORDS: "b192fe6e0a4481f2bb5b3490c8cabc56371d0536ff9fdffd4d4c5ce3bf0a8cf6",
}
NODES = ("杭州东 杭州南 绍兴北 绍兴东 余姚北 庄桥 宁波 奉化 宁海 三门县 临海 台州西 温岭 雁荡山 "
         "乐清东 乐清 温州北 温州南 瑞安 平阳 苍南 饶平 潮汕 潮阳 普宁 葵潭 陆丰 汕尾 鲘门 惠东南 惠阳 深圳坪山 深圳北 临海南").split()
# These are adjacent *scheduled* stops; the map between them follows the coast.
LEGS = {
    ("宁波", "深圳北"): {"G899", "D913", "D931", "D935", "K931", "K935"},
    ("台州西", "深圳北"): {"D941"},
    ("潮汕", "杭州东"): {"D911", "D933", "K933"},
}
EXPECTED = {"2026-11-22": (7, 7), "2026-12-25": (7, 0), LAST: (3, 3)}


def main_number(tid):
    # The suffix can vary between providers, including GTFS revisions.
    return tid[2:-2].lstrip("0")


def extract(day, folder):
    """Read only pinned files. Preserve alternate versions with a Fujian call."""
    for name, meta in SPECS[day]["files"].items():
        if sha256((folder / name).read_bytes()).hexdigest() != meta["sha256"]:
            raise ValueError("National input checksum mismatch " + name)
    base = date.fromisoformat(day)
    dates = [base - timedelta(days=i) for i in range(5)]
    rows = []
    numbers = set.union(*LEGS.values())

    def add(source, tid, codes, sequence, indices):
        # An old K number can also refer to an unrelated conventional train.
        if not indices:
            return
        sequence = [["".join(n.split()), a if a is not None else b, b if b is not None else a]
                    for n, a, b in sequence]
        sequence[0][1] = sequence[0][2]
        sequence[-1][2] = sequence[-1][1]
        pairs = [(x[0], y[0]) for x, y in zip(sequence, sequence[1:])]
        if not any(pair in LEGS for pair in pairs):
            if main_number(tid) not in numbers or not any(n in STATIONS for n, _, _ in sequence):
                return
        for i in indices:
            offset = 1440*i
            if sequence[-1][1] <= offset or sequence[0][2] >= offset+1440:
                continue
            rows.append([str(dates[i]), source, tid, codes, sequence])

    windows = defaultdict(list)
    for i, start in enumerate(dates):
        prefix = "linkboyx" if day == LAST else min(start, date(2026, 12, 24)).strftime("%m-%d-")
        windows[prefix].append(i)
    for prefix, ids in windows.items():
        stations = read(folder / (prefix + "stations.json"))["rows"]
        dates_in_window = read(folder / (prefix + "meta.json"))["dates"]
        lookup = {dates_in_window.index(str(dates[i])): i for i in ids}
        for tid, label, joint, _, active, flat in read(folder / (prefix + "trains.json"))["rows"]:
            indices = [lookup[j] for j in active if j in lookup]
            if not indices:
                continue
            seq = [(stations[flat[j]][0], flat[j+1], flat[j+2]) for j in range(0, len(flat), 5)]
            codes = list(dict.fromkeys([label] + (joint.split("/") if joint else [])))
            add("panorama", tid, codes, seq, indices)
    if "app.json" in SPECS[day]["files"]:
        app = read(folder / "app.json")
        if day != LAST:
            app = app["previous"]
        calendar = [set(read(folder / (str(start) + ".json"))) for start in dates]
        for train in app["trains"]:
            indices = [i for i, active in enumerate(calendar) if train["n"] in active]
            seq = [(app["stations"][station][0], a, b) for station, a, b in train["s"]]
            add("compass", train["n"], [train["c"]] + train.get("a", []), seq, indices)
    archive = next(name for name in SPECS[day]["files"] if name.endswith(".zip"))
    for tid, codes, seq, indices in read_gtfs(folder / archive, dates):
        add("gtfs", tid, codes, seq, indices)
    return sorted(rows)


def compile_day(day, raw):
    folder = ROOT / "data" / day
    existing = read(folder / "timetable.json")["trains"] + read(folder / "boundary.json")
    taken = {(t["service_date"], code) for t in existing for code in t["codes"]}
    grouped = defaultdict(dict)
    for start, source, tid, codes, seq in raw:
        group = grouped[start, main_number(tid)]
        assert source not in group, (day, start, tid)
        group[source] = (tid, codes, seq)
    trains = []
    base = datetime.fromisoformat(day)
    for (start, number), group in sorted(grouped.items()):
        if (start, number) in taken:
            # Panorama skips Xiamen North. Both other datasets list it.
            assert day == LAST and number == "K933"
            assert group["compass"][2] == group["gtfs"][2]
            assert any(s[0] == "厦门北" for s in group["compass"][2])
            continue
        src = "compass" if "compass" in group else "panorama"
        tid, _, seq = group[src]
        codes = group["panorama"][1]
        assert codes[0] == number and all(set(c) <= set(codes) for _, c, _ in group.values())
        assert not any(s[0] in STATIONS for s in seq)
        assert all(a <= b for _, a, b in seq)
        assert all(x[2] < y[1] for x, y in zip(seq, seq[1:]))
        assert not any((start, c) in taken for c in codes)
        compare = {s: "full" if seq == other else "differs"
                   for s, (_, _, other) in group.items() if s != src}
        # Require matching calls throughout the journey in at least two files.
        assert "full" in compare.values(), (day, start, tid, compare)
        pairs = [(x[0], y[0]) for x, y in zip(seq, seq[1:])]
        idx, = [i for i, p in enumerate(pairs) if number in LEGS.get(p, ())]
        origin = datetime.fromisoformat(start)
        if not (origin + timedelta(minutes=seq[idx][2]) < base + timedelta(days=1)
                and origin + timedelta(minutes=seq[idx+1][1]) > base):
            continue

        def stamp(t):
            return (origin + timedelta(minutes=t)).isoformat(timespec="minutes") + "+08:00"

        stops = [dict(station=n, arrive=stamp(a) if i else None,
                      depart=stamp(b) if i+1 < len(seq) else None, in_scope=False)
                 for i, (n, a, b) in enumerate(seq)]
        trains.append(dict(codes=codes, source=src, comparisons=compare, id=start+"_"+tid,
                           service_date=start, stops=stops, transit_index=idx))
        taken.update((start, c) for c in codes)
    counts = Counter((base.date()-date.fromisoformat(t["service_date"])).days for t in trains)
    assert (counts[0], counts[1]) == EXPECTED[day] and len(trains) == sum(EXPECTED[day])
    return trains


def output(path, payload, check):
    if check:
        if path.read_bytes() != payload:
            raise ValueError("Rebuild mismatch " + str(path))
    else:
        path.write_bytes(payload)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--extract", nargs=2, type=Path, metavar=("HISTORY", "LATEST"),
                        help="Read the pinned national snapshots from two existing directories")
    args = parser.parse_args()
    if args.extract:
        history, latest = args.extract
        records = {day: extract(day, latest if day == LAST else history) for day in EXPECTED}
        positions = {r[0]: [r[5]/100000, r[6]/100000]
                     for r in read(latest / "linkboyxstations.json")["rows"]}
        output(EVIDENCE, encode(records), args.check)
        output(COORDS, encode({n: positions[n] for n in NODES}), args.check)
    for path, digest in DIGESTS.items():
        if sha256(encode(read(path))).hexdigest() != digest:
            raise ValueError("Source checksum mismatch " + str(path))
    records = read(EVIDENCE)
    for day in EXPECTED:
        trains = compile_day(day, records[day])
        output(ROOT / "data" / day / "transit.json", encode(trains, 2), args.check)
        print(day, len(trains), "transit candidates", len(records[day]), "source records")


if __name__ == "__main__":
    main()
