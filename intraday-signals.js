import {chinaDay} from './data-contract.js';
export const SIGNAL_VERSION='MINUTE-v1';
export const SIGNALS=Object.freeze({
 breakVolume:{label:'开板爆量',tone:'warn',models:['S5']},
 exhaustion:{label:'抛压衰竭',tone:'observe',models:['S4']},
 reclaim:{label:'均价线收复',tone:'observe',models:['S4']},
 pullback:{label:'缩量回踩',tone:'observe',models:['S2']},
 recovery:{label:'回踩确认',tone:'strong',models:['S2','S4']},
 reseal:{label:'回封价持续',tone:'strong',models:['S5']},
 stagnation:{label:'放量滞涨',tone:'risk',models:['S1','S5']},
 lowerHigh:{label:'反弹高点降低',tone:'risk',models:['去弱留强']},
 failure:{label:'承接失败',tone:'risk',models:['去弱留强']},
 breakout:{label:'放量突破',tone:'strong',models:['S1','S3']}
});
const pos=x=>Number.isFinite(x)&&x>0,volume=x=>Number.isFinite(x)&&x>=0,avg=a=>a.reduce((s,x)=>s+x,0)/a.length;
const pct=(a,b)=>100*(a/b-1),sum=a=>a.reduce((s,x)=>s+x,0),fmt=x=>x.toFixed(2);
const volumeReady=a=>a.length>0&&a.every(y=>volume(y.volume)&&y.volumeValid!==false);
function timeOf(b){
 if(!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(b?.date))return null;
 const t=Date.parse(b.date.replace(' ','T')+':00+08:00');
 if(!Number.isFinite(t)||chinaDay(t)!==b.date.slice(0,10))return null;
 const h=Number(b.date.slice(11,13)),m=Number(b.date.slice(14)),n=h*60+m;
 // Exclude opening/closing auction boundary samples. Never bridge lunch in rolling windows.
 if(m>59||!((n>=571&&n<=690)||(n>=781&&n<=897)))return null;
 return t;
}
export function theoreticalLimit(code,name,prevClose){
 if(!pos(prevClose)||! /^(60|68|00|30)\d{4}$/.test(code)||typeof name!=='string'||!name.trim()||name===code||/ST|退市|退$|^[NC]/i.test(name))return null;
 return Math.round(prevClose*(/^(30|68)/.test(code)?1.2:1.1)*100+1e-8)/100;
}
// Research-only minute-close proxies. Inputs must be observed, completed bars.
// No use of future pivots or future extrema, even when scanning historical arrays.
export function analyzeIntraday(input,{code='',name='',prevClose=null,now=Date.now(),source='',limitPrice=null,sampledAt=now}={}){
 const raw=Array.isArray(input)?input:[],counts=new Map(),cutoff=Number.isFinite(sampledAt)?Math.min(now,sampledAt):now;
 const candidates=raw.map(b=>({b,t:timeOf(b)})).filter(x=>x.t!==null&&x.t+60000<=cutoff);
 const day=candidates.map(x=>x.b.date.slice(0,10)).sort().at(-1)||null;
 for(const x of candidates)if(x.b.date.startsWith(day+' '))counts.set(x.t,(counts.get(x.t)||0)+1);
 const bars=candidates.filter(x=>x.b.date.startsWith(day+' ')&&counts.get(x.t)===1&&pos(x.b.price)).sort((a,b)=>a.t-b.t);
 const limit=pos(limitPrice)?limitPrice:theoreticalLimit(code,name,prevClose);
 const events=[],lastEvent=new Map();let segment=[],opened=null,pull=null,drop=null,pivots=[],lastAt=null,phase='观察中';
 const emit=(id,x,detail,ratio=null)=>{
  if(lastEvent.has(id)&&x.t-lastEvent.get(id)<5*60000)return false;
  const s=SIGNALS[id];events.push({id,label:s.label,tone:s.tone,models:s.models,date:x.b.date,confirmedAt:x.t+60000,price:x.b.price,detail,ratio});
  lastEvent.set(id,x.t);return true;
 };
 for(const x of bars){
  if(lastAt!==null&&x.t-lastAt!==60000){segment=[];opened=null;pull=null;drop=null;pivots=[];phase='观察中';}
  lastAt=x.t;const b=x.b;segment.push(x);const n=segment.length,i=n-1,p=segment[i-1]?.b;
  const take=(a,z=n)=>segment.slice(a,z).map(v=>v.b);
  const recent=take(-3),prev5=n>=6?take(-6,-1):[],ten=n>=10?take(-10):[];
  const ratio=volumeReady(prev5)&&volumeReady([b])&&avg(prev5.map(v=>v.volume))>0?b.volume/avg(prev5.map(v=>v.volume)):null;
  const avGood=a=>a.every(y=>pos(y.avg));
  // Only minute closes at the theoretical limit are evidence; no claims about order queue.
  const atLimit=y=>limit!==null&&Math.abs(y.price-limit)<.005;
  if(limit!==null&&p&&atLimit(p)&&b.price<limit-.005){
   opened={t:x.t,low:b.price,volume:volumeReady([b])?b.volume:null,base:ratio===null?null:avg(prev5.map(v=>v.volume)),emitted:false};
   if(ratio!==null&&ratio>=3){emit('breakVolume',x,'离开理论涨停价，分钟量为此前5分钟 '+fmt(ratio)+' 倍',ratio);phase='高位分歧';}
  }else if(opened&&x.t>opened.t){
   opened.low=Math.min(opened.low,b.price);
   if(opened.volume!==null)opened.volume=volumeReady([b])?opened.volume+b.volume:null;
   if(!opened.emitted&&x.t-opened.t>=5*60000&&recent.length===3&&recent.every(atLimit)&&opened.base>0&&opened.volume!==null&&opened.volume>=opened.base*5){
    if(emit('reseal',x,'开板至少5分钟且累计量达基线5倍，连续3分钟收于理论涨停价；非封单核验',opened.volume/opened.base))phase='回封价持续';
    opened.emitted=true;
   }
  }
  if(n>=6){
   const before=take(-6,-3),down=pct(before.at(-1).price,before[0].price)<=-.5;
   if(down&&volumeReady(recent)&&volumeReady(before)&&recent[0].volume>recent[1].volume&&recent[1].volume>recent[2].volume&&Math.min(...recent.map(v=>v.price))>=Math.min(...before.map(v=>v.price))&&avg(recent.map(v=>v.volume))<avg(before.map(v=>v.volume))*.7){
    if(emit('exhaustion',x,'前段下跌后连续3分钟缩量且不再创新低'))phase='抛压衰竭';
   }
  }
  if(n>=4&&avGood(take(-4))&&segment[i-3].b.price<segment[i-3].b.avg&&recent.every(v=>v.price>=v.avg)){
   if(emit('reclaim',x,'从均价线下方收复并连续3分钟不破'))phase='分歧修复';
  }
  if(n>=6){
   const rise=take(-6,-3),retr=recent,high=Math.max(...rise.map(v=>v.price));
   if(!pull&&avGood([...rise,...retr])&&volumeReady([...rise,...retr])&&avg(rise.map(v=>v.volume))>0&&pct(rise.at(-1).price,rise[0].price)>=.5&&rise.every(v=>v.price>=v.avg)&&retr.every(v=>v.price>=v.avg&&v.price<=high)&&retr.some(v=>pct(v.price,v.avg)<=.4)&&retr.at(-1).price<high&&avg(retr.map(v=>v.volume))<=avg(rise.map(v=>v.volume))*.6){
    const rel=avg(retr.map(v=>v.volume))/avg(rise.map(v=>v.volume));
    pull={t:x.t,high,low:Math.min(...retr.map(v=>v.price)),base:avg(retr.map(v=>v.volume))};
    if(emit('pullback',x,'均价线上方回踩，3分钟均量为上涨段 '+fmt(rel*100)+'%',rel))phase='缩量回踩待确认';
   }
  }
  if(pull&&x.t>pull.t){
   if(x.t-pull.t>10*60000||!pos(b.avg)||b.price<b.avg||b.price<pull.low){pull=null;}
   else if(b.price>pull.high&&pull.base>0&&volumeReady([b])&&b.volume>=pull.base*1.5){if(emit('recovery',x,'回踩后突破此前高点，分钟量达回踩均量 '+fmt(b.volume/pull.base)+' 倍',b.volume/pull.base))phase='回踩转强确认';pull=null;}
  }
  if(ten.length===10&&volumeReady(ten)){
   const before=ten.slice(0,5),after=ten.slice(5),base=sum(before.map(v=>v.volume)),r=base>0?sum(after.map(v=>v.volume))/base:null;
   if(r!==null&&r>=2&&pct(after.at(-1).price,after[0].price)>=-.3&&pct(after.at(-1).price,after[0].price)<=.3&&Math.max(...after.map(v=>v.price))<=Math.max(...before.map(v=>v.price))){
    if(emit('stagnation',x,'5分钟量为前5分钟 '+fmt(r)+' 倍，涨幅不足0.3%且未突破前高',r))phase='放量滞涨';
   }
   if(r!==null&&r>=1.5&&b.price>Math.max(...before.map(v=>v.price))&&avGood(recent)&&recent.every(v=>v.price>=v.avg)&&pct(b.price,after[0].price)>=.5){
    if(emit('breakout',x,'放量突破前5分钟高点且最近3分钟位于均价线上方',r))phase='放量突破观察';
   }
  }
  // Pivot at i-1 is only confirmed by the following closed bar i.
  if(n>=3&&segment[i-1].b.price>segment[i-2].b.price&&segment[i-1].b.price>b.price){
   pivots.push(segment[i-1]);const [a,c]=pivots.slice(-2);
   if(a&&c&&pct(c.b.price,a.b.price)<=-.3&&x.t-a.t<=30*60000){
    if(emit('lowerHigh',x,'已确认的两次反弹高点降低 '+fmt(-pct(c.b.price,a.b.price))+'%，确认于后续完整分钟'))phase='反弹走弱';
   }
  }
  if(n>=6&&ratio!==null&&ratio>=2&&pos(b.avg)&&b.price<b.avg&&b.price<Math.min(...prev5.map(v=>v.price)))drop={t:x.t,low:b.price,ratio};
  if(drop&&x.t>drop.t){
   if(!pos(b.avg)||b.price>=b.avg||x.t-drop.t>3*60000)drop=null;
   else if(x.t-drop.t===2*60000){if(emit('failure',x,'放量跌破均价及前5分钟低点后2分钟未收复',drop.ratio))phase='承接失败';drop=null;}
  }
 }
 const last=bars.at(-1),asOf=last?last.t+60000:null,validVolume=bars.filter(x=>volumeReady([x.b])).length,validAvg=bars.filter(x=>pos(x.b.avg)).length;
 const current=day===chinaDay(now),fresh=current&&asOf!==null&&now-asOf<=3*60000;
 const available=segment.length>=6&&segment.filter(x=>volumeReady([x.b])).length>=6;
 const latest=events.filter(e=>last&&last.t+60000-e.confirmedAt<=10*60000&&e.confirmedAt>=segment[0].t+60000).at(-1);
 return {version:SIGNAL_VERSION,date:day,source,asOf,bars:bars.length,validVolume,validAvg,limit,events,phase:available?(latest?phase:'观察中'):'样本不足',fresh,available,latest:latest||null};
}
export function intradayAdvice(data,{code,name,now=Date.now(),quote}={}){
 if(!data||data.period!=='minute'||data.code!==code||data.identityVerified!==true||data.name&&data.name!==name||!Number.isFinite(data.sampledAt)||data.sampledAt>now||!pos(data.prevClose)||!quote||quote.code!==code||quote.name!==name||!pos(quote.prevClose)||Math.abs(data.prevClose/quote.prevClose-1)>.001||!Number.isFinite(quote.time)||quote.time>now||now-quote.time>15000)return null;
 const r=analyzeIntraday(data.bars,{code,name,prevClose:data.prevClose,now,sampledAt:data.sampledAt,source:data.source});
 if(!r.available||!r.fresh||!r.latest||now-r.latest.confirmedAt>10*60000)return null;
 return {version:r.version,source:r.source,asOf:r.asOf,phase:r.phase,...r.latest};
}
