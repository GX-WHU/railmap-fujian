"use strict";

const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const exchange=require("../web/exchange.js");
const root=path.resolve(__dirname,"..");
const dates=["2026-11-22","2026-12-25","2027-01-01"];

// 仅运行仓库内固定脚本。传入的其他日期使用 JSON 对象，不执行其中的代码。
const context=vm.createContext({
  structuredClone,Path2D:class{moveTo(){}lineTo(){}closePath(){}},
  document:{documentElement:{dataset:{theme:"light"}}}
});
context.window=context;
function script(name){
  const file=path.join(root,"web",name+".js");
  vm.runInContext(fs.readFileSync(file,"utf8"),context,{filename:file});
}
for(const name of ["engine","scene","geography","rail","construction","yard-layouts","platform-ui","passages","snapshot"])script(name);
const Snapshot=vm.runInContext("Snapshot",context);

function preset(date){
  if(!dates.includes(date))throw Error("无此内置日期 "+date);
  script("data-"+date);script("platform-"+date);
  if(context.RAIL.date!==date||context.PLATFORMS.date!==date)throw Error("内置数据日期不符 "+date);
  // 内置版按资料采集日记时间，避免每次重新构建都变更备份。
  const updated=new Date(context.RAIL.asof+"T00:00:00+08:00").toISOString();
  return Snapshot.pack({data:context.RAIL},context.PLATFORMS,updated);
}

// 返回的文件可由调用方另存，生成过程中不会向原始备份写入地图或运行时字段。
function prepare(input){
  const packet=typeof input==="string"?preset(input):input;
  const {rail,plan}=Snapshot.verify(packet);
  const {platforms,updated,report}=packet;
  return {
    "gtfs.zip":Buffer.from(exchange.gtfs(rail)),
    "platforms.csv":Buffer.from(exchange.csv(rail,plan)),
    "network.geojson":Buffer.from(exchange.geojson(rail,context.GEO,plan,context.RAIL_WORKS)),
    "replay.json":Buffer.from(JSON.stringify(Snapshot.pack(rail,platforms,updated,report)))
  };
}

function main(args){
  if(args.some(arg=>arg!=="--check"))throw Error("用法 node tools/export_open.cjs [--check]");
  const check=args.includes("--check");
  // 所有日期都能完整导出时才开始写入。
  const bundles=dates.map(day=>[day,prepare(day)]);
  for(const [day,files] of bundles){
    const dir=path.join(root,"open-data",day);
    if(!check)fs.mkdirSync(dir,{recursive:true});
    for(const [name,content] of Object.entries(files)){
      const file=path.join(dir,name);
      const same=fs.existsSync(file)&&content.equals(fs.readFileSync(file));
      if(check&&!same){
        console.error("文件缺失或版本不符",path.relative(root,file));
        process.exitCode=1;
        continue;
      }
      if(!same){
        const tmp=file+"."+process.pid+".tmp";
        fs.writeFileSync(tmp,content,{flag:"wx"});
        fs.renameSync(tmp,file);
      }
      console.log(same?"一致":"生成",path.relative(root,file),content.length,"bytes");
    }
  }
}
module.exports={prepare,preset,dates};
if(require.main===module)main(process.argv.slice(2));
