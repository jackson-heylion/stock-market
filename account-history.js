// Daily account equity: replay actual simulated executions using unadjusted closing prices.
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const round=x=>Math.round(x*100)/100;
const validDate=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x);
export function accountHistory({initialCash,trades=[],cash,holdings=[],calendar=[],daily={},snapshots=[],through}){
 const tradingDays=[...new Set(calendar.filter(d=>validDate(d)&&d<=through))].sort();
 const saved=new Map();
 for(const s of snapshots)if(validDate(s.date)&&s.date<=through&&s.missingQuotes===0&&finite(s.cash)&&finite(s.marketValue)&&finite(s.total)&&Math.abs(s.total-s.cash-s.marketValue)<0.02)saved.set(s.date,{date:s.date,cash:s.cash,marketValue:s.marketValue,total:s.total,source:'账本历史估值'});
 const ordered=[...trades].sort((a,b)=>String(a.date).localeCompare(String(b.date)));
 const qty=new Map();let balance=initialCash,complete=finite(initialCash)&&finite(cash);
 const apply=t=>{
  if(!validDate(t.date)||!['BUY','SELL'].includes(t.side)||!Number.isInteger(t.quantity)||t.quantity<=0||!finite(t.gross)||!finite(t.fee)||t.gross<=0||t.fee<0){complete=false;return;}
  const q=(qty.get(t.code)||0)+(t.side==='BUY'?t.quantity:-t.quantity);
  if(q<0)complete=false;
  qty.set(t.code,q);balance=round(balance+(t.side==='BUY'?-t.gross-t.fee:t.gross-t.fee));
 };
 for(const t of ordered)apply(t);
 const expected=new Map(holdings.map(h=>[h.code,h.quantity]));
 complete=complete&&Math.abs(balance-cash)<0.02&&[...new Set([...qty.keys(),...expected.keys()])].every(c=>(qty.get(c)||0)===(expected.get(c)||0));
 if(!complete)return {rows:[...saved.values()].sort((a,b)=>a.date.localeCompare(b.date)),missing:[],replay:false,calendar:tradingDays,inception:null};
 const start=ordered[0]?.date||[...saved.keys()].sort()[0];
 if(!start)return {rows:[],missing:[],replay:true,calendar:tradingDays,inception:null};
 const dates=[...new Set(calendar.filter(d=>validDate(d)&&d>=start&&d<=through))].sort();
 const priceMaps=new Map(Object.entries(daily).map(([c,bars])=>[c,new Map(bars.filter(b=>validDate(b.date)&&finite(b.close)&&b.close>0).map(b=>[b.date,b.close]))]));
 qty.clear();balance=initialCash;let index=0;const missing=[];
 for(const date of dates){
  while(index<ordered.length&&ordered[index].date<=date)apply(ordered[index++]);
  let value=0,ok=true;
  for(const [code,q] of qty){
   if(!q)continue;
   const close=priceMaps.get(code)?.get(date);
   if(!finite(close)||close<=0){ok=false;break;}
   value+=q*close;
  }
  if(ok){value=round(value);saved.set(date,{date,cash:balance,marketValue:value,total:round(balance+value),source:'历史成交 + 未复权收盘价'});}
  else if(!saved.has(date))missing.push(date);
 }
 return {rows:[...saved.values()].sort((a,b)=>a.date.localeCompare(b.date)),missing,replay:true,calendar:tradingDays,inception:start};
}
export function completedThrough(now=new Date()){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now);
 const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));
 const date=p.year+'-'+p.month+'-'+p.day;
 // Exclude incomplete daily candles, including the closing auction.
 if(Number(p.hour)*60+Number(p.minute)>=15*60+10)return date;
 return new Date(Date.parse(date+'T00:00:00Z')-86400000).toISOString().slice(0,10);
}
export async function loadAccountHistory(account,loadBars,{now=new Date()}={}){
 const through=completedThrough(now),codes=[...new Set(account.trades.map(t=>t.code))];
 const daily={};let calendar=[],failed=false;
 try{calendar=(await loadBars('sh000001',{limit:250})).map(b=>b.date);}catch{failed=true;}
 // Limit concurrent requests; each failed security produces gaps rather than synthetic prices.
 let i=0;
 await Promise.all(Array.from({length:Math.min(5,codes.length)},async()=>{while(i<codes.length){const code=codes[i++];try{daily[code]=await loadBars(code,{limit:250});}catch{failed=true;}}}));
 return {...accountHistory({...account,calendar,daily,through}),through,failed};
}
