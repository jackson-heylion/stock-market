// Only actual ledger executions, never strategy suggestions or quote timestamps.
const pos=n=>Number.isFinite(n)&&n>0;
const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d);
const cn=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function minute(t){
 if(typeof t!=='string'||!/(?:Z|[+-]\d{2}:\d{2})$/.test(t))return null;
 const v=Date.parse(t);if(!Number.isFinite(v))return null;
 return cn.format(new Date(v)).replace(',','');
}
export function personalTradeMarkers({code,period,bars=[],short=[],wave=[],account='all'}){
 if(!['minute','day'].includes(period))return {groups:[],unmatched:[],trades:[],total:0};
 const slot=d=>{const m=String(d).match(/^\d{4}-\d{2}-\d{2} (\d{2}):(\d{2})$/);if(!m||Number(m[2])>59)return false;const t=Number(m[1])*60+Number(m[2]);return t>=570&&t<=690||t>=780&&t<=900;};
 const dates=new Set(bars.filter(b=>period==='minute'?slot(b.date)&&pos(b.price):validDate(b.date)&&pos(b.high)&&pos(b.low)).map(b=>b.date)),day=period==='minute'?[...dates].map(d=>String(d).slice(0,10)).filter(validDate).sort().at(-1):null;
 const entries=[['short',short],['wave',wave]].filter(([a])=>account==='all'||a===account).flatMap(([a,list])=>list.filter(t=>t.code===code&&['BUY','SELL'].includes(t.side)&&validDate(t.date)&&pos(t.price)&&Number.isInteger(t.quantity)&&t.quantity>0).map(t=>({account:a,side:t.side,date:t.date,minute:minute(t.executedAt),price:t.price,quantity:t.quantity,fee:Number.isFinite(t.fee)?t.fee:null})));
 const visible=period==='minute'?entries.filter(t=>t.date===day):entries;
 const by=new Map(),unmatched=[];
 for(const t of visible){
  const at=period==='day'?t.date:t.minute;
  if(!at||!at.startsWith(t.date)||!dates.has(at)){unmatched.push({...t,reason:period==='minute'&&!t.minute?'成交时分未记录':'图表无对应行情'});continue;}
  const k=at+':'+t.side;const group=by.get(k)||{date:at,side:t.side,trades:[]};group.trades.push(t);by.set(k,group);
 }
 return {groups:[...by.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.side.localeCompare(b.side)),unmatched,trades:visible,total:visible.length};
}
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const accountName=a=>a==='short'?'短线':'波段';
const sideName=s=>s==='BUY'?'买入':'卖出';
export function tradeMarkerLabel(g){return g.trades.map(t=>accountName(t.account)+' '+sideName(t.side)+' '+t.quantity+'股 ¥'+t.price.toFixed(3)).join('；');}
export function tradeMarkerSvg(g,x,y){
 const buy=g.side==='BUY',color=buy?'#e65f74':'#4ac3a6',cy=y+(buy?15:-15);
 return '<g class="personal-trade-marker" data-side="'+g.side+'" data-date="'+esc(g.date)+'" role="img" aria-label="'+esc(tradeMarkerLabel(g))+'"><title>'+esc(tradeMarkerLabel(g))+'</title><path d="M'+x+' '+y+'V'+cy+'" stroke="'+color+'" stroke-width="1.5"/><rect x="'+(x-9)+'" y="'+(cy-8)+'" width="18" height="16" rx="4" fill="'+color+'"/><text x="'+x+'" y="'+(cy+4)+'" text-anchor="middle" fill="#111" font-size="11" font-weight="bold">'+(buy?'B':'S')+'</text></g>';
}
export function renderTradeMarkers(result,{enabled=true,account='all',period='minute',waveLoaded=true}={}){
 const r=result||{groups:[],unmatched:[],trades:[],total:0};
 return '<section class="trade-marker-panel" data-testid="personal-trade-points"><div class="workspace-toolbar"><strong>个人买卖点</strong><div class="action-row">'+[['all','全部账户'],['short','短线'],['wave','波段']].map(([id,label])=>'<button class="btn mini '+(account===id?'primary':'subtle')+'" data-action="trade-mark-account" data-value="'+id+'" aria-pressed="'+(account===id)+'">'+label+'</button>').join('')+'<button class="btn mini subtle" data-action="trade-mark-toggle" aria-pressed="'+enabled+'">'+(enabled?'隐藏买卖点':'显示买卖点')+'</button></div></div><p class="hint"><span class="up">B 买入</span> · <span class="down">S 卖出</span> · '+r.groups.reduce((n,g)=>n+g.trades.length,0)+' / '+r.total+' 笔可定位'+(!waveLoaded&&account!=='short'?' · 波段账本未加载':'')+'；'+(period==='day'?'日K为前复权时按成交日期定位，原始成交价仅在明细显示。':'分时按实际成交时分与行情对应，标记锚定分时线；无时分不猜测。')+'</p>'+
 (!enabled?'': '<details data-detail-key="personal-trades"><summary>成交明细（'+r.total+'笔，'+r.unmatched.length+'笔无法定位，最多展示最近50笔）</summary><div class="table-wrap workspace-table"><table class="data-table"><thead><tr><th>成交时间</th><th>账户</th><th>方向</th><th>成交价</th><th>数量</th><th>定位</th></tr></thead><tbody>'+r.trades.slice().reverse().slice(0,50).map(t=>'<tr><td>'+esc(t.minute||t.date+'（时分未知）')+'</td><td>'+accountName(t.account)+'</td><td class="'+(t.side==='BUY'?'up':'down')+'">'+sideName(t.side)+'</td><td>¥'+t.price.toFixed(3)+'</td><td>'+t.quantity+'</td><td>'+esc(r.groups.some(g=>g.trades.includes(t))?'图上已标记':period==='minute'&&!t.minute?'缺少成交时分':'图表无对应行情')+'</td></tr>').join('')+'</tbody></table></div></details>')+'</section>';
}
