import {fetchEastmoneyJson,parseKline} from './market.js';
const pos=x=>Number.isFinite(x)&&x>0;
const avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
const pct=(a,b)=>100*(a/b-1);
const ma=(b,n)=>b.length>=n?avg(b.slice(-n).map(x=>x.close)):null;
const WINDOWS=[{days:10,min:25},{days:20,min:40},{days:60,min:60},{days:120,min:100}];
export async function loadBenchmarkHistory(code,{start='2015-01-01',end,fetchImpl=fetch,now=Date.now()}={}){
 const china=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(now));
 const today=china.slice(0,10),cut=china.slice(11,16)>='15:10'?today:new Date(Date.parse(today)-86400000).toISOString().slice(0,10);
 end=end&&end<cut?end:cut;
 if(!/^(?:60|68|00|30)\d{4}$/.test(code)||!/^\d{4}-\d{2}-\d{2}$/.test(start)||start>=end)throw Error('证券代码或研究区间无效');
 const query=new URLSearchParams({secid:(code.startsWith('6')?'1.':'0.')+code,fields1:'f1,f2,f3,f4,f5,f6',fields2:'f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61',klt:'101',fqt:'1',beg:start.replaceAll('-',''),end:end.replaceAll('-',''),lmt:'6000'});
 const raw=await fetchEastmoneyJson('https://push2his.eastmoney.com/api/qt/stock/kline/get?'+query,fetchImpl,12000,{retries:1});
 if(raw?.data?.code&&String(raw.data.code)!==code)throw Error('行情身份不匹配');
 const bars=parseKline(raw).filter(b=>b.date>=start&&b.date<=end);
 if(bars.length<81)throw Error('历史日K不足81根，无法研究');
 return {code,name:raw?.data?.name||code,bars,source:'东方财富前复权日K',start,end,receivedAt:now};
}
export function historicalModels(raw,{code='',cutoff='9999-12-31',limit=18}={}){
 const b=(raw||[]).filter(x=>typeof x.date==='string'&&x.date<=cutoff&&[x.open,x.close,x.high,x.low,x.volume].every(pos)&&x.high>=Math.max(x.open,x.close)&&x.low<=Math.min(x.open,x.close)).sort((a,b)=>a.date.localeCompare(b.date));
 if(new Set(b.map(x=>x.date)).size!==b.length||b.length<81)return {bars:b.length,episodes:[],reason:'日K不足或日期重复'};
 const candidates=[],threshold=/^(30|68)/.test(code)?12:6;
 for(let i=60;i<b.length-10;i++){
  const hist=b.slice(i-60,i+1),pre=hist.slice(0,-1),x=b[i],y=b[i-1],m5=ma(hist,5),m10=ma(hist,10),m20=ma(hist,20),m60=ma(hist,60),vol=x.volume/avg(pre.slice(-5).map(v=>v.volume)),r=pct(x.close,y.close),prior5=pct(y.close,b[i-6].close),high20=Math.max(...pre.slice(-20).map(v=>v.high)),draw=pct(x.close,x.high),models=[];
  const strongBefore=pct(y.close,b[i-6].close)>=threshold;
  const prevStrong=pct(y.close,b[i-2].close)>=threshold;
  if(x.close>high20&&vol>=1.3&&draw>=-3)models.push('S1 平台放量突破');
  if(strongBefore&&x.close>=m10&&x.close<=m5*1.04&&m5>=m10&&vol<=.8&&draw>=-3)models.push('S2 强势缩量回踩');
  if(!prevStrong&&r>=threshold*.2&&r<=threshold*1.3&&x.close<=high20*1.05&&vol>=1.3&&draw>=-3)models.push('S3 低位放量启动');
  if(strongBefore&&y.close<b[i-2].close&&x.close>y.high&&vol>=1.3&&draw>=-3)models.push('S4 分歧后修复');
  if(prevStrong&&pct(b[i-2].close,b[i-3].close)>=threshold&&r>0&&draw>=-1.5&&vol>=1.3)models.push('S5 强涨接力代理');
  if(x.close>m20&&m20>=m60&&pct(x.close,b[i-60].close)>=20&&x.close>high20)models.push('W3/W5 中期趋势突破代理');
  if(y.close<=ma(pre,20)&&x.close>m20&&m20>=m60&&x.close<=m60*1.10)models.push('W4 趋势修复代理');
  if(y.close<=ma(pre,20)*1.03&&y.close>=ma(pre,60)*.98&&y.volume/avg(pre.slice(-6,-1).map(v=>v.volume))<=.8&&x.close>=m20&&m20>=m60&&x.close<=m20*1.06&&vol>=1.2&&r>0)models.push('W6 缩量回踩再启动代理');
  if(!models.length)continue;
  for(const w of WINDOWS){
   if(i+w.days>=b.length)continue;
   const future=b.slice(i+1,i+w.days+1),end=future.at(-1),gain=pct(end.close,x.close);
   if(gain<w.min)continue;
   const best=future.reduce((p,v)=>v.close>p.close?v:p),maxDraw=pct(Math.min(...future.map(v=>v.low)),x.close);
   candidates.push({start:x.date,end:end.date,peakDate:best.date,window:w.days,gain,peakGain:pct(best.close,x.close),maxAdverse:maxDraw,models,volumeRatio:vol,prior5,startIndex:i,endIndex:i+w.days});
  }
 }
 // One representative per strongly overlapping episode; avoid displaying dozens of near-identical windows.
 const episodes=[];
 for(const x of candidates.sort((a,b)=>b.gain-a.gain)){
  if(episodes.some(y=>Math.max(0,Math.min(x.endIndex,y.endIndex)-Math.max(x.startIndex,y.startIndex)+1)/Math.min(x.window,y.window)>=.65))continue;
  episodes.push(x);if(episodes.length>=limit)break;
 }
 return {bars:b.length,from:b[0].date,to:b.at(-1).date,episodes:episodes.sort((a,b)=>b.gain-a.gain),reason:episodes.length?'日K形态代理，非完整策略命中':'未识别满足阈值且后续窗口完整的大涨形态'};
}
