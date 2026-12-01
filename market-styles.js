import {getRankings,getMarketIndices} from './market-center.js';
import {getHotRank} from './hot-rank.js';
import {getLimitUpLadder} from './limit-up.js';
import {fetchEastmoneyJson,fetchTimeout} from './market.js';
const finite=Number.isFinite,day=t=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(t));
const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
const numeric=x=>x===null||x===undefined||x==='-'||x===''?null:finite(Number(x))?Number(x):null;
export function parseStyleBoards(raw){
 const d=raw?.data?.diff,a=Array.isArray(d)?d:d&&typeof d==='object'?Object.values(d):[];
 return a.filter(x=>/^BK\d{3,6}$/.test(x.f12)&&typeof x.f14==='string'&&numeric(x.f3)!==null).map(x=>({code:x.f12,name:x.f14,pct:numeric(x.f3),fiveDayPct:numeric(x.f109),tenDayPct:numeric(x.f160),turnover:numeric(x.f6),up:numeric(x.f104),down:numeric(x.f105),time:numeric(x.f124)?Number(x.f124)*1000:null}));
}
async function getBoards(kind,fetchImpl){
 const query=new URLSearchParams({pn:'1',pz:'100',po:'1',np:'1',fltt:'2',invt:'2',fid:'f109',fs:kind==='industry'?'m:90+t:2':'m:90+t:3+f:!50',fields:'f12,f14,f3,f6,f104,f105,f109,f160,f124'});
 const r=parseStyleBoards(await fetchEastmoneyJson('https://push2.eastmoney.com/api/qt/clist/get?'+query,fetchImpl,6500,{retries:1}));if(!r.length)throw Error('板块样本缺失');return r;
}
const patterns=[['tech','科技成长',/半导体|芯片|通信设备|光通信|计算机|软件|人工智能|算力|机器人|电子|光模块|消费电子/],['dividend','红利防御代理',/红利|高股息|银行|公用事业|电力|高速公路/],['coal','煤炭资源',/煤炭|煤化工|焦煤/],['resource','资源周期',/有色|贵金属|钢铁|石油|化工|稀土/],['consumer','消费',/白酒|食品饮料|零售|旅游|家电|消费/],['medical','医药',/医药|医疗|创新药|生物制品/]];
function summarize(rows,label,id,key,base,universe){
 const available=rows.filter(x=>finite(x[key])),returns=available.map(x=>x[key]),avg=mean(returns);
 return {id,label,count:available.length,coverage:rows.length,mean:avg,positive:returns.length?100*returns.filter(x=>x>0).length/returns.length:null,relative:avg!==null&&base!==null?avg-base:null,share:universe?100*available.length/universe:null,examples:available.slice().sort((a,b)=>b[key]-a[key]).slice(0,5)};
}
export function analyzeStyles(input,{window=5}={}){
 const key=window===10?'tenDayPct':window===1?'pct':'fiveDayPct',list=input.rankings?.[window]||[],hot=input.hot||[],turnover=input.turnover||[],ladder=input.ladder,boards=input.industries||[],concepts=input.concepts||[];
 const usable=list.filter(x=>finite(x[key])),baseline=mean(usable.map(x=>x[key])),hotCodes=new Set(hot.slice(0,30).map(x=>x.code)),largeCodes=new Set(turnover.slice(0,30).map(x=>x.code)),streakCodes=new Set((ladder?.rows||[]).filter(x=>x.streak>=2).map(x=>x.code));
 const positive=usable.filter(x=>x[key]>0),count=positive.length,forms=[
 ['streak','当前连板接力',ladder?positive.filter(x=>streakCodes.has(x.code)):null],
 ['cluster','人气抱团代理',hot.length?positive.filter(x=>hotCodes.has(x.code)):null],
 ['capacity','容量趋势代理',turnover.length?positive.filter(x=>largeCodes.has(x.code)):null],
 ['elastic','20cm板块高弹性',positive.filter(x=>/^(30|68)/.test(x.code)&&!/^ST|\*ST/.test(x.name))],
 ['small','小市值弹性',positive.filter(x=>finite(x.marketCap)&&x.marketCap<100e8)],
 ['trend','5日与10日趋势共振',positive.filter(x=>finite(x.fiveDayPct)&&finite(x.tenDayPct)&&x.fiveDayPct>=8&&x.tenDayPct>=15&&x.tenDayPct>=x.fiveDayPct)],
 ['rotation','近期低涨幅启动代理',positive.filter(x=>finite(x.pct)&&x.pct>=3&&finite(x.tenDayPct)&&x.tenDayPct<10&&x.tenDayPct-x.pct<5)]
 ].map(([id,label,rows])=>rows===null?{id,label,count:null,share:null,mean:null,examples:[]}:summarize(rows,label,id,key,baseline,count));
 const industry=boards.filter(x=>finite(x[key])).sort((a,b)=>b[key]-a[key]),boardBase=mean(industry.map(x=>x[key]));
 const themes=patterns.map(([id,label,re])=>summarize(industry.filter(x=>re.test(x.name)),label,id,key,boardBase,null)).sort((a,b)=>(b.mean??-Infinity)-(a.mean??-Infinity));
 const topConcepts=concepts.filter(x=>finite(x[key])).sort((a,b)=>b[key]-a[key]).slice(0,12);
 return {window,key,sample:usable.length,positive:count,forms, themes,topConcepts,topIndustries:industry.slice(0,10),baseline,coverage:{hot:hot.length,turnover:turnover.length,ladder:!!ladder,industries:boards.length,concepts:concepts.length},warning:'涨幅榜为强势样本，重叠分类不是全市场收益或胜率；人气与成交额交集只是抱团/容量代理，非资金持仓证据。行业均值为所取板块样本，红利为行业代理。'};
}
export async function collectMarketStyles({fetchImpl=fetch,now=()=>Date.now(),ladderLoader=getLimitUpLadder,hotLoader=getHotRank}={}){
 const rank=n=>getRankings('gainers','all',{fetchImpl,size:100,sortKey:n===1?'pct':n===5?'fiveDayPct':'tenDayPct',descending:true});
 const results=await Promise.allSettled([rank(1),rank(5),rank(10),getRankings('turnover','all',{fetchImpl,size:100}),hotLoader({fetchImpl}),ladderLoader({fetchImpl}),getBoards('industry',fetchImpl),getBoards('concept',fetchImpl),getMarketIndices(fetchImpl)]);
 const get=(i,d)=>results[i].status==='fulfilled'?results[i].value:d;
 const receivedAt=now(),idx=get(8,[]).find(x=>x.key==='sh000001'),date=finite(idx?.time)&&idx.time<=receivedAt&&receivedAt-idx.time<96*3600000?day(idx.time):null;
 if(!date)throw Error('市场交易日无法核验');
 const clean=a=>a.filter(x=>finite(x.quoteTime)&&x.quoteTime<=receivedAt&&day(x.quoteTime)===date);
 const rankings={1:clean(get(0,{rows:[]}).rows),5:clean(get(1,{rows:[]}).rows),10:clean(get(2,{rows:[]}).rows)};
 if(!Object.values(rankings).some(a=>a.length))throw Error('涨幅榜缺少同交易日报价');
 const l=get(5,null),h=get(4,null);
 return {date,receivedAt,rankings,turnover:clean(get(3,{rows:[]}).rows),hot:h&&finite(h.receivedAt)&&h.receivedAt<=receivedAt&&receivedAt-h.receivedAt<=2*3600000?h.rows:[],ladder:l?.date===date?{rows:l.rows,date:l.date}:null,industries:get(6,[]).filter(x=>finite(x.time)&&day(x.time)===date),concepts:get(7,[]).filter(x=>finite(x.time)&&day(x.time)===date),errors:results.map((x,i)=>x.status==='rejected'?['当日榜','5日榜','10日榜','成交额榜','人气榜','连板','行业','概念','指数'][i]:null).filter(Boolean)};
}
export async function getMarketStyles(options={}){
 try{return await collectMarketStyles(options);}catch(err){try{const x=(await fetchTimeout('./data/radar-market.json?v='+Math.floor(Date.now()/60000),'json',options.fetchImpl||fetch,6500)).marketStyles;if(x&&finite(x.receivedAt)&&x.receivedAt<=Date.now()&&Date.now()-x.receivedAt<96*3600000&&x.rankings&&[1,5,10].every(n=>Array.isArray(x.rankings[n])))return {...x,historical:true};}catch{}throw err;}
}
