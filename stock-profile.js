import {fetchEastmoneyJson,fetchTimeout,getDailyBars,getHistory,session} from './market.js';
import {getWatchQuotes,getMarketIndices,enrichIntervalReturns} from './market-center.js';
import {getLadderWithFallback} from './limit-up.js';
import {getLiveNews} from './market-radar.js';
import {getCommunity,communityReport} from './community.js';
import {stockCharacter,holdingStrength} from './stock-character.js';
import {limitStreak} from './dual-strategy.js';
const day=t=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(t));
const finite=Number.isFinite,positive=n=>finite(n)&&n>0;
const pct=(a,b)=>positive(a)&&positive(b)?100*(a/b-1):null;
const avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
const ma=(b,n)=>b.length>=n?avg(b.slice(-n).map(x=>x.close)):null;
const secid=c=>(c.startsWith('6')?'1.':'0.')+c;
const str=x=>typeof x==='string'&&x!=='-'?x.trim():'';
const num=x=>x===null||x===undefined||x===''||x==='-'?null:finite(Number(x))?Number(x):null;
export function parseMembership(raw){
 const diff=raw?.data?.diff,items=Array.isArray(diff)?diff:diff&&typeof diff==='object'?Object.values(diff):null;
 if(!items)throw Error('所属板块未取得');
 return [...new Map(items.filter(x=>/^BK\d{3,6}$/.test(x.f12)&&str(x.f14)).map(x=>[x.f12,{code:x.f12,name:str(x.f14),pct:num(x.f3),leader:str(x.f128)}])).values()];
}
export async function getMembership(code,fetchImpl=fetch){
 const query=new URLSearchParams({secid:secid(code),spt:'3',pi:'0',pz:'200',po:'1',fltt:'2',invt:'2',fields:'f12,f14,f3,f128'});
 const base=new URLSearchParams({secid:secid(code),fltt:'2',fields:'f57,f58,f127,f51,f52'});
 const [a,b]=await Promise.allSettled([fetchEastmoneyJson('https://push2.eastmoney.com/api/qt/slist/get?'+query,fetchImpl,6500,{retries:1}).then(parseMembership),fetchEastmoneyJson('https://push2.eastmoney.com/api/qt/stock/get?'+base,fetchImpl,6500,{retries:1})]);
 const d=b.status==='fulfilled'&&String(b.value?.data?.f57)===code?b.value.data:null;
 return {boards:a.status==='fulfilled'?a.value:null,industry:str(d?.f127)||null,name:str(d?.f58)||null,upLimit:num(d?.f51),downLimit:num(d?.f52)};
}
export async function getDownPool(date,fetchImpl=fetch){
 const p=new URLSearchParams({ut:'7eea3edcaed734bea9cbfc24409ed989',dpt:'wz.ztzt',Pageindex:'0',pagesize:'500',sort:'fund:desc',date:date.replaceAll('-','')});
 const raw=await fetchTimeout('https://push2ex.eastmoney.com/getTopicDTPool?'+p,'json',fetchImpl,6500);
 const a=raw?.data?.pool;if(!Array.isArray(a)||a.length!==num(raw.data.tc))throw Error('跌停池不完整');
 return a.filter(x=>/^\d{6}$/.test(String(x.c))).map(x=>({code:String(x.c),name:str(x.n),industry:str(x.hybk),streak:num(x.days),fund:num(x.fund)}));
}
export function profileMetrics(bars,benchmark,quote,cutoff,code,name){
 if(!cutoff)return {cutoff,aligned:false};
 const b=bars.filter(x=>x.date<=cutoff&&positive(x.close)&&positive(x.volume)).sort((a,b)=>a.date.localeCompare(b.date));
 const aligned=b.at(-1)?.date===cutoff&&new Set(b.map(x=>x.date)).size===b.length;
 if(!aligned)return {cutoff,aligned:false};
 const last=b.at(-1),price=last.close,ret=n=>b.length>n?pct(price,b.at(-n-1).close):null;
 const rs=n=>{const first=b.at(-n-1),a=benchmark.find(x=>x.date===first?.date),z=benchmark.find(x=>x.date===cutoff);const v=pct(z?.close,a?.close);return v===null||ret(n)===null?null:ret(n)-v;};
 const means=Object.fromEntries([5,10,20,60,120].map(n=>['ma'+n,ma(b,n)]));
 return {cutoff,aligned:true,last:price,...means,returns:Object.fromEntries([5,10,20,60,120].map(n=>[n,ret(n)])),rs5:rs(5),rs60:rs(60),volumeRatio:b.length>=6?last.volume/avg(b.slice(-6,-1).map(x=>x.volume)):null,draw20:pct(price,Math.max(...b.slice(-20).map(x=>x.high))),streak:limitStreak(b,code,name),short:stockCharacter(b,benchmark,{code,cutoff,type:'short'}),wave:stockCharacter(b,benchmark,{code,cutoff,type:'wave'}),strength:holdingStrength({bars:b,price,m5:means.ma5,m10:means.ma10},{benchmark},0)};
}
export async function loadStockProfile(code,{fetchImpl=fetch,now=Date.now()}={}){
 if(!/^(60|68|00|30)\d{4}$/.test(code))throw Error('仅支持沪深A股');
 const tasks=await Promise.allSettled([getDailyBars(code,{limit:150,fetchImpl}),getDailyBars('sh000001',{limit:150,fetchImpl}),getWatchQuotes([code],fetchImpl).then(r=>enrichIntervalReturns(r,{historyLoader:(c,p)=>getHistory(c,p,fetchImpl)})),getMembership(code,fetchImpl),getLadderWithFallback({fetchImpl}),getCommunity(fetchImpl),getLiveNews(fetchImpl)]);
 const get=(i,fallback=null)=>tasks[i].status==='fulfilled'?tasks[i].value:fallback;
 const benchmark=get(1,[]),today=day(now),hour=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(now));
 const cut=benchmark.filter(b=>b.date<today||hour>='15:10'&&b.date===today).at(-1)?.date||null;
 const quote=get(2,[]).find(q=>q.code===code)||null,membership=get(3),ladder=get(4),community=get(5);
 const name=membership?.name||quote?.name||code,match=ladder?.rows.find(x=>x.code===code),broken=ladder?.broken?.find(x=>x.code===code);
 const down=ladder?.date?await getDownPool(ladder.date,fetchImpl).catch(()=>null):null;
 const downMatch=down?.find(x=>x.code===code);
 const headlines=(get(6)?.rows||[]).filter(x=>finite(x.time)&&x.time<=now&&now-x.time<=72*3600000&&(name!==code&&x.title.includes(name)||new RegExp('(^|[^0-9])'+code+'([^0-9]|$)').test(x.title))).slice(0,12);
 const reasonHeadlines=headlines.filter(x=>/涨停原因|跌停原因|涨停解析|跌停解析|涨停揭秘|跌停揭秘/.test(x.title)&&ladder?.date===day(x.time));
 const report=community?communityReport(community.rows,{now,hours:24,board:code}):null;
 return {code,name,quote,membership,headlines,reasonHeadlines,limit:{date:ladder?.date||null,up:match||null,broken:broken||null,down:downMatch||null,upKnown:!!ladder,downKnown:down!==null,historical:!!ladder?.historical},metrics:profileMetrics(get(0,[]),benchmark,quote,cut,code,name),community:report,communityAt:community?.receivedAt??null,communityHistorical:community?.historical??true,receivedAt:now,errors:tasks.map((t,i)=>t.status==='rejected'?['个股日K','基准日K','行情','板块','涨停池','社区','快讯'][i]:null).filter(Boolean)};
}
