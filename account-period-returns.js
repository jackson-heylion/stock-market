const finite=n=>typeof n==='number'&&Number.isFinite(n);
const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d);
const round=n=>Math.round(n*100)/100;
function change(start,end){return finite(start)&&start>0&&finite(end)?{pnl:round(end-start),rate:(end/start-1)*100}:{pnl:null,rate:null};}
// Account P&L is equity change, not security price change or sum of sell profits.
// Calendar adjacency is mandatory for daily returns. Monthly returns use exact endpoints.
export function periodReturns(history,initialCash){
 const rows=(history?.rows||[]).filter(r=>validDate(r.date)&&finite(r.total)).slice().sort((a,b)=>a.date.localeCompare(b.date));
 const by=new Map(rows.map(r=>[r.date,r]));
 const allDays=[...new Set((history?.calendar||[]).filter(validDate))].sort();
 const start=history?.replay&&validDate(history.inception)?history.inception:rows[0]?.date;
 if(!start)return {daily:[],monthly:[],latestMonth:null};
 const end=allDays.at(-1)||rows.at(-1)?.date;
 const dates=[...new Set([...allDays.filter(d=>d>=start),...rows.map(r=>r.date)])].sort();
 const baseline=d=>{
  if(history.replay&&history.inception===d&&allDays.includes(d)&&finite(initialCash)&&initialCash>0)return {value:initialCash,date:'开户本金'};
  const i=allDays.indexOf(d);
  if(i<=0)return {value:null,date:null};
  const prev=allDays[i-1];return {value:by.get(prev)?.total??null,date:prev};
 };
 const daily=dates.map(date=>{
  const b=baseline(date),v=by.get(date)?.total??null;
  return {date,opening:b.value,closing:v,baseDate:b.date,...change(b.value,v)};
 });
 const months=new Map();for(const date of dates){const m=date.slice(0,7);if(!months.has(m))months.set(m,[]);months.get(m).push(date);}
 const monthly=[...months].map(([month,ds])=>{
  const first=ds[0],last=ds.at(-1),b=baseline(first),closing=by.get(last)?.total??null;
  // If the calendar window starts inside a month and no verified inception/baseline, unknown.
  return {month,first,last,opening:b.value,closing,baseDate:b.date,...change(b.value,closing),partial:month===end?.slice(0,7),availableDays:ds.filter(d=>by.has(d)).length,expectedDays:ds.length};
 });
 return {daily,monthly,latestMonth:monthly.at(-1)||null};
}
