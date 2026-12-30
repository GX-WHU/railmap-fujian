"use strict";
// The drawing's left platform end is 0 and its right end is 1.
// All platform lengths are in metres. A station name alone selects the
// station default, which never assigns an unknown call to a specific face.
(() => {
  const stations = new Map();

  function record(names, platformM, source, url, faces = "", basis = "站台资料") {
    const info = Object.freeze({platformM, basis, source, url});
    for (const name of names.split(" ")) {
      if (!stations.has(name)) stations.set(name, new Map());
      const table = stations.get(name);
      for (const face of faces.split(" ")) table.set(face, info);
    }
  }

  function outline(name, faces, metres, id, inferred = false) {
    const kind = id < 0 ? "relation" : "way";
    const url = "https://www.openstreetmap.org/" + kind + "/" + Math.abs(id);
    const source = "© OpenStreetMap 贡献者 · 站台轮廓" + (inferred ? "（台面按配线推定）" : "");
    record(name, metres, source, url, faces, "地图量测");
  }

  // Drawing scale only. Published construction dimensions and platform
  // outlines below take priority over this generic scale.
  const dimensions = "https://www.chinatod.com.cn/uploadfile/2024/0428/20240428030216540.pdf#page=34";
  record("", 450, "站台长度待核，按常见动车站台长度绘制", dimensions, "", "绘图参考");

  // Approximate display scales for platforms without surveyed dimensions.
  const hsr = "https://www.nra.gov.cn/jglz/gcjg/fggz/202610/P020261201395785114126.pdf#page=107";
  record("福州南 厦门北 武平", 450, "高速铁路站台设计参考，实际台长待核", hsr, "", "线路估算");
  record("涵江 仙游 惠安 福鼎 福安 霞浦 太姥山", 450, "杭深线 · 参照晋江站",
    "https://www.mnw.cn/jinjiang/lvyou/hcz/643049.html", "", "线路估算");
  record("云霄 漳浦", 450, "厦深段 · 参照角美站设计", "https://m.zz.mnw.cn/news/708721.html", "", "线路估算");
  record("漳州 龙山镇", 550, "龙厦铁路 · 参照南靖站", "https://bkso.baidu.com/item/南靖站/12707946", "", "线路估算");
  record("双洋 漳平西 雁石南", 550, "南龙线 · 参照永安南站原设计",
    "https://bkso.baidu.com/item/永安南站/12700236", "", "线路估算");
  record("安溪东 德化 南安北 永春 冠豸山 宁化 水茜 杨源 大田北 明溪 三元西 清流 建宁南 永安南",
    550, "客货共线铁路站台设计参考，实际台长待核", dimensions, "", "线路估算");
  // 建阳地图只绘出约 201 米和 54 米的轮廓，不据此缩短整座站台。
  record("建阳 武夷山 永定 三元区 漳平 漳州东 安溪 长汀 古田 光泽 蛟洋 闽清 麦园 沙县 永安",
    550, "缺少完整台长资料，按普速车站比例绘制", dimensions, "", "绘图参考");

  const fuping = "https://k.sina.cn/article_5902696937_15fd401e9020002str.html";
  record("长乐", 230, "福平铁路站房招标资料", fuping);
  record("长乐南", 230, "福平铁路站房招标资料 · 原松下站设计", fuping, "", "场区估算");
  record("长乐东 平潭", 450, "福平铁路站房招标资料", fuping);
  record("泉港", 450, "泉港区福厦高铁站项目绩效评价报告",
    "https://www.qg.gov.cn/zwgk/zfxxgkzl/zfbmxxgk/czj/zfxxgkml/yjsgkzl/zfyjsgk/zfjsgk/202407/P020241216359612497513.pdf#page=40");
  record("福清西", 450, "福清西站资料 · 两座侧式站台", "https://tool.huiruisoft.com/train/station/96136.html");
  record("福清", 450, "福州本地宝 · 福清站详情", "https://m.fz.bendibao.com/traffic/37390.shtm");
  record("晋江", 450, "闽南网 · 晋江火车站", "https://www.mnw.cn/jinjiang/lvyou/hcz/643049.html");
  record("闽清北", 450, "闽南网 · 合福高铁沿线车站", "https://m.mnw.cn/news/fz/890270-2.html");
  record("角美", 450, "闽南网 · 角美站规划", "https://m.zz.mnw.cn/news/708721.html", "", "场区估算");
  record("厦门北", 450, "厦门北站资料 · 既有杭深场", "https://wapbaike.baidu.com/item/厦门北站/10985563",
    "1 2 3 4 5 6 7 8 9 10");
  record("南靖", 550, "南靖站资料 · 基本站台与侧式站台", "https://bkso.baidu.com/item/南靖站/12707946");
  record("冠豸山南", 550, "冠豸山南站资料 · 基本站台与中间站台", "https://bkso.baidu.com/item/冠豸山南站/56987162");
  record("上杭", 450, "福建日报 · 龙龙高铁试运行", "https://www.fjdaily.com/app/content/2023-11/24/content_2193882.html");
  record("永安南", 550, "永安南站资料 · 扩建前南龙场", "https://bkso.baidu.com/item/永安南站/12700236", "1 2");
  record("松溪 政和 屏南 周宁 支提山", 550, "衢宁铁路福建段站房建设资料 · 支提山原名蕉城",
    "https://www.sohu.com/a/257344668_99928348");
  record("建瓯东", 550, "南昌铁路 · 站景一体化", "https://m.thepaper.cn/newsDetail_forward_9368767");
  const ningde = "https://zh.wikipedia.org/wiki/宁德站";
  record("宁德", 450, "宁德站资料 · 杭深场", ningde, "1 2 3");
  record("宁德", 500, "宁德站资料 · 衢宁线新增站台", ningde, "4");

  // © OpenStreetMap contributors, ODbL 1.0, 2026-12-25.
  // sources/yard-osm.json → platforms[].length rounded to 5 m.
  // Use signed ids for relations. For unnamed decks compare the order
  // of island and side platforms with web/yard-layouts.js. Outlines can
  // include ramps or omit sections, and are not usable track lengths.
  record("长汀南", 500, "本站三座站台轮廓相近，面号待核", "https://www.openstreetmap.org/way/385141096", "", "场区估算");
  record("建瓯", 465, "本站两座站台轮廓约 459、467 米，面号待核", "https://www.openstreetmap.org/way/836783950", "", "场区估算");
  record("厦门高崎", 515, "本站两座站台轮廓约 518、516 米，面号待核", "https://www.openstreetmap.org/way/365436460", "", "场区估算");
  outline("福州", "1", 510, 372802812);
  outline("福州", "2 3", 510, 372802813);
  outline("福州", "4 5", 510, 372802892);
  outline("福州", "6 7", 510, 372802894);
  outline("福州", "8 9", 510, 372802891);
  outline("福州", "10 11", 510, 372802890);
  outline("福州", "12", 510, 372802893);
  outline("福州南", "1", 455, 835455349, true);
  outline("福州南", "2 3", 480, 835455355, true);
  outline("福州南", "4 5", 485, 835455354, true);
  outline("福州南", "6 7", 485, 835455353, true);
  outline("福州南", "8 9", 485, 835455352, true);
  outline("福州南", "10 11", 485, 835455351, true);
  outline("福州南", "12", 485, 835455350, true);
  outline("福州南", "13", 440, 1212403068);
  outline("连江", "1", 475, -18620813);
  outline("连江", "2 3", 480, -18620814);
  outline("罗源", "1", 450, 1430710234);
  outline("罗源", "2 3", 465, 1430710235);
  outline("永泰", "1", 550, 372804089, true);
  outline("永泰", "2 3", 550, 372804087, true);
  outline("厦门", "1", 500, 365436756, true);
  outline("厦门", "2 3", 500, 365436754, true);
  outline("厦门", "4 5", 500, 365436752, true);
  outline("厦门", "6 7", 500, 365436755, true);
  outline("厦门", "8", 500, 365436753, true);
  outline("诏安", "1", 415, 582468973);
  outline("诏安", "2 3", 415, 582468972);
  outline("莆田", "1", 480, 377474699);
  outline("莆田", "2 3", 480, 377474705);
  outline("莆田", "4 5", 480, 377474702);
  record("莆田", 450, "湄洲日报 · 新建福厦高铁场三座站台",
    "https://m.fznews.com.cn/dsxw/20230214/6O11CO966f.shtml", "6 7 8 9 10");
  outline("泉州", "1", 485, 328910117);
  outline("泉州", "2 3", 485, 328910116);
  outline("泉州", "4 5", 485, 328910115);
  outline("泉州", "6 7", 545, 328910114);
  outline("泉州", "8 9", 550, 1291817456);
  outline("泉州东", "1", 450, 1389272959, true);
  outline("泉州东", "2 3", 450, 1389272960, true);
  outline("泉州南", "1", 450, 1331299494, true);
  outline("泉州南", "2 3", 450, 1331299495, true);
  outline("泉州南", "4 5", 445, 1337964549, true);
  outline("古田会址", "1", 540, 385141253, true);
  outline("古田会址", "2 3", 550, 385141252, true);
  outline("龙岩", "1", 540, 385141547, true);
  outline("龙岩", "2 3", 545, 385141548, true);
  outline("龙岩", "4 5", 545, 385141546, true);
  outline("龙岩", "6 7", 545, 775713777, true);
  outline("龙岩", "8 9", 540, 775713776, true);
  outline("龙岩", "10", 540, 775713775, true);
  outline("建宁县北", "1", 540, 381458030, true);
  outline("建宁县北", "2 3", 540, 381458031, true);
  outline("三明北", "1", 550, 775674319, true);
  outline("三明北", "2 3", 550, 242674965, true);
  outline("三明北", "4 5", 550, 242674962, true);
  outline("三明北", "6 7", 550, 242674957, true);
  outline("三明北", "8 9", 550, 775674320, true);
  outline("三明", "1", 560, 1339086289, true);
  outline("三明", "2 3", 570, 1339086290, true);
  outline("三明", "4 5", 560, 1339086291, true);
  outline("泰宁", "1", 595, 381459080, true);
  outline("泰宁", "2 3", 595, 381459081, true);
  outline("尤溪", "1", 450, 381460393, true);
  outline("尤溪", "2 3", 560, 381460394, true);
  outline("将乐", "1", 545, 381459667, true);
  outline("将乐", "2 3", 540, 381459666, true);
  outline("古田北", "1", 450, 837431159, true);
  outline("古田北", "2", 455, 837431160, true);
  outline("南平市", "1", 445, 376240769, true);
  outline("南平市", "2 3", 445, 376240767, true);
  outline("南平市", "4 5", 445, 376240768, true);
  outline("武夷山北", "1", 450, 376240737, true);
  outline("武夷山北", "2", 450, 376240736, true);
  outline("延平东", "1", 450, 775832014, true);
  outline("延平东", "2 3", 520, 775832015, true);
  outline("延平", "1 2", 450, 376241932, true);
  outline("延平", "3 4", 450, 376241933, true);
  outline("延平西", "1", 555, 949135746);
  outline("延平西", "2 3", 520, 949135747);
  outline("延平西", "4", 460, 949135748);
  outline("建瓯西", "1", 470, 376241585, true);
  outline("建瓯西", "2", 475, 376241584, true);
  outline("邵武", "1", 405, 952723283);
  outline("邵武", "2 3", 310, 952723284);
  outline("来舟", "1", 395, 775845793);
  outline("来舟", "2 3", 460, 949135760);
  outline("顺昌", "1", 395, 952044153, true);

  // A call without a known face uses the median deck length. Do not
  // interpret an unnumbered call as a stop at the first numbered face.
  for (const table of stations.values()) {
    if (table.has("")) continue;
    const edges = [...new Set(table.values())].sort((a,b) => a.platformM - b.platformM);
    const middle = Math.floor(edges.length / 2);
    const metres = (edges[middle].platformM + edges[Math.floor((edges.length-1)/2)].platformM) / 2;
    table.set("", Object.freeze({platformM: Math.round(metres/5)*5, basis: "场区估算",
      source: "台面待核，参照本站已知站台长度中位数", url: edges[middle].url}));
  }

  function platform(name, face) {
    const table = stations.get(name);
    return table?.get(String(face ?? "")) ?? table?.get("") ?? stations.get("").get("");
  }

  // The platform runs from left to right in drawing coordinates. For a reversal
  // the arrival fixes the footprint until the other cab leads the departure.
  const placements = new WeakMap();
  const design = "https://m.fx361.com/news/2020/1217/15244225.html";
  const effectiveLength = "https://www.nra.gov.cn/xxgk/gkml/jgfl/fzs/202109/P020220727442149265844.pdf#page=5";
  const noses = {af:.39, bf:.33, al:.4, two:.34, ice:.26, blue:.32, one:.22, city:.21, five:.25, power:.18};
  // Shape proportions in the side illustration. The cab window is drawn
  // 26% of the way from the start of the sloping nose. No survey is implied.
  const noseRatio = shape => noses[shape] ?? .3;

  function place(name, face, direction, lengthM, trainId, stock) {
    if (direction !== 1 && direction !== -1) throw new RangeError("行车方向应为 1 或 -1");
    if (!Number.isFinite(lengthM) || lengthM <= 0) throw new RangeError("列车长度应为正数，单位为米");
    const refs = typeof window !== "undefined" && window.STOCK_REFS;
    const measured = trainId && refs?.stops?.[[trainId, name, face].join("|")];
    const count = stock?.cars?.length || 0;
    const entry = !stock?.conventional && refs?.boards?.[[name, face, direction, count].join("|")];
    const exact = measured && Math.abs(measured.lengthM - lengthM) < .05;
    const info = exact ? {platformM: measured.platformM, basis: "停车位置资料", url: measured.source}
      : entry ? {platformM: entry.platformM, basis: "停车标资料", url: entry.source} : platform(name, face);
    const {platformM} = info;
    const spare = platformM - lengthM;
    const emu = stock && !stock.conventional && stock.shape !== "power";
    const numbered = /^\d+$/.test(String(face));
    let front = spare / 2, boardM = null, cabM = null, source = null;
    let method = "center", label = "位置待核 · 居中示意";
    if (exact) {
      front = direction === 1 ? spare - measured.leftM : measured.leftM;
      method = "measured";
      label = "按逐车位置资料";
    } else if (spare < 0) {
      method = "overrun";
      label = "编组与台长待核";
    } else if (entry || (numbered && emu && [8,16,17].includes(count))) {
      const endCar = stock.cars[direction === 1 ? count - 1 : 0];
      const calibrated = entry?.cabM?.[stock.model];
      cabM = calibrated ?? endCar.len * noseRatio(stock.shape) * .74;
      if (entry) {
        front = entry.insetM - cabM;
        source = entry.source;
        method = "board";
        label = (entry.counts.length > 1 ? entry.counts.join("/") + " 辆共标" : count + " 辆标") +
          (calibrated == null ? " · 侧窗位置估算" : " · 按标位推算");
      } else if (count === 17 || platformM < 450 || spare / 2 < 15 - cabM) {
        // A 439.9 m set has only 10.1 m of spare platform on a 450 m face.
        // Share that margin without treating its derived cab position as a surveyed sign.
        method = "balanced";
        source = effectiveLength;
        label = count + " 辆 · 两端均留余量估算";
      } else {
        // Typical through-platform design. 15 m refers to the board, never the nose.
        front = 15 - cabM;
        method = "shared";
        source = design;
        label = "8/16 辆共标估算";
      }
      if (method === "board" || method === "shared") {
        const inset = entry?.insetM ?? 15;
        boardM = direction === 1 ? platformM - inset : inset;
      }
    }
    const leftM = exact ? measured.leftM : direction === 1 ? spare - front : front;
    const rightM = spare - leftM;
    const center = (leftM + lengthM / 2) / platformM;
    const headM = direction === 1 ? leftM + lengthM : leftM;
    const tailM = direction === 1 ? leftM : leftM + lengthM;
    const overhang = Math.max(0, -leftM) + Math.max(0, -rightM);
    const powerOnly = method === "overrun" && stock?.cars[0]?.drive && stock?.cars.at(-1)?.drive &&
      stock.cars[0].len >= -leftM && stock.cars.at(-1).len >= -rightM;
    if (powerOnly) label = "两端动力车伸出台面 · 估算";
    if (overhang > .001 && method === "board") label = "停车标与编组冲突 · 待核";
    return {...info, direction, lengthM, center, headM, tailM, leftM, rightM,
      head: headM / platformM, tail: tailM / platformM, span: lengthM / platformM,
      method, boardM, cabM, powerOnly: !!powerOnly, sourceUrl: source, estimated: !exact, overhang, label};
  }

  // A missing roster gets a drawing interval only. It never acquires a model,
  // a car count, a coupling flag or a verified stop board from another train.
  const ranges = new WeakMap();
  function family(tr, stock) {
    const code = tr.codes?.[0] || "";
    if (code.startsWith("Y")) return "tour";
    if (stock.conventional || /^[VNZ]/.test(code) ||
        (tr.day < "2026-11-25" && /^[KT]/.test(code))) return "coach";
    if (stock.shape === "power" || (code[0] === "D" &&
        (tr.day >= "2026-12-28" || Number(code.slice(1)) < 300))) return "power";
    return "emu";
  }

  function prepare(rail, get) {
    const samples = new Map(), pending = [];
    const add = (key, metres) => {
      if (!samples.has(key)) samples.set(key, []);
      samples.get(key).push(metres);
    };
    for (const tr of rail.trains) {
      const m = get(tr);
      const kind = family(tr, m);
      const route = [tr.stops[0][0], tr.stops.at(-1)[0]].sort().join("|");
      const keys = [kind + "|" + route, kind + "|" + m.model.split(" ")[0],
        kind + "|" + tr.codes[0][0], kind];
      if (!m.length) {
        pending.push({tr, m, kind, keys});
      } else if (!m.uncertain) {
        for (const key of keys) add(key, m.length);
      }
    }
    // Use a real sample near the median. Averaging a short set and a long
    // set would produce an intermediate length that neither train has.
    const typical = new Map();
    for (const [key, values] of samples) {
      values.sort((a,b) => a-b);
      typical.set(key, values[(values.length-1)>>1]);
    }
    for (const {tr, m, kind, keys} of pending) {
      const code = tr.codes[0];
      let span, reason;
      if (kind === "tour" && m.model === "25B" && /^Y7[12]\d$/.test(code) &&
          window.STOCK_DATA.region === "wuhan") {
        span = 240;
        reason = "参考武汉环线 Y713 的客车长度";
      } else if (tr.id === "2026-12-31_65000Y119200" && code === "Y1192" &&
          tr.stops[0][0] === "广州白云" && tr.stops.at(-1)[0] === "龙岩") {
        span = 480;
        reason = "参考同日同区间的白云号行程，车次对应待核";
      } else if (kind === "power" && /长编组/.test(m.model)) {
        span = 460;
        reason = "参考同类长编组动集";
      } else {
        const thresholds = [2,3,3,3];
        const chosen = keys.findIndex((key,i) => (samples.get(key)?.length || 0) >= thresholds[i]);
        if (chosen >= 0) {
          span = typical.get(keys[chosen]);
          reason = ["同区间同类列车","同车型","同类同字头列车","同类列车"][chosen] +
            "的参考长度（" + samples.get(keys[chosen]).length + " 趟）";
        } else {
          span = {emu:210,power:230,coach:430,tour:260}[kind];
          reason = "同类列车常见长度示意";
        }
      }
      ranges.set(tr, {span:Math.round(span / 10) * 10, reason, kind});
    }
  }

  function approximate(c, stock, direction) {
    const info = platform(c.name, c.face);
    const {platformM} = info;
    const sample = ranges.get(c.tr);
    const kind = family(c.tr, stock);
    const useSample = sample?.kind === kind;
    const requested = useSample ? sample.span : {emu:210,power:230,coach:430,tour:260}[kind];
    const reason = useSample ? sample.reason : "同类列车常见长度示意";
    // The shaded area is a portion of the platform, not a physical train length.
    const lengthM = Math.min(requested, platformM);
    const spare = platformM - lengthM;
    const towardEnd = kind === "emu" && platformM >= 450 && lengthM < platformM * .9;
    const front = towardEnd ? Math.min(spare / 2, platformM * .025) : spare / 2;
    const leftM = direction === 1 ? spare-front : front;
    const headM = direction === 1 ? leftM+lengthM : leftM;
    const tailM = direction === 1 ? leftM : leftM+lengthM;
    const center = (leftM + lengthM / 2) / platformM;
    return {...info, direction, center, headM, tailM, lengthM, leftM, rightM:spare-leftM,
      head:headM/platformM, tail:tailM/platformM, span:lengthM/platformM, overhang:0,
      method:"range", label:"大致停车范围", reason, boardM:null, cabM:null,
      estimated:true, rough:true, towardEnd};
  }

  function zone(p) {
    if (p.span >= .8) return "覆盖站台大部";
    if (p.center < .4) return "站台左侧";
    if (p.center > .6) return "站台右侧";
    if (p.center < .46) return "中部偏左";
    if (p.center > .54) return "中部偏右";
    return "站台中部";
  }

  function forCall(c, stock) {
    if (!c?.tr || !stock) return null;
    const previous = placements.get(c);
    if (previous?.stock === stock && previous.face === c.face) return previous.position;
    const {arrive, depart} = window.yardDirections(c);
    const direction = c.a == null ? depart : arrive;
    const position = stock.length
      ? place(c.name, c.face, direction, stock.length, c.tr.id, stock)
      : approximate(c, stock, direction);
    position.zone = zone(position);
    position.facePending = !/^\d+$/.test(String(c.face));
    placements.set(c, {stock, face:c.face, position});
    return position;
  }

  const api = Object.freeze({platform, place, forCall, noseRatio, prepare});
  if (typeof window !== "undefined") window.StockStop = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
