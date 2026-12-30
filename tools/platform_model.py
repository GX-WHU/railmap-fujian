"""Build the three Fujian platform replays without contacting an online service."""
from collections import Counter, defaultdict
from datetime import datetime
from difflib import SequenceMatcher
from hashlib import sha256
from pathlib import Path
import argparse
import csv
import gzip
import io
import json
import re

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "sources"
DATES = ("2026-11-22", "2026-12-25", "2027-01-01")
BASE = "2026-12-26"
CRH = "Open CRH Tracker"
EMU = "中国动车组"


def load(path):
    return json.loads(path.read_bytes())


def compact(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"))


def norm(name):
    return "".join(name.split())


def extract(folder):
    """Only the services starting on Dec 26 from the pinned national schedule."""
    spec = load(SRC / "snapshots-20261226.json")
    def read(tag):
        name = f"linkboyx{tag}.json"
        buf = (folder / name).read_bytes()
        if sha256(buf).hexdigest() != spec[name]["sha256"]:
            raise ValueError(name)
        return json.loads(buf)
    idx = read("meta")["dates"].index(BASE)
    places = {i:norm(t[0]) for i,t in enumerate(read("stations")["rows"])}
    stations = load(SRC / "stations.json")
    out = {}
    for tid, main, aliases, _, dates, flat in read("trains")["rows"]:
        if idx not in dates:
            continue
        stops = [[places[flat[i]], flat[i+1], flat[i+2]] for i in range(0,len(flat),5)]
        if not any(s[0] in stations for s in stops):
            continue
        stops[0][1] = stops[-1][2] = None
        out[tid] = [list(dict.fromkeys([main]+(aliases.split("/") if aliases else []))), stops]
    return out


def delta_seconds(value, zero):
    return None if not value else int((datetime.fromisoformat(value) - zero).total_seconds())


def minute(time):
    if time is None or time in ("始发","终到"):
        return None
    if "T" in time:
        time = time[11:16]
    h, m = map(int, time.split(":"))
    return h*60+m


def clock(t):
    return t % 1440 if t is not None else None


class References(defaultdict):
    def __init__(self):
        super().__init__(list)
        self.unavailable = {}
        self.confirmed = set()


def reference_tables(archive, boards, crh):
    """Bind an observed face to a unique Dec 26 or (fallback) Dec 25 call."""
    refs = References()
    # A timetable entry alone cannot supply a face. Keep that distinction
    # even when the old service has the same number and identical times.
    for codes,seq in archive.values():
        for n,a,b in seq:
            for code in codes:
                key = n,seq[0][0],seq[-1][0],clock(a),clock(b),code
                refs.unavailable[key] = "12/26 时刻表有同号同刻停站，站台摘录缺少对应面号"
    archive = archive.copy()
    day = "2026-12-25"
    timetable = load(ROOT/"data"/day/"timetable.json")
    for t in timetable["trains"]:
        zero = datetime.fromisoformat(t["service_date"]+"T00:00+08:00")
        def m(s):
            return delta_seconds(s,zero)//60 if s else None
        seq = [(norm(s["station"]),m(s["arrive"]),m(s["depart"])) for s in t["stops"]]
        archive["25-"+t["id"]] = (t["codes"],seq)
    lookup = defaultdict(list)
    for tid,(codes,seq) in archive.items():
        for k,(n,a,b) in enumerate(seq):
            key = n,seq[0][0],seq[-1][0],clock(a),clock(b)
            lookup[key].append((tid,k,set(codes)))
    bound = defaultdict(list)
    summary = Counter()

    def bind(n, codes, start, end, a, b, p, source, name, idx):
        if not re.fullmatch(r"[1-9]\d?", p):
            return
        key = n,norm(start),norm(end),minute(a),minute(b)
        matches = [(tid,k) for tid,k,labels in lookup[key] if set(codes) & labels]
        primary = [k for k in matches if not k[0].startswith("25-")]
        matches = primary or matches
        if len(matches)!=1:
            summary[name+" 无唯一底本"] += 1
            if name==CRH:
                for code in codes:
                    refs.unavailable[(*key,code)] = "站台摘录有同号同刻记录，未能唯一对应旧图行程"
            return
        if name==CRH:
            for code in archive[matches[0][0]][0]:
                refs.unavailable.pop((*key,code),None)
        bound[matches[0]].append((p, source, name, idx))
    for n,board in crh.items():
        for idx,(codes,start,end,a,b,p,updated) in enumerate(board["rows"]):
            if not updated or updated[:10] > BASE:
                summary["超出资料截止日"] += 1
                continue
            bind(n,codes,start,end,a,b,p,board["url"],CRH,idx)
    for n,board in boards.items():
        for idx,(labels,start,end,a,b,p) in enumerate(board["rows"]):
            bind(n,labels.split("/"),start,end,a,b,p,board["url"],EMU,idx)
    for (tid,k),values in bound.items():
        repeats = sum(r[2]==CRH for r in values)-1
        if repeats>0:
            summary["重复站次"] += repeats
        codes,seq = archive[tid]
        n,a,b = seq[k]
        issue = None
        if len({r[0] for r in values}) != 1:
            issue = "站台来源不一致"
        elif not any(r[2]==CRH for r in values):
            # China EMU does not carry an update timestamp for each row.
            issue = "无截止日前更新记录"
        if issue:
            summary[issue] += 1
            for code in codes:
                refs.unavailable[n,seq[0][0],seq[-1][0],clock(a),clock(b),code] = issue
            continue
        refs.confirmed.add((tid,k))
        p,url,name,idx = values[0]
        sources = list(dict.fromkeys(r[2] for r in values))
        # The same information may have been distributed by both sites.
        summary[" + ".join(sources)] += 1
        key = n,seq[0][0],seq[-1][0],a is None,b is None
        refs[key].append((tid,k,codes,seq,p,url,name,idx))
    alternatives = defaultdict(list)
    for (n,start,end,origin,terminal),rows in refs.items():
        alternatives[n,origin,terminal].extend(rows)
    refs.update(alternatives)
    print("12/26 + 12/25", dict(summary))
    return refs,summary


def compare(codes, seq, k, old, corroborated=False):
    tid,j,labels,prev,*_ = old
    _,a,b = seq[k]
    # Preserve date offsets from the train's origin, including after midnight.
    diff = deviation(seq[k],prev[j])
    if diff>10:
        return
    names = [s[0] for s in seq]
    before = [s[0] for s in prev]
    neighbors = ((a is None or names[k-1]==before[j-1]) and
                 (b is None or names[k+1]==before[j+1]))
    same_code = bool(set(codes)&set(labels))
    # Anchor the common station when matching repeated names and loops.
    matches = [(k,j)]
    for x,y,u,v in ((0,k,0,j),(k+1,len(seq),j+1,len(prev))):
        matcher = SequenceMatcher(None,names[x:y],before[u:v],autojunk=False)
        for l,r,size in matcher.get_matching_blocks():
            matches.extend((x+l+t,u+r+t) for t in range(size))
    total = max(len(names),len(before))
    def point(s):
        return s[1] if s[1] is not None else s[2]
    close = sum(abs(point(seq[l])-point(prev[r]))<=10 for l,r in matches)
    endpoints = (names[0]==before[0])+(names[-1]==before[-1])
    if endpoints==1:
        if not (diff<=5 and (neighbors or same_code or corroborated) and
                len(matches)*10>=total*7 and close*10>=total*6 and close>=3):
            return
        quality = "similar"
    elif not diff and neighbors:
        quality = "reference"
    elif (len(matches)*10 >= total*7 and close*10 >= total*6 and
          (neighbors or diff<=5 or same_code or corroborated)):
        quality = "similar"
    else:
        return
    score = (quality=="reference",endpoints,same_code,-diff,neighbors,close/total,len(matches)/total)
    return score,quality,diff,neighbors


def nomination(t,k,seq,refs):
    n,a,b = seq[k]
    key = n,seq[0][0],seq[-1][0],a is None,b is None
    candidates = []
    for old in refs.get(key,()):
        result = compare(t["codes"],seq,k,old)
        if result:
            candidates.append((result,old))
    if not candidates:
        for old in refs.get((n,a is None,b is None),()):
            prev = old[3]
            if (seq[0][0]==prev[0][0]) == (seq[-1][0]==prev[-1][0]):
                continue
            result = compare(t["codes"],seq,k,old)
            if result:
                candidates.append((result,old))
    if not candidates:
        return None, ""
    candidates.sort(key=lambda r:r[0][0], reverse=True)
    (score,quality,diff,neighbors),old = candidates[0]
    if len(candidates)>1 and candidates[1][0][0]==score:
        return None,"相似行程无法唯一识别"
    reason = "首末站、相邻停站及本站时刻一致" if quality=="reference" else (
        ("首末站一致" if score[1]==2 else "一端起讫站有变化") +
        f"，本站时差 {diff} 分钟" + ("，相邻站有变化" if not neighbors else ""))
    return (score,reference_detail(old,quality,reason)),None


def reference_detail(old,quality,reason):
    tid,j,codes,_,p,url,name,idx = old
    edition = "12/25" if tid.startswith("25-") else "12/26"
    note = f"{name} · {edition} {codes[0]} 对照，{reason}"
    return dict(p=p,quality=quality,source=url,note=note,ref=f"{tid}/{j}",refRow=idx)


def build_calls(trains, day, refs):
    zero = datetime.fromisoformat(day+"T00:00+08:00")
    calls = defaultdict(list)
    journeys = {}
    for t in trains:
        offset = (zero.date()-datetime.fromisoformat(t["service_date"]).date()).days*1440
        stops = t["stops"]
        def m(s):
            return delta_seconds(s,zero)//60+offset if s else None
        seq = [(norm(s["station"]),m(s["arrive"]),m(s["depart"])) for s in stops]
        journeys[t["id"]] = (t["codes"],seq)
        for k,s in enumerate(stops):
            if not s["in_scope"]:
                continue
            a,b = (delta_seconds(s[f],zero) for f in ("arrive","depart"))
            # A short stay keeps a single event visible. Origin/terminal extensions
            # are provisional, shortened if a neighboring reference needs the lane.
            start = max(0, a if a is not None else b-600)
            end = min(86400, b if b is not None else a+300)
            if end==start:
                end = min(86400,start+30)
            core_a = max(start,b-30) if a is None else start
            core_b = min(end,a+30) if b is None else end
            assert 0<=start<=core_a<core_b<=end<=86400, (t["id"],s)
            match,reason = nomination(t,k,seq,refs)
            row = dict(id=t["id"],k=k,code="/".join(t["codes"]),a=a,b=b,start=start,end=end,
                       p="",quality="estimate",source="",note=reason or "")
            calls[s["station"]].append([row,core_a,core_b,match,t["service_date"]])
    for group in calls.values():
        resolve(group)
    supplement(calls,journeys,refs)
    return calls


def resolve(calls):
    matched = defaultdict(list)
    def reject(item, reason):
        item[3] = None
        item[0]["note"] = reason
    for item in calls:
        if item[3]:
            matched[item[4],item[3][1]["ref"]].append(item)
    # Each old service call may support at most one call per origin day.
    for group in matched.values():
        group.sort(key=lambda item:item[3][0],reverse=True)
        tied = len(group)>1 and group[0][3][0]==group[1][3][0]
        for item in group[0 if tied else 1:]:
            reject(item, "同一参考站次对应多趟列车")
    faces = defaultdict(list)
    for item in calls:
        if item[3]:
            faces[item[3][1]["p"]].append(item)
    for group in faces.values():
        group.sort(key=lambda item:item[1])
        dropped = set()
        for i,left in enumerate(group):
            for j in range(i+1,len(group)):
                right = group[j]
                if left[2]<=right[1]:
                    break
                if left[3][0] <= right[3][0]:
                    dropped.add(i)
                if left[3][0] >= right[3][0]:
                    dropped.add(j)
        for i in dropped:
            reject(group[i],"参考站台与其他到发冲突")
        safe = [item for item in group if item[3]]
        for left,right in zip(safe,safe[1:]):
            if left[0]["end"]>right[0]["start"]:
                cut = (left[2]+right[1])//2
                left[0]["end"] = min(left[0]["end"],cut)
                right[0]["start"] = max(right[0]["start"],cut)


def deviation(s,t):
    # Times are minutes since each train's own origin day, never modulo 24 h.
    if any((a is None)!=(b is None) for a,b in zip(s[1:],t[1:])):
        return float("inf")
    return max(abs(a-b) for a,b in zip(s[1:],t[1:]) if a is not None)


def local_run(seq,k,prev,j):
    """Same continuous timed stops including both neighbors, up to a common end."""
    left = right = 0
    for step in (-1,1):
        x,y = k+step,j+step
        while 0<=x<len(seq) and 0<=y<len(prev) and seq[x][0]==prev[y][0] and deviation(seq[x],prev[y])<=5:
            if step<0:
                left += 1
            else:
                right += 1
            x,y = x+step,y+step
    if (k and not left) or (k+1<len(seq) and not right):
        return 0
    if k==j==left or len(seq)-k==len(prev)-j==right+1:
        return left+right+1
    return 0


def extra_candidate(codes,seq,k,refs,support):
    n,a,b = seq[k]
    start,end = seq[0][0],seq[-1][0]
    key = n,start,end,clock(a),clock(b)
    for code in codes:
        if (*key,code) in refs.unavailable:
            return None,refs.unavailable[(*key,code)]
    options = []
    same = []
    for old in refs.get((n,a is None,b is None),()):
        tid,j,labels,prev = old[:4]
        ends = (start==prev[0][0])+(end==prev[-1][0])
        if not ends:
            continue
        diff = deviation(seq[k],prev[j])
        if ends==2:
            same.append(diff)
        if diff>(10 if ends==2 else 5) or (support and set(support)!={tid}):
            continue
        witnesses = support.get(tid,())
        if any((x-k)*(y-j)<=0 for x,y,_ in witnesses):
            continue
        count = len({s for x,y,s in witnesses if s!=n})
        length = local_run(seq,k,prev,j) if diff<=5 else 0
        if count>=4 and compare(codes,seq,k,old,corroborated=True):
            reason = f"沿途另有 {count} 站对应同一旧行程"
        elif length>=6:
            reason = f"含本站连续 {length} 站同序，到发各相差不超过 5 分钟"
        elif (ends==2 and (a is None or b is None) and set(codes)&set(labels)
              and deviation(seq[0],prev[0])==deviation(seq[-1],prev[-1])==0
              and (tid,0) in refs.confirmed and (tid,len(prev)-1) in refs.confirmed
              and SequenceMatcher(None,[s[0] for s in seq],[s[0] for s in prev],autojunk=False).ratio()>=.75):
            reason = "车号及首末站时刻一致，两端均有站台记录，中途停站有变化"
        else:
            continue
        options.append(reference_detail(old,"similar",f"{reason}，本站最大时差 {diff} 分钟"))
    if len(options)==1:
        return options[0],None
    if options:
        return None,"多条旧行程符合条件，无法唯一匹配"
    if not same:
        return None,"旧图中没有始终站、停站性质都相同的可用面号，其他行程证据不足"
    diff = min(same)
    if diff>10:
        return None,f"旧图中始终站相同的记录，本站到发时刻最少相差 {diff} 分钟，超过 10 分钟"
    return None,f"旧图中始终站相同的记录，本站到发时刻最少相差 {diff} 分钟，沿途停站或时刻证据不足"


def supplement(calls,journeys,refs):
    """Freeze accepted calls first. New suggestions cannot serve as witnesses."""
    support = defaultdict(lambda:defaultdict(list))
    taken = set()
    for n,group in calls.items():
        for row,_,_,match,day in group:
            if match:
                ref = match[1]["ref"]
                tid,j = ref.rsplit("/",1)
                support[row["id"]][tid].append((row["k"],int(j),n))
                taken.add((day,ref))
    for group in calls.values():
        proposed = []
        busy = defaultdict(list)
        for item in group:
            row,_,_,match,day = item
            if match:
                busy[match[1]["p"]].append(row)
                continue
            if row["note"]:  # Never reconsider a conflict or tie.
                continue
            tid = row["id"]
            detail,note = extra_candidate(*journeys[tid],row["k"],refs,support[tid])
            if not detail:
                row["note"] = note
            elif (day,detail["ref"]) in taken:
                row["note"] = "旧图站次已对应其他列车，不能重复引用"
            else:
                proposed.append((item,detail))
        shared = Counter((item[4],d["ref"]) for item,d in proposed)
        # Reject both sides of any new ambiguity, independently of input order.
        for item,d in proposed:
            busy[d["p"]].append(item[0])
        for item,d in proposed:
            row = item[0]
            if shared[item[4],d["ref"]]>1:
                row["note"] = "同一旧图站次有多个候选车次"
            elif any(r is not row and r["end"]>row["start"] and row["end"]>r["start"] for r in busy[d["p"]]):
                row["note"] = "相近站台与其他列车的占用时间重叠"
            else:
                item[3] = ((),d)


def allocate(calls):
    virtual = []
    lanes = set()
    rows = []
    for row,_,_,match,_ in sorted(calls,key=lambda item:(item[0]["start"],item[0]["id"],item[0]["k"])):
        if match:
            row.update(match[1])
            lanes.add(row["p"])
        else:
            i = next((i for i,until in enumerate(virtual) if until<=row["start"]),len(virtual))
            if i==len(virtual):
                virtual.append(0)
            virtual[i] = row["end"]
            row["p"] = f"模拟{i+1}"
            assert row["note"]
            row["note"] += "。M 行仅用于展示停站。"
        rows.append(row)
    return sorted(lanes,key=int)+[f"模拟{i+1}" for i in range(len(virtual))],rows


def build(day,refs,boards,writer):
    data = load(ROOT/"data"/day/"timetable.json")
    assert data["date"]==day
    calls = build_calls(data["trains"],day,refs)
    out = {}
    counts = Counter()
    for n,count in data["station_counts"].items():
        lanes, rows = allocate(calls[n])
        assert len(rows)==(count or 0)
        info = dict(lanes=lanes,rows=rows)
        if n in boards and boards[n].get("dimensions"):
            info.update(dimensions=boards[n]["dimensions"],groups=boards[n].get("groups",[]),
                        scaleSource=boards[n]["url"])
        out[n] = info
        seen = {}
        for row in rows:
            p = row["p"]
            assert 0<=seen.get(p,0)<=row["start"]<row["end"]<=86400
            seen[p] = row["end"]
            counts[row["quality"]] += 1
            writer.writerow([day,n,row["code"],row["id"],row["k"]+1,row["a"],row["b"],
                             row["start"],row["end"],p,row["quality"],row["note"],row["source"],
                             row.get("ref"),row.get("refRow")])
    assert sum(counts.values())==sum(len(i) for i in calls.values())
    print(day,sum(counts.values()),dict(counts))
    return {"date":day,"stations":out,"counts":counts}


def package(doc):
    """Encode each repeated string once and materialize the rows when the date loads."""
    tokens = []
    index = {}
    def code(s):
        if s not in index:
            index[s] = len(tokens)
            tokens.append(s)
        return index[s]
    packed = {}
    for name,station in doc["stations"].items():
        rows = []
        for r in station["rows"]:
            rows.append([code(r["id"]),r["k"],code(r["code"]),r["a"],r["b"],r["start"],r["end"],
                         code(r["p"]),code(r["quality"]),code(r["source"]),code(r["note"])])
        packed[name] = dict(station,rows=rows)
    raw = dict(doc,stations=packed)
    js = """window.PLATFORMS=((t,d)=>{
  for(const station of Object.values(d.stations)){
    station.rows=station.rows.map(r=>({id:t[r[0]],k:r[1],code:t[r[2]],a:r[3],b:r[4],
      start:r[5],end:r[6],p:t[r[7]],quality:t[r[8]],source:t[r[9]],note:t[r[10]]}));
  }
  return d;
})("""
    return js+compact(tokens)+","+compact(raw)+");\n"


def report(docs,crh,boards,summary):
    read = sum(p[2] for n in crh.values() for p in n["pages"])
    rows = sum(len(i["rows"]) for i in crh.values())
    emu = sum(len(i["rows"]) for i in boards.values())
    total = sum(sum(d["counts"].values()) for d in docs)
    table = []
    for doc in docs:
        c = doc["counts"]
        count = sum(c.values())
        share = (c['reference']+c['similar'])/count
        table.append(f"| {doc['date']} | {count:,} | {c['reference']:,} | {c['similar']:,} | {c['estimate']:,} | {share:.1%} |")
    lines = [
        "# 福建铁路站台参考与占用模拟",
        "",
        "**三版共 "+f"{total:,}"+" 个客运站次。没有取得对应回放日的完整实占站台表。** 数字站台来自旧图对照，CSV 中的“模拟1、模拟2”对应图中 M1、M2，分开展示时段重叠且面号待核的计划停站。[站场布局](站场布局.md)单独核验。虚线只表示位置未明的列车。",
        "",
        "| 计划日期 | 全部站次 | 参考 | 相近 | 面号待核 | 有参考资料占比 |",
        "|---|---:|---:|---:|---:|---:|",
        *table,
        "",
        "[逐站次核验表](站台逐次核验.csv)里保留站序、占用区间、筛选原因、参考车次、来源和原始摘录下标。时间为北京时间，从回放日 00:00:00 起计秒，负数或不小于 86,400 表示跨日。",
        "",
        "**[站内通过和站外绕行](跨站通过.md)** 另按轨道及运行时间推算。与独立正线对应的通过行复用站场轨道，其他通过记录单列虚线。两者均不计入客运停车。",
        "",
        "## 来源与时间",
        "",
        f"- [Open CRH Tracker](https://crh.lihugang.top/docs/api) 提供按站分页的公开时刻表。2026 年 12 月 27 日凌晨查询，合计 {read:,} 行，其中 {rows:,} 行有正整数站台号。[本地摘录](../sources/platform-crh.json)保留站名、页游标、车次、始终站、到发时间、站台和源记录更新时间。逐条核对更新时间，排除 12 月 26 日后更新的 {summary['超出资料截止日']} 条。接口随时间滚动，回看请用本地摘录。接口更新时间无法证明每个站台字段的首次发布时间。",
        f"- 用车次、站名和时刻回查时，{summary[CRH+' 无唯一底本']} 行找不到唯一底本，复号等重复行合并了 {summary['重复站次']} 条。候选站次若出现互相矛盾的站台号，整组不采用。",
        f"- [中国动车组](https://www.china-emu.cn/RailRoads/Station/?Station=福州)提供部分站台参考和站场规模。[本站摘录](../sources/platform-boards.json)有 {emu} 条带站台号的记录，缺逐条更新时间，限于交叉核对。与上述资料相符 {summary[CRH+' + '+EMU]} 个对照站次，有 {summary['站台来源不一致']} 个站次的站台值冲突并已排除。来源可能共享上游数据。站场规模为该网站描述，可能有漏项，不据此补齐站台号。",
        "- [12 月 26 日对照表](../sources/platform-anchors.json.gz)取自[固定的铁路全景快照](../sources/snapshots-20261226.json)，仅含该日始发且有福建停站的行程。找不到对应时，尝试[12 月 25 日版](../data/2026-12-25/timetable.json)中收录的行程。两者均要求参考号码、首末站名、本站名、到发分钟和始发、经停、终到性质能唯一对应。采信的数字仅来自有截止日前更新记录的 Open CRH Tracker。",
        "",
        "## 如何匹配",
        "",
        "1. 按行程 ID 和完整停站表中的站序识别站次。比较相对于各趟始发日的分钟数，保留跨日偏移。环线首站和终站分开匹配。",
        "2. 参考要求首末站、相邻停站、本站到发时刻和停站性质一致。调图可能换号，号码相同不足以单独匹配。",
        "3. 首轮相近匹配要求同序停站数至少为较长行程的 70%，其中时差不超过 10 分钟的站数至少为较长行程的 60%。首末站相同的候选本站时差最多 10 分钟，并需相邻站相同、车号有交集或本站时差不超过 5 分钟。仅一端起讫站相同时，本站时差最多 5 分钟，至少 3 站相近，且相邻站相同或车号有交集。",
        "4. 先比对首末站都相同的行程。按匹配类型、车号、本站时差、邻站和全程相符度排序。相同得分无法消歧或站台时段冲突时，放弃无法确定的数字。一个对照站次在同一始发日最多使用一次。",
        "5. 第二轮仅处理首轮没有候选的站次，保留首轮分配、歧义和冲突判定。三种补证方式只给出“相近”，均须有本站的旧图面号。任何已匹配的其他站均须指向同一旧行程且与本站先后顺序一致。不能循环使用新推断作证，不能重复引用、挤占已有站台或采用多个候选。",
        "   - 沿途至少 4 个其他站在首轮对应同一旧行程，可替代车号或邻站一致的要求。保留第 3 条全程相似比例及 10 分钟、5 分钟时差限制。",
        "   - 自相同起点或至相同终点，含本站及相邻停站连续至少 6 站同序，各站到发分别相差不超过 5 分钟。适用于远端改线或行程延长。",
        "   - 仅限始发或终到。车号有交集，首末站名与两端时刻完全相同，首末站都有旧图站台记录。同序站数除以两行程平均站数至少为 75%。",
        "6. 经停从到达计至开出。始发前暂取 10 分钟，终到后暂取 5 分钟，同一站台有相邻事件时缩短。按左闭右开区间截到回放日。面号待核的停站按时间顺序放入首个空闲 M 行。行数取决于全天重叠的图示时段，空行仍然保留。勾选「仅有来源」可隐藏这些行。站次明细及核验表分别标出缺少面号、超出时差、证据不足或冲突等原因。",
        "",
        "## 分站核对",
        "",
        "各日期栏为有参考资料站次 / 全部站次。末列为原网站的历史摘录，包含规划或局部场区，与本站绘图口径可能不同。当前图示及差异见[逐站站场表](站场布局.md)。",
        "",
        "| 车站 | 11 月 22 日 | 12 月 25 日 | 1 月 1 日 | 原站场摘录 |",
        "|---|---:|---:|---:|---|"
    ]
    for name in docs[-1]["stations"]:
        counts = []
        for doc in docs:
            rows = doc["stations"][name]["rows"]
            matched = sum(r["quality"]!="estimate" for r in rows)
            counts.append(f"{matched} / {len(rows)}" if rows else "—")
        b = boards.get(name,{})
        fields = b.get("dimensions",{})
        text = "、".join(n+" "+s for n,s in b.get("groups",[]))
        if not text and fields.get("站台数") and fields.get("股道数"):
            text = f"{fields['站台数']} 台 {fields['股道数']} 线"
        info = f"[{text}]({b['url']})" if text else "—"
        lines.append("| "+" | ".join([name,*counts,info])+" |")
    lines.extend([
        "",
        "## 重建和验证",
        "",
        "在项目根目录执行以下命令。默认只使用本地资料。",
        "",
        "```powershell",
        "python -B tools/platform_model.py",
        "python -B tools/platform_model.py --check",
        "node tests/platforms.cjs",
        "```",
        "",
        "指定 `--extract .cache/20261226` 可以从经 SHA-256 验证的原始铁路全景数据重新提取对照表。独立的 `tools/platform_crh.py` 和 `tools/platform_boards.py` 用于联网采集新资料。更新前请另存原版，重新核对新旧日期、来源和口径。原始摘录行号以零为起点，对应来源 JSON 中该站的 rows 数组。",
        ""
    ])
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check",action="store_true")
    parser.add_argument("--extract",type=Path,help="directory containing the three pinned linkboyx files")
    args = parser.parse_args()
    def output(path,buf):
        if args.check:
            if path.read_bytes()!=buf:
                raise ValueError(f"Out of date: {path}")
        else:
            path.write_bytes(buf)
    archive = SRC/"platform-anchors.json.gz"
    if args.extract:
        extracted = extract(args.extract)
        if args.check:
            if extracted!=json.loads(gzip.decompress(archive.read_bytes())):
                raise ValueError("12/26 archive mismatch")
        else:
            archive.write_bytes(gzip.compress(compact(extracted).encode("utf8"),mtime=0))
    anchors = json.loads(gzip.decompress(archive.read_bytes()))
    boards = load(SRC / "platform-boards.json")
    crh = load(SRC / "platform-crh.json")
    refs,summary = reference_tables(anchors,boards,crh)
    docs = []
    f = io.StringIO(newline="")
    writer = csv.writer(f)
    writer.writerow(["日期","车站","车次","行程ID","全程站序","到达秒","出发秒","模拟起秒","模拟止秒",
                     "站台或模拟通道","依据分类","说明","查询地址","对照行程及零基站序","站台摘录行号（从零起）"])
    for day in DATES:
        doc = build(day,refs,boards,writer)
        docs.append(doc)
        script = package(doc)
        output(ROOT/"web"/f"platform-{day}.js",script.encode("utf8"))
    output(ROOT/"docs"/"站台核对.md",report(docs,crh,boards,summary).encode("utf8"))
    output(ROOT/"docs"/"站台逐次核验.csv",f.getvalue().encode("utf-8-sig"))


if __name__=="__main__":
    main()
