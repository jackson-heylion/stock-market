const positive=x=>Number.isFinite(x)&&x>0;
const pct=(a,b)=>positive(a)&&positive(b)?100*(a/b-1):null;
const avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
const clamp=x=>Math.max(0,Math.min(100,x));
const ma=(b,n)=>b.length>=n?avg(b.slice(-n).map(x=>x.close)):null;
function clean(raw,cutoff){
 const b=(raw||[]).filter(x=>typeof x.date==='string'&&x.date<=cutoff&&[x.open,x.close,x.high,x.low,x.volume].every(positive)&&x.high>=Math.max(x.open,x.close)&&x.low<=Math.min(x.open,x.close)).sort((a,b)=>a.date.localeCompare(b.date));
 return new Set(b.map(x=>x.date)).size===b.length?b:[];
}
export function stockCharacter(raw,benchmark,{code='',cutoff,type='short'}={}){
 const bars=clean(raw,cutoff).slice(-121),days=bars.length-1;
 if(days<30||bars.at(-1)?.date!==cutoff)return {score:null,label:'历史样本不足',days:Math.max(0,days)};
 // Strong daily moves use a fixed board-aware proxy, not historical exchange limit flags.
 const threshold=/^(30|68)/.test(code)?12:6;
 const returns=bars.slice(1).map((x,i)=>pct(x.close,bars[i].close));
 const strong=returns.map((x,i)=>x>=threshold?i:-1).filter(i=>i>=0);
 const next=strong.filter(i=>i+1<returns.length).map(i=>returns[i+1]);
 const amplitude=avg(bars.slice(1).map((x,i)=>100*(x.high-x.low)/bars[i].close));
 const upper=strong.map(i=>100*(bars[i+1].high-bars[i+1].close)/bars[i+1].high);
 const volumes=bars.slice(1).map((x,i)=>x.volume/avg(bars.slice(Math.max(0,i-4),i+1).map(v=>v.volume)));
 const persistence=avg(returns.map((x,i)=>i>0&&returns[i-1]>0?Number(x>0):null).filter(x=>x!==null));
 const support=avg(bars.slice(20).map((x,i)=>Number(x.close>=ma(bars.slice(0,i+21),20))));
 const first=bars.at(-Math.min(61,bars.length)),last=bars.at(-1),by=new Map((benchmark||[]).map(b=>[b.date,b.close]));
 const br=pct(by.get(last.date),by.get(first.date)),rs=br===null?null:pct(last.close,first.close)-br;
 const metrics={burst:clamp(strong.length/days*500),continuation:next.length>=3?clamp(50+avg(next)*10):null,activity:clamp(amplitude*8+volumes.filter(v=>v>=1.5).length/days*100),acceptance:upper.length>=3?clamp(100-avg(upper)*15):null,trend:rs===null?null:clamp(50+rs*.8+(support-.5)*50)};
 const weights=type==='short'?{burst:25,continuation:30,activity:15,acceptance:20,trend:10}:{burst:10,continuation:15,activity:5,acceptance:25,trend:45};
 const known=Object.keys(weights).filter(k=>metrics[k]!==null),coverage=known.reduce((s,k)=>s+weights[k],0);
 const score=coverage>=60?Math.round(known.reduce((s,k)=>s+metrics[k]*weights[k],0)/coverage):null;
 return {score,coverage,weights,label:score===null?'证据不足':score>=70?'活跃且有延续':score>=50?'中性股性':'历史延续偏弱',days,strongDays:strong.length,nextSamples:next.length,nextMean:avg(next),nextPositive:next.length?100*next.filter(x=>x>0).length/next.length:null,amplitude,upperDraw:avg(upper),persistence,rs,support,metrics,threshold};
}
// Current strength uses distinct groups rather than treating missing facts as weak.
export function holdingStrength(a,snapshot,now){
 const bars=a.bars||[],last=bars.at(-1),price=a.price;
 const by=new Map((snapshot.benchmark||[]).map(b=>[b.date,b.close]));
 const ref=bars.at(-6),bm=ref&&last?pct(by.get(last.date),by.get(ref.date)):null;
 const rs5=bm===null||!ref?null:pct(last.close,ref.close)-bm;
 const checks=[
 {id:'trend',label:'MA5/MA10趋势',value:positive(price)&&positive(a.m5)&&positive(a.m10)?(price>=a.m5&&a.m5>=a.m10?1:price<a.m10?-1:0):null},
 {id:'relative',label:'近5日相对沪指',value:rs5===null?null:rs5>=2?1:rs5<=-2?-1:0},
 {id:'sector',label:'当日相对行业',value:Number.isFinite(a.sectorRelative)?a.sectorRelative>=1?1:a.sectorRelative<=-2?-1:0:null},
 {id:'acceptance',label:'盘中承接',value:a.rankFresh&&Number.isFinite(a.draw)&&Number.isFinite(a.day)?(!a.belowOpen&&a.draw>=-2&&a.day>=0?1:a.belowOpen&&a.draw<=-3&&a.day<0?-1:0):null},
 {id:'structure',label:'连续收盘结构',value:bars.length>=3?(bars.at(-1).close>bars.at(-2).close&&bars.at(-2).close>=bars.at(-3).close?1:bars.at(-1).close<bars.at(-2).close&&bars.at(-2).close<bars.at(-3).close?-1:0):null}
 ];
 const known=checks.filter(x=>x.value!==null),strong=known.filter(x=>x.value===1).length,weak=known.filter(x=>x.value===-1).length;
 return {checks,strong,weak,coverage:known.length,rs5,state:known.length<3?'证据不足':weak>=3?'明显转弱':weak>=2?'分歧偏弱':strong>=3&&weak===0?'持续强势':'中性观察'};
}
