"use strict";
window.FREIGHT_DATA={
  region:"fujian",
  events:[
    {date:"2026-11-29",time:null,kind:"中亚班列",origin:"江阴港",destination:"中亚多地",station:"江阴港",action:"发",type:"实录",
     note:"福州首趟汽车散件中亚定制专列，55 个集装箱，经霍尔果斯出境。未公开发车时刻。",source:"https://gzw.fuzhou.gov.cn/zwgk/gqfc/202612/t20261203_5399388.htm"},
    {date:"2026-11-02",time:null,kind:"城际班列",origin:"杏林",destination:"重庆团结村",station:"杏林",action:"发",type:"实录",path:"fj_west",
     note:"首班装载 21 个集装箱，东孚为集结点。未公布发车分钟及出省径路。",source:"https://www.fj.gov.cn/xwdt/tpxx/202611/t20261103_7243704.htm"},
    {date:"2026-09-20",time:null,kind:"中亚班列",origin:"江阴港",destination:"阿克套",station:"江阴港",action:"发",type:"实录",
     note:"福州至哈萨克斯坦阿克套首班，装载汽车配件，经霍尔果斯出境。",source:"https://fq.fjsen.com/wap/2026-09/24/content_32258204.htm"},
    {date:"2026-08-28",time:null,kind:"普通货列",origin:"莆田东",destination:"湄洲湾港区方向",station:"莆田东",action:"发",type:"实录",code:"47709",
     note:"湄洲湾港口铁路支线扩能后开行，报道未列终到站及出发时刻。",source:"https://fjnews.fjsen.com/2026-08/28/content_32243717.htm"},
    {date:"2026-02-17",time:"00:30",kind:"中欧班列",origin:"东孚",destination:"欧洲",station:"东孚",action:"作业",type:"实录",code:"X8218",track:"7道",
     note:"东孚列检作业场 7 道检车，约 1 时启程，经满洲里出境。00:30 为检车现场记录，未披露准确发车分钟。",source:"https://www.news.cn/politics/20260219/d1313c5bc797492a9230b994df0c235c/c.html"},
    {date:"2026-01-06",time:null,kind:"中欧班列",origin:"江阴港",destination:"东欧",station:"江阴港",action:"发",type:"实录",code:"X8218",path:"fj_fuzhou",
     note:"福州新年首班，编组 50 辆，经满洲里出境。未取得具体发车时刻。",source:"https://www.fujian.gov.cn/xwdt/fjyw/202601/t20260107_7072255.htm"},
    {date:"2025-07-22",time:"23:00",kind:"中欧班列",origin:"江阴港",destination:"东欧",station:"江阴港",action:"发",type:"实录",path:"fj_fuzhou",
     note:"装载 45 个集装箱，经满洲里出境。福州日报记为当晚 11 时。",source:"https://www.fuzhou.gov.cn/zwgk/gzdt/rcyw/202507/t20250723_5051185.htm"},
    {date:"2025-06-06",time:null,kind:"中亚班列",origin:"塔什干",destination:"江阴港",station:"江阴港",action:"到",type:"实录",
     note:"首趟中亚回程专列，经霍尔果斯入境，运抵 50 个棉纱集装箱。",source:"https://swt.fj.gov.cn/zgfjzmsyqzq/zwdt/rdgz/202506/t20250609_6958669.htm"},
    {date:"2025-05-16",time:"10:30",kind:"铁水联运",origin:"海沧",destination:"蛟洋",station:"海沧",action:"发",type:"实录",path:"fj_port",
     note:"铜精矿专列，装载 78 标箱、2,145 吨。报道记载了海沧发车时刻。",source:"https://swt.fujian.gov.cn/zgfjzmsyqzq/zwdt/rdgz/202505/t20250519_6958621.htm"},
    {date:"2025-05-03",time:null,kind:"普通货列",origin:"海沧",destination:"吴家山",station:"海沧",action:"发",type:"实录",path:"fj_port",
     note:"福建首趟直发湖北的货运班列，编组 36 辆，装载 1,150 吨纸浆。",source:"https://swt.fujian.gov.cn/zgfjzmsyqzq/zwdt/rdgz/202505/t20250506_6958588.htm"},
    {date:"2025-02-18",time:"23:13",kind:"中欧班列",origin:"东孚",destination:"欧洲",station:"东孚",action:"作业",type:"实录",code:"X8218",track:"9道",
     note:"东孚铁路作业四场 9 道检车。时刻取自现场报道，仅记录作业，实际发车时间待核。",source:"https://economy.gmw.cn/2025-02/20/content_37862270.htm"}
  ],
  plans:[
    {date:"2026-12-27",code:"B219/20/19",kind:"多式联运",origin:"乔司",destination:"漳平",station:"漳平",
     note:"12 月 28 日新图安排开行的快速多式联运班列。未公布沿线经由、开行日和漳平到时。",source:"https://www.thepaper.cn/newsDetail_forward_34797804"},
    {date:"2026-11-11",kind:"城际班列",origin:"杏林",destination:"重庆团结村",station:"杏林",path:"fj_west",
     note:"东孚集结，计划每周 3 列，全程 52 小时。首班于 11 月 2 日开出，后续开行日期待核。",source:"https://www.mot.gov.cn/xinwen/jiaotongyaowen/202611/t20261111_4227539.html"},
    {date:"2026-01-24",kind:"铁水联运",origin:"南昌",destination:"厦门港",station:"前场",path:"fj_qian",reverse:true,
     note:"南昌至厦门海铁联运天天班。前场为厦门港接驳货场之一，具体班次的终到站和到发时间待核。",source:"https://xm.fjsen.com/2026-01/24/content_32121678.htm"},
    {date:"2025-08-17",kind:"铁水联运",origin:"前场",destination:"向塘",station:"前场",path:"fj_qian",
     note:"厦门至南昌海铁联运天天班，全程在 24 小时以内。报道未列每日车次及具体时间。",source:"https://www.fujian.gov.cn/zwgk/ztzl/sxzygwzxsgzx/flsxkmh/202508/t20250817_6992399.htm"}
  ]
};
