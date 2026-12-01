import {fetchTimeout,getDailyBars} from './market.js';
import {getMarketIndices} from './market-center.js';
const numeric=v=>v===null||v===undefined||v===''||v==='-'?null:Number.isFinite(Number(v))?Number(v):null;
const dateOK=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d));
const chinaDay=t=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(t));
function clock(v){const s=String(v??'').padStart(6,'0');return /^\d{6}$/.test(s)&&Number(s.slice(0,2))<24&&Number(s.slice(2,4))<60&&Number(s.slice(4))<60&&Number(s)>0?s.slice(0,2)+':'+s.slice(2,4)+':'+s.slice(4):null;}
export function parseLimitPool(raw,{broken=false}={}){
 const data=raw?.data,total=numeric(data?.tc);
 if(!Array.isArray(data?.pool)||!Number.isInteger(total)||total<0||data.pool.length!==total)throw Error('涨停池缺失或不完整');
 const seen=new Set(),rows=[];
 for(const x of data.pool){
  const code=String(x?.c??''),name=String(x?.n??'').trim(),streak=numeric(x?.lbc),pct=numeric(x?.zdp);
  if(!/^\d{6}$/.test(code)||!name||seen.has(code)||pct===null||(!broken&&(!Number.isInteger(streak)||streak<1)))throw Error('涨停池存在无效或重复记录');
  seen.add(code);
  const fund=numeric(x.fund),opens=numeric(x.zbc);
  rows.push({code,name,streak:broken?null:streak,pct,industry:String(x.hybk??'').trim(),first:clock(x.fbt),last:clock(x.lbt),fund:fund!==null&&fund>=0?fund:null,opens:Number.isInteger(opens)&&opens>=0?opens:null});
 }
 return rows;
}
export function ladderStats(rows,broken=null,previous=null){
 const groups=new Map();
 for(const row of rows){if(!groups.has(row.streak))groups.set(row.streak,[]);groups.get(row.streak).push(row);}
 const tiers=[...groups.entries()].sort((a,b)=>b[0]-a[0]).map(([streak,stocks])=>({streak,stocks:stocks.slice().sort((a,b)=>(a.first||'99').localeCompare(b.first||'99')||a.code.localeCompare(b.code))}));
 const prior=previous?.filter(x=>x.streak>=2)??null,by=new Map(rows.map(x=>[x.code,x]));
 const promoted=prior?.filter(x=>(by.get(x.code)?.streak??0)===x.streak+1)??null;
 const failed=prior?.filter(x=>!by.has(x.code))??null;
 return {tiers,total:rows.length,first:groups.get(1)?.length||0,continuous:rows.filter(x=>x.streak>=2).length,height:tiers[0]?.streak||0,broken:broken?.length??null,breakRate:broken&&rows.length+broken.length?broken.length/(rows.length+broken.length)*100:null,prior:prior?.length??null,promoted:promoted?.length??null,promotionRate:prior?.length?promoted.length/prior.length*100:null,failed};
}
export async function getLimitUpLadder({date=null,fetchImpl=fetch,dailyLoader=getDailyBars,indexLoader=getMarketIndices,now=()=>Date.now()}={}){
 const ts=now(),today=chinaDay(ts);
 const [history,indices]=await Promise.allSettled([dailyLoader('sh000001',{limit:35,fetchImpl}),indexLoader(fetchImpl)]);
 const days=new Set(history.status==='fulfilled'?history.value.map(x=>x.date).filter(d=>dateOK(d)&&d<=today):[]);
 if(indices.status==='fulfilled'){const q=indices.value.find(x=>x.key==='sh000001');if(Number.isFinite(q?.time)&&q.time<=ts)days.add(chinaDay(q.time));}
 const dates=[...days].sort().reverse().slice(0,10);
 if(!dates.length)throw Error('无法核验交易日');
 const selected=date||dates[0];
 if(!dates.includes(selected))throw Error('所选交易日未核验或超出查询范围');
 const previousDate=dates[dates.indexOf(selected)+1]||null;
 const load=async(d,broken=false)=>{
  const params=new URLSearchParams({ut:'7eea3edcaed734bea9cbfc24409ed989',dpt:'wz.ztzt',Pageindex:'0',pagesize:'500',sort:'fbt:asc',date:d.replaceAll('-','')});
  const raw=await fetchTimeout('https://push2ex.eastmoney.com/'+(broken?'getTopicZBPool':'getTopicZTPool')+'?'+params,'json',fetchImpl,6500);
  return parseLimitPool(raw,{broken});
 };
 const [current,opened,prior]=await Promise.allSettled([load(selected),load(selected,true),previousDate?load(previousDate):Promise.resolve(null)]);
 if(current.status!=='fulfilled')throw current.reason;
 return {date:selected,dates,previousDate,rows:current.value,broken:opened.status==='fulfilled'?opened.value:null,previous:prior.status==='fulfilled'?prior.value:null,receivedAt:now(),source:'东方财富涨停池 / 炸板池'};
}
export function validLadderSnapshot(s,now=Date.now()){
 const validRows=a=>Array.isArray(a)&&a.every(x=>/^\d{6}$/.test(x.code)&&typeof x.name==='string'&&Number.isFinite(x.pct));
 return s&&dateOK(s.date)&&Array.isArray(s.dates)&&s.dates.every(dateOK)&&s.dates.includes(s.date)&&Number.isFinite(s.receivedAt)&&s.receivedAt<=now&&now-s.receivedAt<=96*3600000&&validRows(s.rows)&&s.rows.every(x=>Number.isInteger(x.streak)&&x.streak>=1)&&(s.broken===null||validRows(s.broken))&&(s.previous===null||validRows(s.previous)&&s.previous.every(x=>Number.isInteger(x.streak)&&x.streak>=1));
}
export async function getLadderWithFallback(options={}){
 try{return await getLimitUpLadder(options);}catch(err){
  try{const data=await fetchTimeout('./data/radar-market.json?v='+Math.floor(Date.now()/60000),'json',options.fetchImpl||fetch,6500);const s=data.limitUp;if(validLadderSnapshot(s)&&(!options.date||s.date===options.date))return {...s,historical:true,warning:'直连失败，显示同域快照'};}catch{}
  throw err;
 }
}
