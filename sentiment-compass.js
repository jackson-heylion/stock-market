import {classifyCommunity} from './community.js';
import {getNewsTerms} from './market-radar.js';
const H=3600000;
const finite=Number.isFinite;
const unique=rows=>{const seen=new Set();return rows.filter(x=>{const title=String(x.title||'').replace(/\s+/g,'').trim(),k=x.source+':'+title;if(title.length<2||seen.has(k))return false;seen.add(k);return true;});};
function measure(rows,min=10){
 const counts={positive:0,negative:0,mixed:0,neutral:0};
 for(const x of rows)counts[classifyCommunity(x.title).tone]++;
 const directional=counts.positive+counts.negative,total=rows.length;
 return {total,counts,coverage:total?directional/total:0,score:total>=min&&directional>=5&&directional/total>=.15?100*(counts.positive-counts.negative)/directional:null};
}
export function sentimentCompass(snapshot,{now=Date.now(),hours=6}={}){
 const unavailable={state:'样本不足',score:null,confidence:'不足',sources:[],stocks:[],total:0,attentionChange:null,directionChange:null,topics:[],available:false,asOf:null,reason:'没有近24小时有效社区快照'};
 if(!snapshot||!finite(snapshot.receivedAt)||snapshot.receivedAt>now||now-snapshot.receivedAt>24*H)return unavailable;
 const health=snapshot.boards||[],ok=new Set(health.filter(b=>b.status==='ok').map(b=>b.source+':'+b.code));
 const rows=unique((snapshot.rows||[]).filter(x=>finite(x.time)&&x.time<=now&&now-x.time<=hours*2*H&&x.timeKind!=='activity'&&ok.has(x.source+':'+x.code)));
 const recent=rows.filter(x=>now-x.time<=hours*H),prior=rows.filter(x=>now-x.time>hours*H);
 const sources=[...new Set(health.map(x=>x.source).concat(recent.map(x=>x.source)))].filter(Boolean).map(source=>{
  const current=recent.filter(x=>x.source===source),previous=prior.filter(x=>x.source===source);
  const m=measure(current),boards=health.filter(b=>b.source===source);
  const comparable=new Set(previous.map(x=>x.code).filter(c=>current.some(x=>x.code===c)&&ok.has(source+':'+c)));
  const currentComparable=current.filter(x=>comparable.has(x.code)),priorComparable=previous.filter(x=>comparable.has(x.code));
  const n=currentComparable.length,p=priorComparable.length,old=measure(priorComparable),freshMeasure=measure(currentComparable);
  return {source,...m,previous:p,comparable:n,attentionChange:!snapshot.truncated&&p>=10?(n/p-1)*100:null,directionChange:!snapshot.truncated&&old.score!==null&&freshMeasure.score!==null?freshMeasure.score-old.score:null,ok:boards.filter(b=>b.status==='ok').length,boards:boards.length};
 });
 const usable=sources.filter(s=>s.ok>0&&s.score!==null),fresh=now-snapshot.receivedAt<=2*H&&!snapshot.historical;
 const score=usable.length?Math.round(usable.reduce((s,x)=>s+x.score,0)/usable.length):null;
 const comparable=usable.filter(x=>x.attentionChange!==null),attentionChange=comparable.length?Math.round(comparable.reduce((s,x)=>s+x.attentionChange,0)/comparable.length):null;
 const divergence=usable.length>=2&&Math.max(...usable.map(x=>x.score))-Math.min(...usable.map(x=>x.score))>=50;
 const comparableDirection=usable.filter(x=>x.directionChange!==null),directionChange=comparableDirection.length?Math.round(comparableDirection.reduce((s,x)=>s+x.directionChange,0)/comparableDirection.length):null;
 const confidence=!fresh||!usable.length?'不足':usable.length>=2&&usable.every(x=>x.total>=20&&x.coverage>=.25)&&recent.length>=40&&!snapshot.truncated?'较高':'有限';
 const state=score===null?'样本不足':divergence?'跨平台分歧':score>=30?'偏多':score<=-30?'偏空':'方向中性';
 const stocks=[...new Set(recent.filter(x=>/^\d{6}$/.test(x.code)).map(x=>x.code))].map(code=>{
  const cur=recent.filter(x=>x.code===code),prev=prior.filter(x=>x.code===code),m=measure(cur,8);
  const comparable=cur.every(x=>ok.has(x.source+':'+code));
  return {code,name:cur[0].board||code,...m,attentionChange:!snapshot.truncated&&comparable&&prev.length>=8?(cur.length/prev.length-1)*100:null};
 }).sort((a,b)=>b.total-a.total||a.code.localeCompare(b.code));
 const topics=getNewsTerms(recent,{now,maxAgeMs:hours*H,limit:12}).map(t=>{const matches=recent.filter(x=>x.title.toUpperCase().includes(t.word.toUpperCase())),m=measure(matches,8);return {word:t.word,count:matches.length,score:m.score,coverage:m.coverage};});
 return {state,score,confidence,sources,stocks,topics,total:recent.length,attentionChange,directionChange,truncated:Boolean(snapshot.truncated),available:fresh&&usable.length>0,asOf:snapshot.receivedAt,
  reason:(confidence==='不足'?'快照不够新或方向样本不足':confidence==='有限'?'仅有限社区样本，不推断全市场情绪':'多平台等权方向，仅为社区样本')+(snapshot.truncated?'；快照触及样本上限，暂停热度变化比较':'')};
}
// Advisory signal, never an order authorization or substitute for current quotes.
export function sentimentAdvice(compass,code,marketPct){
 if(!compass?.available)return null;
 const s=compass.stocks?.find(x=>x.code===code);
 if(!s||s.score===null||s.total<8)return null;
 if(s.score>=35&&finite(marketPct)&&marketPct<0)return {label:'舆情偏多但价格走弱',kind:'divergence',score:s.score,count:s.total};
 if(s.score<=-35&&finite(marketPct)&&marketPct>0)return {label:'舆情偏空但价格走强',kind:'divergence',score:s.score,count:s.total};
 if(s.score>=35&&s.attentionChange!==null&&s.attentionChange>=50)return {label:'讨论升温且偏多，留意拥挤',kind:'crowding',score:s.score,count:s.total};
 return {label:s.score>=35?'社区样本偏多':s.score<=-35?'社区样本偏空':'社区方向中性',kind:'observe',score:s.score,count:s.total};
}
