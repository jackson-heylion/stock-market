import {shDate,sellableQuantity} from './engine.js';
import {referencePrice,verifiedQuote} from './valuation.js';
import {holdingReturns} from './holding-returns.js';
import {session} from './market.js';
const finite=Number.isFinite;
const positive=x=>finite(x)&&x>0;
export function buildHoldingMonitor({holdings=[],trades=[],quotes={},cash,initialCash,robot=false,realizedByCode={},now=Date.now()}){
 const date=shDate(new Date(now)),active=holdings.filter(h=>h.quantity>0),effective={},refs=new Map();
 const prepared=active.map(h=>{
  const savedPrice=h.quote??h.lastPrice,savedDate=h.priceDate??h.lastPriceDate;
  const saved=positive(savedPrice)?{price:savedPrice,date:savedDate||'',source:h.priceSource||'账本参考价',quoteTime:h.quoteTime,markedAt:h.markedAt}:null;
  const q=quotes[h.code]?.code===h.code?quotes[h.code]:null;
  const ref=referencePrice(saved,q,now);
  if(q&&Number.isFinite(q.time)&&ref?.quoteTime===q.time&&!ref.source?.startsWith('用户手动'))effective[h.code]=q;
  refs.set(h.code,ref);
  return {...h,quote:ref?.price??null,lastPrice:ref?.price??null,priceDate:ref?.date||null,lastPriceDate:ref?.date||null};
 });
 // Include same-day cleared securities when calculating the account's day P&L.
 for(const t of trades)if(t.date===date&&!refs.has(t.code)&&quotes[t.code]?.code===t.code)effective[t.code]=quotes[t.code];
 const result=holdingReturns({holdings:prepared,trades,quotes:effective,cash,initialCash,date,now,robot,realizedByCode});
 const by=new Map(result.rows.map(x=>[x.code,x]));
 const threshold=robot?-8:-4;
 const rows=prepared.map(h=>{
  const x=by.get(h.code),q=effective[h.code],ref=refs.get(h.code),fresh=Boolean(q&&verifiedQuote(q,now));
  const cost=h.totalCost??h.cost,avgCost=positive(cost)?cost/h.quantity:null;
  const floatingRate=positive(cost)&&finite(x.unrealized)?x.unrealized/cost*100:null;
  const change=fresh&&positive(q.prevClose)?(q.price/q.prevClose-1)*100:null;
  const available=robot?null:Math.min(h.quantity,sellableQuantity({trades},h.code,date));
  const risk=!fresh?'quote':floatingRate!==null&&floatingRate<=threshold?'stop':change!==null&&change<=-5?'weak':'normal';
  return {...x,avgCost,floatingRate,change,available,frozen:available===null?null:h.quantity-available,
   weight:positive(result.total)&&finite(x.value)?x.value/result.total*100:null,
   priceSource:ref?.source||'无参考报价',quoteTime:ref?.quoteTime??null,
   fresh,quoteStatus:fresh?(session(now)==='open'?'盘中有效报价':'当日参考报价'):ref?.price?'历史/未核验参考价':'报价缺失',risk};
 });
 const complete=rows.every(x=>finite(x.value));
 return {rows,date,total:result.total,day:result.day,dayRate:result.dayRate,cash,
  marketValue:complete?Math.round(rows.reduce((s,x)=>s+x.value,0)*100)/100:null,
  fresh:rows.filter(x=>x.fresh).length,riskCount:rows.filter(x=>x.risk==='stop'||x.risk==='weak').length,
  missing:rows.filter(x=>!x.fresh).length,threshold};
}
export function monitorRows(rows,{filter='all',sort='value',descending=true}={}){
 const selected=rows.filter(x=>filter==='all'||filter==='risk'&&['stop','weak'].includes(x.risk)||filter==='quote'&&!x.fresh||filter==='sellable'&&x.available>0);
 const keys=['value','day','floatingRate','change','weight','available','cumulative','name'];
 const key=keys.includes(sort)?sort:'value';
 return [...selected].sort((a,b)=>{
  const x=a[key],y=b[key],valid=v=>typeof v==='string'||finite(v);
  if(!valid(x))return valid(y)?1:a.code.localeCompare(b.code);
  if(!valid(y))return -1;
  const n=typeof x==='string'?x.localeCompare(y,'zh-CN'):x-y;
  return n*(descending?-1:1)||a.code.localeCompare(b.code);
 });
}
