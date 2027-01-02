import {personalTradeMarkers,renderTradeMarkers} from './trade-markers.js';
import {periodReturns} from './account-period-returns.js';
import {analyzeIntraday} from './intraday-signals.js';
import {renderIntradaySignals} from './intraday-view.js';
import {loadFundamentalSnapshot,compileWaveEvidence,manualNote,createNoteStore,mergeDisclosures} from './fundamental-evidence.js';
import {renderFundamentals} from './fundamental-view.js';
import {createDataHealth} from './data-health.js';
import {createResearchStore} from './data-contract.js';
import {renderDataHealth} from './data-health-view.js';
import {searchDirectoryStocks} from './stock-directory.js';
import {manualQuoteCheck,applyManualOrder,manualPreviewCheck} from './manual-order.js';
import {loadBenchmarkHistory,historicalModels} from './benchmark-research.js';
import {loadStockProfile} from './stock-profile.js';
import {benchmarksFor} from './model-benchmarks.js';
import {STRATEGIES,MODES,collectStrategy,planStrategy,applyShort} from './dual-strategy.js';
import {registeredStock,validSymbol,sellableQuantity} from './engine.js';
import {SECURITIES, MODEL_DEFINITIONS, SNAPSHOT_DATE, BUDGET_PER_STOCK} from './seed.js';
import {STORAGE_KEY, initialState, cloneState, portfolio, positions, executeTrade, markPrice, budgetQuantity, fees, feeTotal, modelEvidence, validateState, shDate, migrateCapital} from './engine.js';
import {getQuotes,getHistory,quoteState,session,POLL_MS} from './market.js';
import {chartSvg,showMinutePoint} from './charts.js';
import {holdingReturns} from './holding-returns.js';
import {buildHoldingMonitor,monitorRows} from './holding-monitor.js';
import {loadAccountHistory,completedThrough} from './account-history.js';
import {getDailyBars} from './market.js';
import {collectManualAfternoon,planManualAfternoon,applyManualAfternoon,MANUAL_VERSION,manualKey,manualVersion} from './manual-afternoon.js';
import {afternoonWindow,strategyWindow,slotLabel,clock} from './afternoon-rules.js';
import {editLedger as writeLedger} from './ledger-store.js';
import {referencePrice,verifiedQuote} from './valuation.js';
import {initTheme,applyTheme,THEME_KEY} from './theme.js';
import {PREF_KEY,readPrefs,savePrefs,resetPrefs,DEFAULT_PREFS} from './preferences.js';
import {renderRadar,refreshRadar,handleRadarClick} from './radar-view.js';
import {getRadarSnapshot} from './radar-snapshot.js';
import {proposeTailOrders,TAIL_POLICY} from './tail-strategy.js';
import {HOLD_POLICY,holdWindow,applyLocalOpening} from './holding-opening.js';
import {renderMarketTerminal,handleTerminalClick,terminalSearchInput,refreshTerminal,setTerminalPageSize,clearTerminalRecent,clearTerminalFollows} from './market-terminal.js';
import {INDEXES,SCOPES,RANK_MODES,getMarketIndices,getRankings,getSectors,getMarketBreadth,getIndexHistory} from './market-center.js';
let uiPrefs=readPrefs();
let researchHost=null;
let state;let page='overview';let accountView='manual';let strategySlot='afternoon';let manualAfternoonBusy=false,manualAfternoonPreview={},manualAfternoonError={};let releaseVersion='未核验';let lastQuoteAt=0;let morningReport=null;let morningError='';let morningLastRead=0;let morningLoading=false;let botAccount=null;let botError='';let botLoadedAt=0;let botLoading=false;let liveQuotes={};let quoteError='';let quotePath='历史快照';
let chartCode='601133',chartPeriod='minute',minuteSignalsEnabled=true,tradeMarkersEnabled=true,tradeMarkerAccount='all';const chartCache=new Map();const chartPending=new Set();let polling=false;
let indexKey='sh000001',indexPeriod='minute';let rankFetchSeq=0;const pendingIndexCharts=new Set();
const indexChartCache=new Map(),externalStockLookup=new Map();
let marketBoard={indices:[],breadth:null,sectors:[],leaders:[],updatedAt:0,errors:[],loading:false};
let ranked={rows:[],total:null,updatedAt:0,loading:false,error:'',mode:'gainers',scope:'all',search:''};
function displayState(){
 const prices={...state.prices};
 for(const [code,q] of Object.entries(liveQuotes)){if(stock(code)){const ref=referencePrice(prices[code],q);if(ref)prices[code]=ref;}}
 return {...state,prices};
}
function priceInfo(code){return liveQuotes[code]||null;}
function latestLabel(code){
 const q=priceInfo(code);if(!q)return '11月19日历史快照';
 const s=quoteState(q);return q.source+' · '+s.label+(q.time?' · '+new Date(q.time).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):' · 时间未核验');
}

const $=s=>s==='#main'&&researchHost?researchHost.root:document.querySelector(s);
const editLedger=(update,options)=>writeLedger(update,researchHost?{...options,onDatabaseSaved:researchHost.onSaved}:options);
const quoteProxy=()=>researchHost?location.origin:new URLSearchParams(location.search).get('proxy')||'';
const money=n=>Number(n).toLocaleString('zh-CN',{style:'currency',currency:'CNY',minimumFractionDigits:2,maximumFractionDigits:2});
const num=n=>Number(n).toLocaleString('zh-CN',{maximumFractionDigits:2});
const signed=n=>`${n>=0?'+':''}${Number(n).toFixed(2)}%`;
const cls=n=>n>0?'up':n<0?'down':'muted';
const pnlMoney=n=>Number.isFinite(n)?(n>0?'+':'')+money(n):'--';
const pnlPct=n=>Number.isFinite(n)?signed(n):'--';
function manualReturns(){const display=displayState(),p=portfolio(display);const quotes=Object.fromEntries(Object.entries(liveQuotes).filter(([c,q])=>!display.prices[c]?.source?.startsWith('用户手动')));return holdingReturns({holdings:p.holds,trades:state.trades,quotes,cash:p.cash,initialCash:state.initialCash});}
function robotReturns(){const b=botAccount;return holdingReturns({holdings:Object.values(b.holdings||{}),trades:b.trades,quotes:liveQuotes,cash:b.cash,initialCash:b.initialCash,robot:true,realizedByCode:b.archivedRealized||{}});}
const e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const stock=code=>registeredStock(state,code);
function toast(message){if(researchHost){researchHost.notify(message);return;}const el=$('#toast');if(!el)return;el.textContent=message;el.classList.add('visible');clearTimeout(window.__notice);window.__notice=setTimeout(()=>el.classList.remove('visible'),3600);}
function load(){
 try{
  const raw=localStorage.getItem(STORAGE_KEY);
  if(!raw)return initialState();
  const v=JSON.parse(raw);
  const upgraded=migrateCapital(v);
  if(upgraded){
   if(upgraded!==v){
    // Migration is committed by the unified locked initializer.
   }
   return upgraded;
  }
  throw Error('已有浏览器账本未通过合法性检查，拒绝自动覆盖；请先备份本地存储');
 }catch(err){
  // Never silently erase an inaccessible or un-migratable existing paper ledger.
  try{if(localStorage.getItem(STORAGE_KEY))throw err;}catch(e){throw e;}
 }
 return initialState();
}
function persist(next){try{localStorage.setItem(STORAGE_KEY,JSON.stringify(next));return true;}catch{return false;}}
async function transaction(updater){
 const result=await editLedger(updater);
 if(!result.ok){toast(result.error);return false;}
 state=result.state;render();toast(result.message||(researchHost?'已保存到数据库':'已保存到本地浏览器'));return true;
}
const titleMap={settings:'设置',overview:'资产总览',watchlist:'持仓监控',models:'策略中心',trades:'成交流水',charts:'行情图表',market:'大盘市场',quotes:'行情中心',radar:'市场雷达'};
const WORKSPACE_SECTIONS={overview:[['summary','资产走势'],['daily-pnl','每日盈亏'],['monthly-pnl','每月盈亏'],['holdings','持仓明细'],['allocation','资产配置']],models:[['held','持仓处理'],['candidates','新标的'],['results','执行结果'],['research','经典标杆'],['custom','自定义标杆'],['fundamentals','基本面证据'],['archive','历史档案']],charts:[['chart','行情走势'],['metrics','短线 / 波段指标'],['character','股性评分'],['boards','板块与涨跌停'],['community','社区舆情'],['fundamentals','基本面证据'],['account','关联账户']],market:[['indices','指数与温度'],['leaders','行业与领涨']],settings:[['account','账户资金'],['market','行情图表'],['display','显示更新'],['robot','策略任务'],['data','数据健康'],['backup','备份恢复']]};
const workspaceView=Object.fromEntries(Object.entries(WORKSPACE_SECTIONS).map(([k,v])=>[k,v[0][0]]));
function showWorkspace(next,{code,section,account,period,query}={}){
 const switchedAccount=account&&account!==accountView;
 page=next;
 if(account)accountView=account;
 if(switchedAccount){monitorFilter='all';monitorPage=1;ledgerPage=1;ledgerSide='all';}
 if(next==='charts'){
  if(validSymbol(code))chartCode=code;
  chartPeriod=['minute','day','week','month'].includes(period)?period:uiPrefs.defaultChartPeriod;
 }
 const sections=WORKSPACE_SECTIONS[next];
 const hasSection=sections?.some(([id])=>id===section);
 if(hasSection)workspaceView[next]=section;
 else if(researchHost&&sections)workspaceView[next]=sections[0][0];
 if(next==='overview')periodPage=1;
 render();
 if(next==='charts')void requestChart();
 if(next==='market'){void refreshMarket();void requestIndexChart();}
 if(next==='quotes'){
  const redraw=()=>{if(page==='quotes')render();},sinaRelay=Boolean(researchHost);
  if(query)terminalSearchInput(query,redraw,true,sinaRelay);
  else if(section==='follow')handleTerminalClick({dataset:{action:'mt-view',value:'follow'}},{rerender:redraw,sinaRelay,notify:toast});
  else void refreshTerminal(false,redraw,sinaRelay);
 }
 if(accountView==='robot'&&['overview','models','trades','watchlist'].includes(next)||
    uiPrefs.autoBotRefresh&&['models','trades','watchlist'].includes(next))void refreshBot();
 if(next==='watchlist'&&uiPrefs.autoQuotes)void refreshQuotes();
 if(next==='models')void refreshMorning();
 if(['models','charts'].includes(next)&&workspaceView[next]==='fundamentals')void refreshFundamentals();
 if(next==='settings'&&workspaceView.settings==='data')void refreshDataHealth();
 if(next==='radar')void refreshRadar({onUpdate:()=>{if(page==='radar')render();}});
}

function navigateWorkspace(next,options={}){
 if(researchHost){researchHost.onNavigate(next,{account:accountView,...options});return;}
 showWorkspace(next,options);
 window.scrollTo(0,0);
}

export function mountResearch(root,callbacks){
 const lifetime=new AbortController();
 const host={root,...callbacks};
 researchHost=host;
 uiPrefs=readPrefs();
 applyUiPrefs();
 bindWorkspaceEvents(root,lifetime.signal);
 loadReleaseVersion();
 planPoll(lifetime.signal);
 let lastRoute='';
 return {
  show(view,ledger,theme){
   state=ledger;
   host.theme=theme;
   const key=JSON.stringify(view);
   if(key===lastRoute){render();return;}
   lastRoute=key;
   showWorkspace(view.page,view);
   if(uiPrefs.autoQuotes)void refreshQuotes();
  },
  dispose(){lifetime.abort();if(researchHost===host)researchHost=null;},
 };
}
let ledgerPage=1,ledgerSide='all';
const ledgerRows=rows=>rows.filter(t=>ledgerSide==='all'||t.side===ledgerSide).slice().reverse();
function ledgerSlice(rows){const list=ledgerRows(rows),max=Math.max(1,Math.ceil(list.length/25));ledgerPage=Math.min(Math.max(1,ledgerPage),max);return list.slice((ledgerPage-1)*25,ledgerPage*25);}
function ledgerControls(rows){const list=ledgerRows(rows),max=Math.max(1,Math.ceil(list.length/25));ledgerPage=Math.min(Math.max(1,ledgerPage),max);return '<div class="workspace-toolbar"><div class="core-tabs">'+[['all','全部'],['BUY','买入'],['SELL','卖出']].map(([id,label])=>'<button class="btn mini '+(ledgerSide===id?'primary':'subtle')+'" data-action="ledger-side" data-value="'+id+'">'+label+'</button>').join('')+'</div><div class="action-row"><button class="btn mini subtle" data-action="ledger-page" data-value="prev" '+(ledgerPage<=1?'disabled':'')+'>上一页</button><span>'+ledgerPage+' / '+max+' 页 · '+list.length+'笔</span><button class="btn mini subtle" data-action="ledger-page" data-value="next" '+(ledgerPage>=max?'disabled':'')+'>下一页</button></div></div>';}
function workspaceTabs(key,labels=WORKSPACE_SECTIONS[key]){
 return '<nav class="workspace-tabs" aria-label="内容分区">'+labels.map(([id,label])=>'<button class="'+(workspaceView[key]===id?'active':'')+'" aria-pressed="'+(workspaceView[key]===id)+'" data-action="workspace-tab" data-group="'+key+'" data-value="'+id+'">'+label+'</button>').join('')+'</nav>';
}
function render(){
 const oldMain=$('#main');if(!oldMain||!state)return;
 if(!researchHost){
  const primary=['market','charts'].includes(page)?'quotes':page;
  document.querySelectorAll('.nav-link').forEach(b=>b.classList.toggle('active',b.dataset.page===primary));
  $('#page-heading').textContent=titleMap[page];
  oldMain.classList.toggle('market-terminal-main',page==='quotes');
 }
 const viewKey=page+':'+(workspaceView[page]||'')+':'+accountView;
 const sameView=oldMain.dataset.viewKey===viewKey;
 const scrollable='.workspace-feed,.workspace-table,.workspace-tabs,.mt-table-wrap';
 const scrollState=sameView?[...oldMain.querySelectorAll(scrollable)].map(el=>[el.scrollLeft,el.scrollTop]):[];
 const openDetails=sameView?new Set([...oldMain.querySelectorAll('details[open][data-detail-key]')].map(el=>el.dataset.detailKey)):new Set();
 const archiveOpen=Boolean(document.querySelector('.strategy-archive')?.open);
 const searchFocused=document.activeElement?.id==='mt-search',selection=searchFocused?document.activeElement.selectionStart:null;
 const view={overview:renderOverview,watchlist:renderWatchlist,models:renderModels,trades:renderTrades,charts:renderCharts,market:renderMarketDashboard,quotes:renderMarketTerminal,radar:()=>renderRadar({inWorkspace:Boolean(researchHost)}),settings:renderSettings}[page];
 oldMain.innerHTML=view();
 if(!researchHost&&['market','quotes','charts'].includes(page))oldMain.insertAdjacentHTML('afterbegin','<div class="core-tabs">'+[['quotes','全市场'],['market','大盘'],['watchlist','持仓监控'],['charts','走势图']].map(([id,label])=>'<button class="btn mini '+(page===id?'primary':'subtle')+'" data-page="'+id+'">'+label+'</button>').join('')+'</div>');
 oldMain.dataset.viewKey=viewKey;
 if(sameView){[...oldMain.querySelectorAll(scrollable)].forEach((el,i)=>{if(scrollState[i]){el.scrollLeft=scrollState[i][0];el.scrollTop=scrollState[i][1];}});oldMain.querySelectorAll('details[data-detail-key]').forEach(el=>{el.open=openDetails.has(el.dataset.detailKey);});}
 if(archiveOpen){const archive=document.querySelector('.strategy-archive');if(archive)archive.open=true;}
 const version=$('#release-info');if(version)version.textContent='版本 '+releaseVersion+' · 报价取数 '+(lastQuoteAt?new Date(lastQuoteAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'尚未连接');
 if(searchFocused&&page==='quotes'){const field=$('#mt-search');if(field){field.focus();try{field.setSelectionRange(selection,selection);}catch{}}}
 const status=$('#market-status');if(status){
 const count=Object.values(liveQuotes).filter(q=>quoteState(q).fresh).length;
 status.textContent=(count?'行情接入 '+count+'只 · ':'')+quotePath+(quoteError?' · 部分源异常':'');
 status.title=quoteError||'报价带时间戳；非交易所授权实时行情';
 }
}
function heading(kicker,title,sub,actions=''){
 if(researchHost)return actions?`<div class="research-tools">${actions}</div>`:'';
 return `<div class="hero"><div><div class="eyebrow">${kicker}</div><h1>${title}</h1><p class="subheading">${sub}</p></div><div class="action-row">${actions}</div></div>`;
}
function stat(label,value,sub,special=false,style=''){return `<div class="stat ${special?'special':''}"><div class="stat-label">${label}<span>${special?'●':''}</span></div><div class="stat-number ${style}">${value}</div><div class="stat-sub">${sub}</div></div>`;}
function holdingPctCell(v){return '<td class="'+cls(v?.day)+'">'+pnlPct(v?.dayRate)+'</td><td class="'+cls(v?.cumulative)+'">'+pnlPct(v?.cumulativeRate)+'</td>';}
function chartHoldingRows(){
 return [['短线账户',manualReturns().rows.find(v=>v.code===chartCode)||null,true],['波段账户',botAccount?robotReturns().rows.find(v=>v.code===chartCode)||null:null,Boolean(botAccount)]];
}
function chartHoldingCost(x){return Number.isFinite(x?.avgCost)?'¥'+x.avgCost.toFixed(3):'--';}
function chartHoldingQuick(){
 const active=chartHoldingRows().filter(([,x])=>x?.quantity>0);
 if(!active.length)return '';
 return '<div class="workspace-toolbar" aria-label="当前个股持仓摘要">'+active.map(([name,x])=>'<div><b>'+name+'</b> · '+num(x.quantity)+'股 · 成本 '+chartHoldingCost(x)+' / 股 · 浮动收益率 <strong class="'+cls(x.floatingRate)+'">'+pnlPct(x.floatingRate)+'</strong></div>').join('')+'<button class="btn mini subtle" data-action="workspace-tab" data-group="charts" data-value="account">完整持仓明细</button></div>';
}
function chartAccountHoldings(){
 const rows=chartHoldingRows();
 return '<section class="panel"><div class="panel-head"><h2>关联账户持仓</h2></div><div class="table-wrap"><table class="data-table"><thead><tr><th>账户</th><th>股数</th><th>平均持仓成本 / 股</th><th>持仓总成本</th><th>参考价 / 日期</th><th>持仓市值</th><th>浮动盈亏</th><th>浮动收益率</th><th>当日收益</th><th>累计收益</th></tr></thead><tbody>'+rows.map(([name,x,loaded])=>'<tr><td>'+name+'</td>'+(x?'<td>'+num(x.quantity)+'</td><td>'+chartHoldingCost(x)+'</td><td>'+pnlMoney(x.totalCost)+'</td><td>'+pnlMoney(x.price)+'<small>'+e(x.priceDate||'日期未知')+'</small></td><td>'+pnlMoney(x.value)+'</td><td class="'+cls(x.unrealized)+'">'+(x.quantity>0?pnlMoney(x.unrealized):'--')+'</td><td class="'+cls(x.floatingRate)+'"><strong>'+pnlPct(x.floatingRate)+'</strong></td><td class="'+cls(x.day)+'">'+pnlMoney(x.day)+'</td><td class="'+cls(x.cumulative)+'">'+pnlMoney(x.cumulative)+'</td>':'<td colspan="9">'+(loaded?'无当前持仓或今日清仓记录':'波段账本尚未加载')+'</td>')+'</tr>').join('')+'</tbody></table></div><p class="hint">持仓成本包含已计入账本的买入费用；浮动收益率＝（参考市值－当前持仓成本）÷当前持仓成本。已实现盈亏单列在累计收益内，不计入浮动收益率。历史或未核验参考价并非实时成交价。</p></section>';
}
function compactTable(limit=20){const p=portfolio(displayState()),r=manualReturns(),by=new Map(r.rows.map(x=>[x.code,x]));return '<div class="table-wrap"><table class="data-table"><thead><tr><th>证券</th><th>持仓股数</th><th>摊薄成本</th><th>参考价</th><th>市值</th><th>当日收益</th><th>累计收益</th><th>浮动盈亏</th><th>当日收益率</th><th>累计收益率</th></tr></thead><tbody>'+p.holds.slice(0,limit).map(h=>{const v=by.get(h.code);return '<tr><td><button class="section-action name" data-action="open-charts" data-code="'+e(h.code)+'">'+e(h.name)+' ↗</button><small>'+e(h.code)+'</small></td><td>'+num(h.quantity)+'</td><td>¥'+h.avgCost.toFixed(3)+'</td><td>¥'+h.quote.toFixed(2)+'</td><td>'+money(h.value)+'</td><td class="'+cls(v?.day)+'">'+pnlMoney(v?.day)+'</td><td class="'+cls(v?.cumulative)+'">'+pnlMoney(v?.cumulative)+'</td><td class="'+cls(h.unrealized)+'">'+pnlMoney(h.unrealized)+'</td>'+holdingPctCell(v)+'</tr>';}).join('')+r.rows.filter(x=>x.quantity===0).map(v=>'<tr><td>'+e(stock(v.code)?.name||v.name)+'<small>'+e(v.code)+' · 今日已清仓</small></td><td>0</td><td>--</td><td>--</td><td>¥0.00</td><td class="'+cls(v.day)+'">'+pnlMoney(v.day)+'</td><td class="'+cls(v.cumulative)+'">'+pnlMoney(v.cumulative)+'</td><td>¥0.00</td>'+holdingPctCell(v)+'</tr>').join('')+'</tbody></table></div><div class="hint">当日收益含今日买卖和费用，以昨收为基准；累计含历史已实现与当前浮动盈亏。当天报价/昨收缺失显示 --；累计按最新参考估值。</div>';}
function robotHoldingTable(r){return '<div class="table-wrap"><table class="data-table bot-table"><thead><tr><th>波段账户持仓</th><th>股数</th><th>参考价 / 日期</th><th>当日收益</th><th>累计收益*</th><th>浮动盈亏</th><th>当日收益率</th><th>累计收益率</th></tr></thead><tbody>'+(r.rows.map(x=>'<tr><td>'+'<button class="section-action" data-action="radar-stock" data-code="'+e(x.code)+'" data-name="'+e(x.name)+'">'+e(x.name)+'</button><small>'+e(x.code)+(x.quantity===0?' · 今日已清仓':'')+'</small></td><td>'+num(x.quantity)+'</td><td>'+pnlMoney(x.price)+'<small>'+e(x.priceDate||'日期未知')+'</small></td><td class="'+cls(x.day)+'">'+pnlMoney(x.day)+'</td><td class="'+cls(x.cumulative)+'">'+pnlMoney(x.cumulative)+'</td><td class="'+cls(x.unrealized)+'">'+pnlMoney(x.unrealized)+'</td>'+holdingPctCell(x)+'</tr>').join('')||'<tr><td colspan="8">暂无持仓或今日清仓记录</td></tr>')+'</tbody></table></div><p class="bot-method">*个股累计收益为当前浮动加已实现流水及归档收益；旧版本已丢弃的历史无法追溯。账户累计按资产减本金。</p>';}
function allocation(){const p=portfolio(displayState()),palette=['#d8b070','#c7786e','#64a8b8','#a39bcb','#a6bc80','#d18dbe','#7395ad'];const parts=p.holds.map((h,i)=>({...h,share:h.value/p.total*100,color:palette[i%palette.length]}));return `<div class="allocation" aria-label="资产配置条"><span style="width:${p.cash/p.total*100}%;background:#566c80" title="现金"></span>${parts.map(h=>`<span style="width:${h.share}%;background:${h.color}" title="${e(h.name)} ${h.share.toFixed(1)}%"></span>`).join('')}</div><div class="legend"><div><i style="background:#566c80"></i><label>剩余现金</label><b>${(p.cash/p.total*100).toFixed(1)}%</b></div>${parts.map(h=>`<div><i style="background:${h.color}"></i><label>${e(h.name)}</label><b>${h.share.toFixed(1)}%</b></div>`).join('')}</div>`;}
function renderTailStrategy(){
 const plan=proposeTailOrders(state,liveQuotes);
 const rows=plan.rows;
 const good=plan.orders;
 const fmtPct=v=>Number.isFinite(v)?signed(v):'--';
 return `<section class="panel tail-panel">
  <div class="panel-head"><div><h2>短线账户 · 尾盘防守策略</h2>
   <p>规则版本 ${e(TAIL_POLICY.version)} · 只对你本浏览器的实际持仓计算 · 当前可用拟单 ${good.length}笔</p>
  </div><button class="btn mini subtle" data-action="tail-refresh">核对最新报价</button></div>
  <p class="bot-method">策略：浮亏超过6%时考虑减半；当日跌超5%且浮亏超过3%时考虑减半；盈利超过15%且未封涨停时考虑减三分之一。每次最多提示3笔，不新增买入。<strong>策略不会自动修改账本。</strong></p>
  <div class="table-wrap"><table class="data-table bot-table"><thead><tr>
    <th>持仓</th><th>股数</th><th>参考均价</th><th>最新价</th><th>相对成本</th><th>策略建议</th><th>模拟操作</th>
  </tr></thead><tbody>${rows.map(x=>`<tr>
    <td class="name">${e(stock(x.code).name)}<small>${e(x.code)}</small></td>
    <td>${num(x.quantity)}</td><td>${money(x.avgCost)}</td>
    <td>${x.price===null?'--':money(x.price)}</td>
    <td class="${cls(x.profitPct||0)}">${fmtPct(x.profitPct)}</td>
    <td>${e(x.reason)}</td>
    <td>${good.some(o=>o.code===x.code)?`<button class="btn mini primary" data-action="tail-sell" data-code="${e(x.code)}">模拟卖${num(x.suggestedQty)}股</button>`:'暂不操作'}</td>
  </tr>`).join('')||'<tr><td colspan="7">当前没有手动持仓。</td></tr>'}</tbody></table></div>
  <div class="hint">仅在A股交易时段、报价时间不超过15秒、证券未受跌停限制且满足T+1时提供模拟卖出按钮。点击后仍需确认，才写入当前浏览器账本。并非真实券商交易。</div>
 </section>`;
}
function executeTailRecommendation(code){
 const plan=proposeTailOrders(state,liveQuotes);
 const order=plan.orders.find(x=>x.code===code);
 if(!order){toast('报价过期或持仓/策略已变化，禁止用旧拟单成交');return;}
 if(!confirm('确认按'+order.quoteSource+'最新参考价'+money(order.price)+'，模拟卖出'+stock(code).name+' '+order.suggestedQty+'股？\n此操作只记录模拟成交，并不联系券商。'))return;
 const date=shDate();
 transaction(next=>{
  // Recheck the current browser state and source timestamp immediately before write.
  const refreshed=proposeTailOrders(next,liveQuotes).orders.find(x=>x.code===code);
  if(!refreshed||refreshed.suggestedQty!==order.suggestedQty||refreshed.price!==order.price)
   return {ok:false,error:'拟单已失效，请刷新报价'};
  const result=executeTrade(next,{code,side:'SELL',quantity:refreshed.suggestedQty,
   price:refreshed.price,date});
  return result.ok?{ok:true,message:'已记录模拟卖出：'+stock(code).name+' '+refreshed.suggestedQty+'股'}:result;
 });
}

let openingHoldRows=[],openingHoldTrends={},openingHoldFetchAt=0,openingHoldError='';
function renderOpeningHold(){
 const trades=state.trades.filter(t=>t.strategyVersion===HOLD_POLICY.version&&t.date===HOLD_POLICY.date);
 const rows=openingHoldRows;
 return '<section class="panel"><div class="panel-head"><div><h2>手动持仓 · 11月24日开盘自动风控</h2><p>09:36–09:44，仅当前浏览器实际持仓；'+(uiPrefs.autoOpeningHold?'已启用':'已关闭')+' · 已模拟减仓 '+trades.length+' 笔</p></div><button class="btn mini subtle" data-page="settings">设置</button></div>'+
 '<p class="bot-method">先风控存量：亏损6%减半；当日跌5%且浮亏3%减半；高开3%后承接转弱或盈利15%且转弱减三分之一。最多3笔，每股一次，100股整手，T+1，0.1%不利滑点。没有有效行情不成交。</p>'+
 '<div class="hint">'+e(openingHoldError||'须保持本页前台打开和行情刷新；关闭页面不运行，不补记成交，不会触碰GitHub机器人账户。')+'</div>'+
 '<div class="table-wrap"><table class="data-table"><thead><tr><th>证券</th><th>状态</th><th>原因</th></tr></thead><tbody>'+
 (rows.length?rows.map(r=>'<tr><td>'+e(stock(r.code)?.name||r.code)+'</td><td>'+e(r.status)+'</td><td>'+e(r.reason)+'</td></tr>').join(''):'<tr><td colspan="3">等待09:36–09:44有效分时及报价</td></tr>')+'</tbody></table></div></section>';
}
async function runLocalOpeningHold(proxy){
 if(!uiPrefs.autoOpeningHold||document.hidden||!holdWindow())return;
 if(!navigator.locks?.request){openingHoldError='浏览器不支持跨标签页锁，自动执行暂停';return;}
 if(Date.now()-openingHoldFetchAt>=15000){
  openingHoldFetchAt=Date.now();
  const codes=positions(state).map(p=>p.code);
  const entries=await Promise.allSettled(codes.map(async code=>[code,await getHistory(code,'minute')]));
  for(const item of entries)if(item.status==='fulfilled')openingHoldTrends[item.value[0]]=item.value[1];
 }
 if(!uiPrefs.autoOpeningHold||document.hidden||!holdWindow())return;
 const result=await getQuotes(positions(state).map(p=>p.code),{proxy});
 const quotes=Object.fromEntries(result.quotes.map(q=>[q.code,q]));
 const resultWrite=await editLedger((next,current)=>{
  if(document.hidden||!readPrefs().autoOpeningHold||!holdWindow())return {ok:false,error:'已离开执行窗口'};
  const output=applyLocalOpening(current,quotes,openingHoldTrends);openingHoldRows=output.rows;
  return {state:output.changed?output.state:current,changed:output.changed};
 },{ifAvailable:true});
 if(!resultWrite.ok){openingHoldError=resultWrite.error;return;}
 state=resultWrite.state;openingHoldError=resultWrite.changed?'已按实际模拟成交写入当前浏览器账本':'已核验实际持仓；没有新增自动模拟成交';
 if(resultWrite.changed)toast('开盘自动风控已记录模拟减仓');
}
function accountTabs(){if(researchHost&&page!=='models')return '';return '<div class="core-tabs"><button class="btn mini '+(accountView==='manual'?'primary':'subtle')+'" data-action="account-switch" data-value="manual">短线账户</button><button class="btn mini '+(accountView==='robot'?'primary':'subtle')+'" data-action="account-switch" data-value="robot">波段账户</button></div>';}
function accountStats(r,cash,initial,marketValue){return '<div class="summary-grid">'+stat('总资产',Number.isFinite(r.total)?money(r.total):'--','本金 '+money(initial),true)+stat('持仓市值',Number.isFinite(marketValue)?money(marketValue):'--','参考估值')+stat('可用现金',money(cash),'独立账户')+stat('当日收益',pnlMoney(r.day),r.missing?'缺少/过期 '+r.missing+' 只证券报价':'收益率 '+pnlPct(r.dayRate),false,cls(r.day))+stat('累计收益',pnlMoney(r.cumulative),pnlPct(r.cumulativeRate)+' · 含交易费',false,cls(r.cumulative))+'</div>';}
const equityCache=new Map();
function equityInput(robot){if(robot&&!botAccount)return null;return robot?{initialCash:botAccount.initialCash,cash:botAccount.cash,holdings:Object.values(botAccount.holdings||{}),trades:botAccount.trades,snapshots:botAccount.history}:{initialCash:state.initialCash,cash:state.cash,holdings:positions(state),trades:state.trades,snapshots:[]};}
function equityKey(a){return JSON.stringify([a.initialCash,a.cash,a.holdings.map(h=>[h.code,h.quantity]),a.trades,a.snapshots,completedThrough()]);}
function updateEquity(robot,force=false){
 const a=equityInput(robot);if(!a)return;
 const key=equityKey(a),id=robot?'robot':'manual',old=equityCache.get(id);
 if(old?.key===key&&(old.loading||!force&&Date.now()-old.at<600000))return;
 const entry={key,loading:true,at:Date.now(),result:old?.key===key?old.result:null};equityCache.set(id,entry);
 loadAccountHistory(a,getDailyBars).then(result=>{entry.result=result;}).catch(()=>{entry.error='历史行情读取失败';}).finally(()=>{entry.loading=false;entry.at=Date.now();if(equityCache.get(id)===entry&&page==='overview'&&(accountView==='robot')===robot)render();});
}
function equityPanel(robot){
 const a=equityInput(robot);if(!a)return '';
 const item=equityCache.get(robot?'robot':'manual'),result=item?.key===equityKey(a)?item.result:null,rows=result?.rows||[];
 const head='<section class="panel equity-panel"><div class="panel-head"><div><h2>每日资金走势</h2><p>总资产 / 可用现金 · 完整交易日收盘</p></div><button class="btn mini subtle" data-action="equity-refresh" '+(item?.loading?'disabled':'')+'>刷新曲线</button></div>';
 if(!rows.length)return head+'<div class="chart-empty">'+(item?.loading?'正在读取历史日线…':item?.error||'暂无可核验的每日资金数据')+'</div></section>';
 const dates=[...new Set([...rows.map(r=>r.date),...result.missing])].sort(),by=new Map(rows.map(r=>[r.date,r]));
 const values=rows.flatMap(r=>[r.total,r.cash]),lo=Math.min(...values),hi=Math.max(...values),pad=Math.max((hi-lo)*0.08,Math.abs(hi)*0.005,1),min=lo-pad,max=hi+pad;
 const x=i=>84+(dates.length===1?360:i*720/(dates.length-1)),y=v=>16+(max-v)/(max-min)*196;
 const grid=Array.from({length:5},(_,i)=>{const v=max-(max-min)*i/4,yy=y(v);return '<line x1="84" x2="804" y1="'+yy+'" y2="'+yy+'" stroke="currentColor" opacity=".12"/><text x="78" y="'+(yy+4)+'" text-anchor="end" fill="currentColor" font-size="11">'+(v/10000).toFixed(1)+'万</text>';}).join('');
 const ticks=dates.map((d,i)=>({d,i})).filter(({i})=>i===0||i===dates.length-1||i%Math.ceil(dates.length/5)===0).map(({d,i})=>'<text x="'+x(i)+'" y="239" text-anchor="'+(i===0?'start':i===dates.length-1?'end':'middle')+'" fill="currentColor" font-size="11">'+e(d.slice(5))+'</text>').join('');
 const series=(key,color)=>{let paths=[],points=[];dates.forEach((d,i)=>{const r=by.get(d);if(!r){if(points.length)paths.push(points);points=[];return;}points.push([x(i),y(r[key]),r]);});if(points.length)paths.push(points);return paths.map(p=>'<polyline points="'+p.map(([xx,yy])=>xx+','+yy).join(' ')+'" fill="none" stroke="'+color+'" stroke-width="2.2"/>'+p.map(([xx,yy,r])=>'<circle cx="'+xx+'" cy="'+yy+'" r="3" fill="'+color+'"><title>'+e(r.date+' '+(key==='total'?'总资产 ':'现金 ')+money(r[key]))+'</title></circle>').join('')).join('');};
 const chart='<div style="overflow-x:auto"><svg viewBox="0 0 828 252" role="img" aria-label="每日总资产与现金走势" style="width:100%;min-width:380px;height:auto;color:inherit">'+grid+ticks+series('total','#d8a64e')+series('cash','#48a9c5')+'</svg></div>';
 const last=rows.at(-1),first=rows[0],change=last.total-a.initialCash;
 return head+'<div class="summary-grid">'+stat('最近收盘资产',money(last.total),last.date)+stat('累计收益',pnlMoney(change),pnlPct(a.initialCash>0?change/a.initialCash*100:null),false,cls(change))+stat('历史记录',rows.length+' 日',first.date+' 至 '+last.date)+'</div><div class="chart-legend"><span style="color:#d8a64e">● 总资产</span><span style="color:#48a9c5">● 可用现金</span></div>'+chart+'<details data-detail-key="daily-equity"><summary>每日资金明细</summary><div class="table-wrap workspace-table"><table class="data-table"><thead><tr><th>交易日</th><th>总资产</th><th>现金</th><th>持仓市值</th><th>累计盈亏</th></tr></thead><tbody>'+rows.slice().reverse().map(r=>'<tr><td>'+e(r.date)+'</td><td>'+money(r.total)+'</td><td>'+money(r.cash)+'</td><td>'+money(r.marketValue)+'</td><td class="'+cls(r.total-a.initialCash)+'">'+pnlMoney(r.total-a.initialCash)+'</td></tr>').join('')+'</tbody></table></div></details><p class="hint">'+(result.replay?'成交重放 + 未复权收盘价（最多250交易日）':'历史流水不完整，仅展示已保存且报价完整的历史估值')+(result.missing.length?' · '+result.missing.length+'日缺失行情，曲线断开':'')+(result.failed?' · 部分行情接口未返回数据':'')+(item.loading?' · 更新中':'')+'；不包含今日盘中未完成日线。</p></section>';
}
let periodPage=1;
function periodPanel(robot,mode){
 const a=equityInput(robot),item=equityCache.get(robot?'robot':'manual'),result=a&&item?.key===equityKey(a)?item.result:null;
 const perf=periodReturns(result,a?.initialCash),monthly=mode==='monthly',all=(monthly?perf.monthly:perf.daily).slice().reverse(),max=Math.max(1,Math.ceil(all.length/25));
 periodPage=Math.min(max,Math.max(1,periodPage));
 const rows=all.slice((periodPage-1)*25,periodPage*25),latest=all[0],known=all.filter(x=>Number.isFinite(x.pnl)).length;
 const cash=v=>Number.isFinite(v)?money(v):'--';
 const state=x=>x.pnl===null?'缺少完整期初或期末估值':monthly&&x.partial?'截至最近完整交易日':'已核验端点';
 return '<section class="panel" data-testid="account-period-pnl"><div class="panel-head"><div><h2>'+(monthly?'每月盈亏与收益率':'每日盈亏与收益率')+'</h2><p>'+(robot?'波段':'短线')+'账户 · 完整交易日收盘权益 · 含交易费用</p></div><button class="btn mini subtle" data-action="equity-refresh" '+(item?.loading?'disabled':'')+'>刷新收益</button></div>'+
 (latest?'<div class="summary-grid">'+stat(monthly?'最近月份盈亏':'最近交易日盈亏',pnlMoney(latest.pnl),monthly?latest.month:latest.date,false,cls(latest.pnl))+stat('区间涨跌幅',pnlPct(latest.rate),state(latest),false,cls(latest.rate))+stat('有效统计',known+' / '+all.length,monthly?'月份':'交易日')+'</div>':'')+
 '<div class="table-wrap workspace-table"><table class="data-table"><thead><tr><th>'+(monthly?'月份':'交易日')+'</th><th>期初资产</th><th>期末资产</th><th>盈亏金额</th><th>涨跌幅</th><th>数据状态</th></tr></thead><tbody>'+(rows.map(x=>'<tr><td>'+e(monthly?x.month:x.date)+(monthly?'<small>'+e(x.first)+' 至 '+e(x.last)+'</small>':'')+'</td><td>'+cash(x.opening)+'</td><td>'+cash(x.closing)+'</td><td class="'+cls(x.pnl)+'">'+pnlMoney(x.pnl)+'</td><td class="'+cls(x.rate)+'">'+pnlPct(x.rate)+'</td><td>'+e(state(x))+(monthly?'<small>估值 '+x.availableDays+'/'+x.expectedDays+' 日</small>':'')+'</td></tr>').join('')||'<tr><td colspan="6">'+e(item?.loading?'正在读取历史行情…':item?.error||'暂无可核验的历史权益')+'</td></tr>')+'</tbody></table></div>'+
 '<div class="workspace-toolbar"><span>'+periodPage+' / '+max+' 页 · '+all.length+' 条</span><div class="action-row"><button class="btn mini subtle" data-action="period-page" data-value="prev" '+(periodPage<=1?'disabled':'')+'>上一页</button><button class="btn mini subtle" data-action="period-page" data-value="next" '+(periodPage>=max?'disabled':'')+'>下一页</button></div></div>'+
 '<p class="hint">盈亏＝期末权益－期初权益；涨跌幅＝盈亏÷期初权益。'+(monthly?'月度以月初前一交易日收盘权益为基准，开户月以已核验的初始本金为基准；本月仅统计截至最近完整交易日，不含当日未收盘收益。':'日收益以紧邻的前一交易日收盘权益为基准，开户首日以初始本金为基准。缺失交易日不跨日合并。')+' '+(result?.replay?'成交重放和未复权收盘价，最多250个交易日。':'历史流水不足时仅使用已有完整估值，不推算缺失数据。')+(result?.failed?' 部分行情读取失败。':'')+'</p></section>';
}

function renderOverview(){
 const robot=accountView==='robot',head=heading('OVERVIEW','资产总览','短线与波段模拟账户完全独立','<button class="btn subtle" data-action="quotes-refresh">刷新报价</button>'+(robot?'':'<button class="btn primary" data-action="open-trade">＋ 模拟下单</button>'));
 if(robot&&!botAccount)return head+accountTabs()+'<section class="panel"><p>'+e(botError||'等待波段账本')+'</p><button class="btn mini" data-action="refresh-bot">刷新账本</button></section>';
 const b=botAccount,p=robot?null:portfolio(displayState()),r=robot?robotReturns():manualReturns();
 const stats=robot?accountStats(r,b.cash,b.initialCash,r.total===null?null:r.total-b.cash):accountStats(r,p.cash,state.initialCash,p.marketValue);
 const choices=WORKSPACE_SECTIONS.overview.filter(([id])=>!robot||id!=='allocation');
 if(robot&&workspaceView.overview==='allocation')workspaceView.overview='summary';
 let detail;
 if(workspaceView.overview==='holdings')detail='<section class="panel"><div class="panel-head"><h2>持仓明细</h2><button class="section-action" data-page="watchlist">持仓监控</button></div>'+(robot?robotHoldingTable(r):compactTable())+'</section>';
 else if(workspaceView.overview==='allocation')detail='<section class="panel"><div class="panel-head"><h2>资产配置</h2></div>'+allocation()+'</section>';
 else{updateEquity(robot);detail=workspaceView.overview==='daily-pnl'?periodPanel(robot,'daily'):workspaceView.overview==='monthly-pnl'?periodPanel(robot,'monthly'):equityPanel(robot);}
 const pane='<div class="workspace-pane">'+detail+'</div>';
 return head+accountTabs()+workspaceTabs('overview',choices)+(researchHost?pane+stats:stats+pane)+(researchHost?'':'<div class="workspace-toolbar"><button class="btn subtle" data-page="watchlist">持仓监控</button><button class="btn subtle" data-page="trades">成交记录</button><button class="btn primary" data-page="models">策略中心</button></div>');
}
let monitorFilter='all',monitorSort='value',monitorDescending=true,monitorPage=1,monitorLayout='table';
function monitorAccount(robot){
 if(robot){if(!botAccount)return null;return {holdings:Object.values(botAccount.holdings||{}),trades:botAccount.trades,cash:botAccount.cash,initialCash:botAccount.initialCash,robot:true,realizedByCode:botAccount.archivedRealized||{},quotes:liveQuotes};}
 const holdings=positions(state).map(h=>{const saved=state.prices[h.code];return {...h,name:stock(h.code)?.name||h.code,quote:saved?.price??null,priceDate:saved?.date??null,priceSource:saved?.source,quoteTime:saved?.quoteTime,markedAt:saved?.markedAt};});
 return {holdings,trades:state.trades,cash:state.cash,initialCash:state.initialCash,quotes:liveQuotes};
}
function renderWatchlist(){
 const robot=accountView==='robot',a=monitorAccount(robot),head=heading('HOLDINGS','持仓监控','当前账户的实际持仓、可卖数量、盈亏与风险','<button class="btn subtle" data-action="quotes-refresh">刷新行情</button>'+(robot?'<button class="btn subtle" data-action="refresh-bot">刷新账本</button>':'<button class="btn primary" data-action="open-trade">＋ 模拟买入</button>'));
 if(!a)return head+accountTabs()+'<section class="panel"><p>'+e(botError||'等待波段账本')+'</p><button class="btn mini" data-action="refresh-bot">读取波段账户</button></section>';
 const m=buildHoldingMonitor(a),rows=monitorRows(m.rows,{filter:monitorFilter,sort:monitorSort,descending:monitorDescending});
 const riskLabel={stop:'触及成本止损线',weak:'当日跌幅达到5%',quote:'行情待核验',normal:'未触发监控阈值'};
 const quoteTime=x=>Number.isFinite(x.quoteTime)?new Date(x.quoteTime).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):x.priceDate||'日期未知';
 const val=n=>Number.isFinite(n)?money(n):'--',count=(filter)=>monitorRows(m.rows,{filter}).length;
 const filters=[['all','全部'],['risk','风险关注'],['quote','行情待核验'],...(!robot?[['sellable','可卖持仓']]:[])];
 const sorts=[['value','持仓市值'],['day','当日收益'],['floatingRate','浮动收益率'],['change','当日涨幅'],['weight','仓位占比'],['cumulative','累计收益'],['name','股票名称']];
 const summaries='<div class="summary-grid">'+stat('持仓股票',m.rows.length+'只','仅当前未清仓持仓',true)+stat('持仓市值',val(m.marketValue),'占总资产 '+(Number.isFinite(m.marketValue)&&m.total>0?(m.marketValue/m.total*100).toFixed(1)+'%':'--'))+stat('当日账户收益',pnlMoney(m.day),pnlPct(m.dayRate),false,cls(m.day))+stat('风险关注',m.riskCount+'只','行情待核验 '+m.missing+'只')+'</div>';
 const controls='<section class="panel hm-toolbar"><div class="hm-filters">'+filters.map(([k,v])=>'<button class="btn mini '+(monitorFilter===k?'primary':'subtle')+'" data-action="monitor-filter" data-value="'+k+'">'+v+' '+count(k)+'</button>').join('')+'</div><div class="hm-sort"><label for="hm-sort">排序</label><select id="hm-sort" data-action="monitor-sort">'+sorts.map(([k,v])=>'<option value="'+k+'" '+(monitorSort===k?'selected':'')+'>'+v+'</option>').join('')+'</select><button class="btn mini subtle" data-action="monitor-direction">'+(monitorDescending?'降序 ↓':'升序 ↑')+'</button></div></section>';
 const perPage=monitorLayout==='table'?15:6,maxPage=Math.max(1,Math.ceil(rows.length/perPage));monitorPage=Math.min(Math.max(1,monitorPage),maxPage);
 const visible=rows.slice((monitorPage-1)*perPage,monitorPage*perPage);
 const pager='<div class="workspace-toolbar"><div class="core-tabs"><button class="btn mini '+(monitorLayout==='table'?'primary':'subtle')+'" data-action="monitor-layout" data-value="table">紧凑列表</button><button class="btn mini '+(monitorLayout==='cards'?'primary':'subtle')+'" data-action="monitor-layout" data-value="cards">卡片</button></div><div class="action-row"><button class="btn mini subtle" data-action="monitor-page" data-value="prev" '+(monitorPage<=1?'disabled':'')+'>上一页</button><span>'+monitorPage+' / '+maxPage+' 页 · '+rows.length+'只</span><button class="btn mini subtle" data-action="monitor-page" data-value="next" '+(monitorPage>=maxPage?'disabled':'')+'>下一页</button></div></div>';
 const compact='<section class="panel"><div class="table-wrap workspace-table"><table class="data-table"><thead><tr><th>证券 / 风险</th><th>参考价 / 涨幅</th><th>股数 / 可卖</th><th>当日收益</th><th>浮动收益率</th><th>累计收益</th><th>市值 / 仓位</th><th>操作</th></tr></thead><tbody>'+visible.map(x=>{const a=' data-code="'+e(x.code)+'" data-name="'+e(x.name)+'"';return '<tr><td><button class="section-action" data-action="radar-stock"'+a+'>'+e(x.name)+'</button><small>'+e(x.code)+' · '+e(riskLabel[x.risk])+'</small></td><td>'+val(x.price)+'<small class="'+cls(x.change)+'">'+pnlPct(x.change)+' · '+e(x.quoteStatus)+'</small></td><td>'+num(x.quantity)+(!robot?'<small>可卖 '+num(x.available)+' · 锁定 '+num(x.frozen)+'</small>':'')+'</td><td class="'+cls(x.day)+'">'+pnlMoney(x.day)+'</td><td class="'+cls(x.floatingRate)+'">'+pnlPct(x.floatingRate)+'<small>'+pnlMoney(x.unrealized)+'</small></td><td class="'+cls(x.cumulative)+'">'+pnlMoney(x.cumulative)+'</td><td>'+val(x.value)+'<small>'+pnlPct(x.weight)+'</small></td><td><div class="action-row">'+(!robot?'<button class="btn mini subtle" data-action="open-trade" data-side="BUY"'+a+'>买入</button><button class="btn mini primary" data-action="open-trade" data-side="SELL"'+a+' '+(x.available>0?'':'disabled')+'>卖出</button>':'<button class="btn mini subtle" data-page="models">策略</button>')+'</div></td></tr>';}).join('')+'</tbody></table></div></section>';
 const cards=visible.map(x=>{
  const action=' data-code="'+e(x.code)+'" data-name="'+e(x.name)+'"';
  const metric=(label,value,style='')=>'<div class="hm-metric"><span>'+label+'</span><strong class="'+style+'">'+value+'</strong></div>';
  return '<article class="panel hm-card"><div class="hm-card-head"><div><button class="hm-name" data-action="radar-stock"'+action+'>'+e(x.name)+'</button><div class="hm-code">'+e(x.code)+' · '+num(x.quantity)+'股</div></div><div class="hm-quote"><strong>'+val(x.price)+'</strong><span class="'+cls(x.change)+'">'+pnlPct(x.change)+'</span></div></div><div class="hm-status"><span class="tag '+(x.risk==='normal'?'success':'warn')+'">'+riskLabel[x.risk]+'</span><span title="'+e(x.priceSource)+'">'+e(x.quoteStatus)+' · '+e(quoteTime(x))+'</span></div><div class="hm-metrics">'+metric('当日收益',pnlMoney(x.day),cls(x.day))+metric('浮动收益',pnlMoney(x.unrealized),cls(x.unrealized))+metric('浮动收益率',pnlPct(x.floatingRate),cls(x.floatingRate))+metric('累计收益',pnlMoney(x.cumulative),cls(x.cumulative))+metric('平均持仓成本',Number.isFinite(x.avgCost)?'¥'+x.avgCost.toFixed(3):'--')+metric('持仓市值',val(x.value))+'</div><div class="hm-weight"><span>仓位占比</span><div class="hm-track"><i style="width:'+Math.max(0,Math.min(100,x.weight??0))+'%"></i></div><strong>'+(Number.isFinite(x.weight)?x.weight.toFixed(1)+'%':'--')+'</strong></div>'+(!robot?'<div class="hm-availability"><span>可卖 <b>'+num(x.available)+'</b> 股</span><span>今日锁定 <b>'+num(x.frozen)+'</b> 股</span></div>':'<div class="hm-availability">波段账户 · 只读监控，交易由策略中心核验</div>')+'<div class="hm-actions"><button class="btn mini subtle" data-action="radar-stock"'+action+'>分时 / K线</button>'+(!robot?'<button class="btn mini subtle" data-action="open-trade" data-side="BUY"'+action+'>买入</button><button class="btn mini primary" data-action="open-trade" data-side="SELL"'+action+' '+(x.available>0?'':'disabled')+'>卖出</button>':'<button class="btn mini subtle" data-page="models">策略处理</button>')+'</div></article>';
 }).join('');
 const empty='<section class="panel hm-empty"><h2>'+(m.rows.length?'当前筛选无匹配持仓':'当前账户空仓')+'</h2><p>'+(m.rows.length?'切换筛选查看其他持仓。':robot?'波段策略成交后将自动出现。':'从行情中心选择股票模拟买入后，持仓会自动出现。')+'</p><button class="btn subtle" '+(m.rows.length?'data-action="monitor-filter" data-value="all"':'data-page="'+(robot?'models':'quotes')+'"')+'>'+(m.rows.length?'查看全部持仓':robot?'策略中心':'行情中心')+'</button></section>';
 const table=rows.length?(monitorLayout==='table'?compact:'<div class="hm-grid">'+cards+'</div>'):empty;
 return head+accountTabs()+(m.rows.length?controls+table+pager:empty)+summaries+'<section class="panel hm-notes"><details><summary>指标与风险说明</summary><p>当日收益计入今日成交和费用；累计收益含已实现和当前浮动盈亏；浮动收益率按当前持仓成本计算。仓位占比＝参考市值÷账户总资产。风险关注按当前账户策略止损阈值（'+m.threshold+'%）及单日跌幅5%标记，仅对已核验报价计算，不代表自动卖出。缺少行情时不编造涨幅。波段账本历史归档可能影响累计收益追溯。</p></details></section>';
}

async function refreshBot(force=false){
 if(botLoading||!force&&Date.now()-botLoadedAt<60000)return;
 botLoading=true;
 try{
  const r=await fetch('./data/bot.json?v='+Math.floor(Date.now()/60000),{cache:'no-store'});
  if(!r.ok)throw Error('GitHub Pages HTTP '+r.status);
  const data=await r.json();
  if(data?.schema!==1||!Array.isArray(data.trades)||!Array.isArray(data.signals)||
     !Array.isArray(data.pending)||!Array.isArray(data.history)||!data.models?.M5)throw Error('波段账本格式不匹配');
  botAccount=data;botError='';botLoadedAt=Date.now();
 }catch(err){botError=String(err.message||err);botLoadedAt=Date.now();}
 finally{botLoading=false;if(['models','trades','overview','watchlist','charts'].includes(page))render();if(uiPrefs.autoQuotes)refreshQuotes();}
}
function botHeader(){
 return '<div class="panel-head"><div><h2>波段模拟盘</h2><p>GitHub波段策略，连续交易时段重新核验后模拟成交；与短线账本隔离</p></div><button class="btn mini subtle" data-action="refresh-bot">刷新波段结果</button></div>';
}

async function refreshMorning(force=false){
 if(morningLoading||!force&&Date.now()-morningLastRead<60000)return;
 morningLoading=true;
 try{
  const resp=await fetch('./data/morning.json?v='+Math.floor(Date.now()/60000),{cache:'no-store'});
  if(!resp.ok)throw Error('上午扫描报告 HTTP '+resp.status);
  const report=await resp.json();
  if(report?.schema!==1||!Array.isArray(report.candidates)||!Array.isArray(report.orders))
   throw Error('扫描报告格式不正确');
  morningReport=report;morningError='';morningLastRead=Date.now();
 }catch(err){morningError=String(err?.message||err);morningLastRead=Date.now();}
 finally{morningLoading=false;if(page==='models')render();}
}
function renderMorningReport(){
 const r=morningReport;
 if(!r)return `<section class="panel bot-panel"><div class="panel-head"><div><h2>M5 · 上午收盘扫描</h2><p>11:30之前的真实分时数据，仅生成下午的拟委托</p></div><button class="btn mini subtle" data-action="refresh-morning">刷新上午扫描</button></div><div class="hint">${e(morningError||'等待GitHub Actions写入上午扫描结果。')}</div></section>`;
 const total=r.candidates.length;
 const eligible=r.orders.filter(o=>o.status==='待执行（仅拟单）');
 const blocked=r.orders.filter(o=>o.status==='阻断');
 const stale=r.date&&r.date!==shDate();
 const list=r.candidates.slice(0,20);
 return `<section class="panel bot-panel">
  <div class="panel-head"><div><h2>M5 · 上午11:30选股</h2>
   <p>${e(r.date||'待运行')} · 来源：${e(r.source||'未确认')} · ${e(r.status||'--')}</p></div>
   <button class="btn mini subtle" data-action="refresh-morning">刷新上午结果</button></div>
  ${stale?'<div class="hint">当前显示历史扫描日期，请勿当作今天的买入信号。</div>':''}
  ${morningError?'<div class="hint">刷新异常，保留上一版扫描：'+e(morningError)+'</div>':''}
  <div class="bot-summary">
   <div><small>上午截止</small><strong>${e(r.cutoff||'未运行')}</strong></div>
   <div><small>有效扫描范围</small><strong>${total}只</strong></div>
   <div><small>下午拟委托</small><strong>${eligible.length}笔</strong></div>
   <div><small>交易受阻</small><strong>${blocked.length}笔</strong></div>
  </div>
  <div class="table-wrap"><table class="data-table bot-table"><thead><tr><th>股票</th><th>11:30参考价</th><th>板块强度依据</th><th>放量对比</th><th>MA20暂算</th><th>M5得分</th><th>选股原因</th></tr></thead>
   <tbody>${list.map(x=>`<tr><td class="name">${e(x.name)}<small>${e(x.code)}</small></td>
   <td>${Number.isFinite(x.price)?money(x.price):'--'}</td>
   <td>${e(x.sectorEvidence||'未核验')}<small>${x.sectorMorningPct==null?'--':signed(x.sectorMorningPct)}</small></td>
   <td>${x.halfDayVolumeRatio==null?'--':num(x.halfDayVolumeRatio)+'倍'}</td>
   <td>${x.provisionalMA20==null?'--':money(x.provisionalMA20)}</td>
   <td><span class="tag ${x.passed?'success':''}">${num(x.score)}/3</span></td>
   <td>${e(x.reasons?.join('；')||x.error||'--')}</td></tr>`).join('')||'<tr><td colspan="7">没有有效的上午扫描结果。</td></tr>'}
   </tbody></table></div>
  <div class="panel-head"><div><h2>下午待执行 · 仅模拟拟单</h2><p>不调用券商、不自动成交；涨停附近、数据不足的股票会被阻断。</p></div></div>
  <div class="table-wrap"><table class="data-table bot-table"><thead><tr><th>股票</th><th>方向</th><th>建议数量</th><th>11:30参考价</th><th>状态</th><th>原因</th></tr></thead>
   <tbody>${r.orders.map(o=>`<tr><td class="name">${e(o.name)}<small>${e(o.code)}</small></td><td>${e(o.side)}</td>
     <td>${o.quantity==null?'--':num(o.quantity)+'股'}</td><td>${o.referencePrice==null?'--':money(o.referencePrice)}</td>
     <td><span class="tag">${e(o.status)}</span></td><td>${e(o.reason||o.note||'--')}</td></tr>`).join('')||'<tr><td colspan="6">当前没有满足全部条件、可生成拟单的股票。不能为了凑名单虚构买入。</td></tr>'}
   </tbody></table></div>
  <div class="hint">数据限制：${e(r.universeNote||'--')} ${e(r.volumeNote||'')} ${e(r.maNote||'')} ${e(r.execution||'')}</div>
 </section>`;
}

function renderOpenFive(){
 const p=botAccount?.openFive;
 if(!p)return '';
 const rows=Array.isArray(p.results)?p.results:[];
 const expire=p.status==='expired',done=p.status==='completed';
 const nowParts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date());
 const part=k=>nowParts.find(x=>x.type===k)?.value;
 const localDate=[part('year'),part('month'),part('day')].join('-'),clock=part('hour')+':'+part('minute');
 const missed=localDate>p.targetDate||localDate===p.targetDate&&clock>'09:44';
 const candidates=p.candidates||[];
 const limit=botAccount.initialCash*p.rules.maxPerStockFraction;
 return '<section class="panel bot-panel"><div class="panel-head"><div><h2>11月24日开盘5分钟 · 条件模拟买入</h2>'+
  '<p>仅执行一次：09:35形成信号，09:36-09:44根据真实报价核验后才允许模拟成交</p></div>'+
  '<button class="btn mini subtle" data-action="refresh-bot">刷新执行记录</button></div>'+
  '<div class="bot-summary">'+
   '<div><small>状态</small><strong>'+e(done?'已核验':expire||missed?'已错过':'等待执行')+'</strong></div>'+
   '<div><small>候选股票</small><strong>'+candidates.length+'只</strong></div>'+
   '<div><small>模拟已成交</small><strong>'+rows.filter(x=>x.status==='模拟已成交').length+'笔</strong></div>'+
   '<div><small>单只资金上限</small><strong>'+money(limit)+'</strong></div>'+
  '</div><div class="table-wrap"><table class="data-table bot-table"><thead>'+
  '<tr><th>候选股票</th><th>开盘条件</th><th>状态</th><th>模拟成交</th><th>判断原因</th></tr>'+
  '</thead><tbody>'+candidates.map(c=>{
    const r=rows.find(x=>x.code===c.code);
    const guard='五分钟量比≥'+num(p.rules.minOpeningVolumeRatio)+'倍；涨幅'+
       num(p.rules.minGainPct)+'%～'+num(p.rules.maxGainPct)+'%；高于MA20'+
       (c.sectorRequired?'；所属板块≥'+num(p.rules.minSectorChangePct??0)+'%':'')+'；回撤≤'+num(p.rules.maxPullbackFrom935Pct??1)+'%';
    return '<tr><td class="name">'+e(c.name)+'<small>'+e(c.code)+' · '+e(c.modelId)+'</small></td>'+
      '<td>'+guard+'</td><td><span class="tag">'+e(r?.status||(expire?'未执行':'待验证'))+'</span></td>'+
      '<td>'+(r?.status==='模拟已成交'?num(r.quantity)+'股 × '+money(r.price):'--')+'</td>'+
      '<td>'+e(r?.reason||c.basis)+'</td></tr>';
   }).join('')+'</tbody></table></div>'+
   '<div class="hint">'+e(p.message||'等待核验')+
   '。独立机器人模拟账户；不接真实券商，不修改本地短线账户。GitHub Actions可能延迟，错过时间不倒填成交。</div></section>';
}

function renderBotModel(){
 if(!botAccount)return '<section class="panel bot-panel">'+botHeader()+
  '<div class="hint">'+e(botError||'正在获取仓库的自动模拟账本…')+'</div></section>';
 const b=botAccount,cfg=b.models.M5,signals=b.signals||[],
  returns=robotReturns(),equity=returns.total,profit=returns.cumulative;
 const passed=signals.filter(x=>x.passed);
 return `<section class="panel bot-panel">${botHeader()}
  ${botError?'<div class="hint">最近获取失败，展示之前成功的数据：'+e(botError)+'</div>':''}
  <div class="bot-summary">
   <div><small>最近交易日</small><strong>${e(b.lastDate||'尚未执行')}</strong></div>
   <div><small>波段账户估值</small><strong>${money(equity)}</strong></div>
   <div><small>当日模拟收益</small><strong class="${cls(returns.day)}">${pnlMoney(returns.day)}</strong><small>${pnlPct(returns.dayRate)} · ${returns.missing?'报价不全':'当日估值'}</small></div>
   <div><small>累计模拟盈亏</small><strong class="${cls(profit)}">${pnlMoney(profit)}</strong><small>${pnlPct(returns.cumulativeRate)}</small></div>
   <div><small>本期重点候选</small><strong>${passed.length}只</strong></div>
  </div>
  ${robotHoldingTable(returns)}
  <p class="bot-method"><strong>M5规则：</strong>板块上涨 + 放量至少${num(cfg.volumeMultiplier)}倍 + 收盘站上MA20。最多持有${cfg.maxPositions}只；单只预算不超过本金${Math.round(cfg.positionFraction*100)}%。M1～M4等待可靠证据，未自动交易。</p>
  <div class="table-wrap"><table class="data-table bot-table"><thead><tr><th>代码 / 名称</th><th>板块</th><th>分数</th><th>成交量 / 近5日均量</th><th>当日收盘</th><th>判断</th></tr></thead>
  <tbody>${signals.slice(0,15).map(x=>`<tr><td class="name">${e(x.name)}<small>${e(x.code)}</small></td><td>${e(x.sector||'--')}</td>
    <td><span class="tag ${x.passed?'success':''}">${x.score}/3</span></td>
    <td>${x.volumeRatio===null?'--':num(x.volumeRatio)+'倍'}</td><td>${x.close===null?'--':money(x.close)}</td>
    <td>${e((x.reasons||[]).join('；'))}</td></tr>`).join('')||'<tr><td colspan="6">尚无有效的自动选股结果，等待交易日收盘后更新。</td></tr>'}
  </tbody></table></div>
  <div class="hint">待下一交易日尝试的模拟订单：${b.pending.length}笔。信号不是成交，不保证涨停可买、跌停可卖；行情来自第三方公开日K。</div>
 </section>`;
}
function renderBotTrades(){
 const header=researchHost?'<div class="panel-head"><h2>成交流水</h2><button class="btn subtle" data-action="refresh-bot">刷新账本</button></div>':botHeader();
 if(!botAccount)return '<section class="panel bot-panel">'+header+
  '<p>'+e(botError||'正在读取波段账本…')+'</p></section>';
 const b=botAccount,trades=b.trades||[];
 const returns=robotReturns(),currentEstimate=returns.total;
 const realized=trades.filter(t=>t.side==='SELL'),wins=realized.filter(t=>t.pnl>0);
 const rate=realized.length?Math.round(wins.length/realized.length*100)+'%':'暂无';
 return `<section class="panel bot-panel">${header}
  ${ledgerControls(trades)}
  <div class="table-wrap workspace-table"><table class="data-table bot-table">
   <thead><tr><th>信号日 / 成交日</th><th>股票</th><th>方向</th><th>数量</th><th>假设成交价</th><th>费用</th><th>盈亏（卖出）</th></tr></thead>
   <tbody>${ledgerSlice(trades).map(t=>`<tr><td>${e(t.signalDate||t.date)}<small>${e(t.quoteTime?new Date(t.quoteTime).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):t.date)}</small></td>
      <td class="name">${e(t.name)}<small>${e(t.code)}</small></td>
      <td class="${t.side==='BUY'?'up':'down'}">${t.side==='BUY'?'买入':'卖出'}</td>
      <td>${num(t.quantity)}</td><td>${money(t.price)}</td><td>${money(t.fee)}</td>
      <td class="${cls(t.pnl??0)}">${t.pnl==null?'--':money(t.pnl)}</td></tr>`).join('')||'<tr><td colspan="7">暂无模拟成交</td></tr>'}
   </tbody></table></div>
 </section>
 <details class="workspace-notes" data-detail-key="wave-trade-method"><summary>波段成交统计与未成交记录</summary>
  <div class="bot-summary">
   <div><small>可用现金</small><strong>${money(b.cash)}</strong></div>
   <div><small>最新参考资产</small><strong>${pnlMoney(currentEstimate)}</strong></div>
   <div><small>当日收益</small><strong class="${cls(returns.day)}">${pnlMoney(returns.day)}</strong></div><div><small>累计收益</small><strong class="${cls(returns.cumulative)}">${pnlMoney(returns.cumulative)}</strong></div>
   <div><small>已成交</small><strong>${trades.length}笔</strong></div>
   <div><small>已平仓交易胜率</small><strong>${rate}</strong></div>
  </div>
  <p>盘中有效报价 · 0.1% 滑点 · 历史 M5 成交保留原记录。</p>
  <div class="bot-events">${[...(b.events||[])].reverse().slice(0,8).map(x=>`<span class="tag">${e(x.date)} · ${e(x.code)} · ${e(x.reason)}</span>`).join('')||'<span class="smallnote">暂无未成交记录</span>'}</div>
 </details>`;
}


function applyUiPrefs(){
 (researchHost?.root||document.documentElement).classList.toggle('compact-hints',!uiPrefs.showRiskHints);
 setTerminalPageSize(uiPrefs.tablePageSize);
}
const dataHealth=createDataHealth();
let healthLoading=false,healthStorageMessage='';
function localResearch(){return createResearchStore({storage:localStorage,maxRecords:1000});}
function renderHealthPanel(){let stored=null,error=healthStorageMessage;try{stored=localResearch().read().length;}catch(e){error=String(e.message||e);}return renderDataHealth(dataHealth.status(),{loading:healthLoading,releaseVersion,stored,storageError:error});}
async function refreshDataHealth(){if(healthLoading)return;healthLoading=true;if(page==='settings'&&workspaceView.settings==='data')render();try{await Promise.all([dataHealth.refresh(),refreshQuotes()]);}finally{healthLoading=false;if(page==='settings'&&workspaceView.settings==='data')render();}}
async function saveResearchIndices(){
 try{
  if(!navigator.locks)throw Error('当前浏览器缺少研究存储写入锁，避免跨标签覆盖');
  const row=dataHealth.status().find(r=>r.key==='indices');
  if(!row?.usable)throw Error('没有当前可用的指数快照，请重新读取');
  const records=dataHealth.recordsAsOf('indices',Date.now());if(!records.length)throw Error('没有时点已核验的指数记录');
  const v=await navigator.locks.request('stock-market-research-records-v1',()=>localResearch().append(records));
  healthStorageMessage='新增 '+v.added+' 条，累计 '+v.total+' 条';
 }catch(e){healthStorageMessage=String(e.message||e);}
 if(page==='settings'&&workspaceView.settings==='data')render();
}
function renderSettings(){
 const opts=(values,current)=>values.map(([v,label])=>`<option value="${e(v)}" ${String(v)===String(current)?'selected':''}>${e(label)}</option>`).join('');
 const setting=(label,desc,control)=>`<div class="settings-row"><div><strong>${label}</strong><p>${desc}</p></div><div class="settings-control">${control}</div></div>`;
 const select=(key,items)=>`<select data-pref="${key}" aria-label="${key}">${opts(items,uiPrefs[key])}</select>`;
 const toggle=(key)=>`<input type="checkbox" data-pref="${key}" aria-label="${key}" ${uiPrefs[key]?'checked':''}>`;
 const model=botAccount?.models?.M5;
 return `${heading('WORKSPACE / PREFERENCES','设置','管理交易台、行情显示和模拟盘参数。浏览器设置保存在本机；GitHub机器人参数需要编辑仓库文件。')}
 ${workspaceTabs('settings')}
 <div class="settings-grid workspace-settings">
 ${workspaceView.settings==='account'?`<section class="panel settings-card"><div class="panel-head"><h2>账户与资金</h2></div>
 ${setting('短线初始资金','已统一为100万元；旧80万元账本追加20万元可用现金，不重写历史买入。','<strong>'+money(state.initialCash)+'</strong>')}
 ${setting('短线可用现金',researchHost?'当前短线数据库账本。':'当前浏览器的短线账本。','<strong>'+money(state.cash)+'</strong>')}
 ${setting('波段初始资金','来自GitHub仓库的独立账户。','<strong>'+money(botAccount?.initialCash??1000000)+'</strong>')}
 ${setting('手动下单默认预算','影响今后的新订单预填股数，不改变已成交订单。',select('defaultBudget',[[50000,'5万元'],[100000,'10万元'],[150000,'15万元'],[200000,'20万元']]))}
 ${setting('下单前二次确认','仅手动模拟下单会弹出确认。',toggle('confirmTrades'))}
  </section>
`: ''}
 ${workspaceView.settings==='market'?` <section class="panel settings-card"><div class="panel-head"><h2>行情和图表</h2></div>
 ${setting('自动刷新行情','关闭后只在点击手动刷新时拉取最新行情。',toggle('autoQuotes'))}
 ${setting('盘中报价刷新间隔','公开接口不保证这个频率对应真实行情更新。',select('quoteInterval',[[3000,'3秒'],[10000,'10秒'],[30000,'30秒']]))}
 ${setting('行情表默认每页','设置后首次进入行情中心生效。',select('tablePageSize',[[30,'30条'],[60,'60条'],[90,'90条']]))}
 ${setting('默认走势图','点击股票名称进入图表时采用此周期。',select('defaultChartPeriod',[['minute','分时'],['day','日K'],['week','周K'],['month','月K']]))}
 ${setting('显示辅助说明','隐藏可选帮助文字，但保留交易风险和数据来源提示。',toggle('showRiskHints'))}
 </section>
`: ''}
 ${workspaceView.settings==='display'?` <section class="panel settings-card"><div class="panel-head"><h2>显示与自动更新</h2></div>
 ${setting('界面主题','亮色、暗色全站统一。',`<div class="settings-theme"><button data-action="settings-theme" data-value="dark" class="btn mini ${(researchHost?.theme||document.documentElement.dataset.theme)==='dark'?'primary':'subtle'}">暗色</button><button data-action="settings-theme" data-value="light" class="btn mini ${(researchHost?.theme||document.documentElement.dataset.theme)==='light'?'primary':'subtle'}">亮色</button></div>`)}
 ${setting('自动更新机器人结果','从GitHub Pages读取只读JSON；不会改变手动持仓。',toggle('autoBotRefresh'))}
 ${setting('时区','行情与交易日按北京时间解释，和设备所在地无关。','<strong>Asia/Shanghai（UTC+8）</strong>')}
 ${setting('默认模拟费率','买卖佣金万分之2.5（最低5元）；过户费十万分之一；卖出印花税万分之五。','<span class="tag">只读 · 与现有模拟规则一致</span>')}
 </section>
`: ''}
 ${workspaceView.settings==='robot'?` <section class="panel settings-card"><div class="panel-head"><h2>机器人与任务</h2></div>
 ${setting('波段开仓模式','W1–W6 使用带来源的基本面证据；不再运行旧M5交易。','<strong>'+e(STRATEGIES.wave.version)+'</strong>')}
 ${setting('波段基本面证据','公告复查与已复核财报；缺证据不开新仓。','<button class="btn mini subtle" data-action="fundamental-stock" data-code="300308">查看基本面证据</button> <a href="https://github.com/jackson-heylion/stock-market/edit/main/data/fundamental-reviewed.json" target="_blank" rel="noopener">维护财报事实 ↗</a>')}
 ${setting('波段首次预算 / 最大持仓','单股上限25%，组合上限80%。','<strong>10% / 5只</strong>')}
 ${setting('波段定时任务','09:35与14:30核验并执行，15:30只更新研究。','<span class="tag">北京时间</span>')}
 <p class="settings-link"><a href="https://github.com/jackson-heylion/stock-market/edit/main/data/bot.json" target="_blank" rel="noopener noreferrer">编辑机器人资金与策略参数 ↗</a><a href="https://github.com/jackson-heylion/stock-market/actions" target="_blank" rel="noopener noreferrer">查看GitHub定时任务 ↗</a></p>
 <div class="hint">GitHub Pages是静态网页，不能直接保存机器人配置回GitHub。浏览器里的设置不会暗中改变定时机器人参数。</div>
 </section>
`: ''}
 ${workspaceView.settings==='data'?renderHealthPanel():''}
 ${workspaceView.settings==='backup'?` <section class="panel settings-card"><div class="panel-head"><h2>备份、恢复和隐私</h2></div>
 ${setting(researchHost?'短线模拟账本':'本地模拟账本','包含持仓、成交、手动参考价、模型人工核验结果。','<button class="btn mini subtle" data-action="export">导出JSON</button>')}
 ${setting('导入短线账本','兼容原80万元合法备份，自动补足至100万元。','<button class="btn mini subtle" data-action="import">导入JSON</button>')}
 ${setting('恢复初始短线盘','删除当前手动交易，重新建立历史7笔、每只10万预算的模拟持仓。','<button class="btn mini subtle" data-action="reset">恢复初始盘</button>')}
 ${setting('清除最近访问','仅当前浏览器行情中心访问记录。','<button class="btn mini subtle" data-action="settings-clear-recent">清除记录</button>')}
 ${setting('清空关注','不影响原始观察池和持仓。','<button class="btn mini subtle" data-action="settings-clear-follows">清空关注</button>')}
 ${setting('恢复默认界面设置','不清除交易和历史行情数据。','<button class="btn mini subtle" data-action="settings-reset-prefs">恢复默认</button>')}
 </section>`: ''} </div>`;
}

function strategyTabs(){return '<div class="core-tabs strategy-slots">'+['opening','afternoon'].map(slot=>'<button class="btn mini '+(strategySlot===slot?'primary':'subtle')+'" data-action="strategy-slot" data-value="'+slot+'">'+slotLabel(slot)+' '+(slot==='opening'?'开盘':'午后')+'</button>').join('')+'</div>';}
function renderManualCandidates(a){
 const rows=a?.candidates||[],matched=rows.filter(c=>c.modelOk).length;
 return '<section class="panel"><div class="panel-head"><div><h2>新标的发现与开仓判断</h2><p>'+ (a?'发现 '+rows.length+' 只 · 满足模型 '+matched+' 只 · '+e(a.discoveryCoverage||'未扫描'):'点击更新 / 核验以发现新标')+'</p></div></div>'+
 (a?.discoveryWarning?'<div class="hint">'+e(a.discoveryWarning)+'</div>':'')+
 '<p class="hint">M5量价及行业模型；AI、成长、周期及M1–M4基本面证据尚需独立核验。新标仅研究，不自动买入；模型判断和账户限制分开。参考价、预算与止损不是成交指令。</p>'+
 (rows.length?'<div class="table-wrap"><table class="data-table"><thead><tr><th>标的 / 来源</th><th>价格 / MA20</th><th>开仓判断 / 逐项条件</th><th>价格与仓位参考</th><th>账户约束</th></tr></thead><tbody>'+rows.map(c=>'<tr><td><button class="section-action" data-action="radar-stock" data-code="'+e(c.code)+'" data-name="'+e(c.name)+'">'+e(c.name)+'</button><small>'+e(c.code)+' · '+e(c.sector)+'</small><small>'+e(c.discoverySource)+'</small></td><td>'+(Number.isFinite(c.price)?money(c.price):'--')+'<small>MA20 '+(Number.isFinite(c.ma20)?money(c.ma20):'--')+'</small><small>'+(c.quoteTime?e(new Date(c.quoteTime).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}))+' · '+e(c.source):'无有效报价')+'</small></td><td><strong>'+e(c.judgment)+'</strong><details><summary>条件 '+c.checks.filter(x=>x.status==='通过').length+'/'+c.checks.length+'</summary>'+c.checks.map(x=>'<p><b>'+e(x.name)+' · '+e(x.status)+'</b><small>'+e(x.condition)+'；实际 '+e(x.actual)+'</small></p>').join('')+'</details><small>'+e(c.signal.reason)+'</small></td><td>'+(c.priceBand?money(c.priceBand.min)+'–'+money(c.priceBand.max):'待核')+'<small>仍须高于MA20并满足承接</small><small>预算 '+money(c.budget)+' · '+num(c.quantity)+'股（参考）</small><small>参考止损 '+(Number.isFinite(c.stopPrice)?money(c.stopPrice):'--')+'</small></td><td>'+e(c.gates.join('；'))+'</td></tr>').join('')+'</tbody></table></div>':'<p>尚无可核验的新标的，不生成虚假候选。</p>')+'</section>';
}
function renderManualAfternoon(){
 const slot=strategySlot,key=manualKey(slot),saved=state[key],done=saved?.date===shDate(),a=manualAfternoonPreview[slot]||(done?saved:null),windowOpen=strategyWindow(Date.now(),slot),error=manualAfternoonError[slot];
 const label={OPEN:'开仓',ADD:'加仓',REDUCE:'减仓',CLEAR:'清仓',HOLD:'持有/观察'};
 return '<section class="panel"><div class="panel-head"><div><h2>'+slotLabel(slot)+' · 短线账户持仓处理</h2><p>本地实际持仓 · '+(done?'今日已执行':windowOpen?'执行窗口开放':'执行窗口未开放')+'</p></div><div class="action-row"><button class="btn mini subtle" data-action="manual-afternoon-preview" '+(manualAfternoonBusy?'disabled':'')+'>更新 / 核验</button><button class="btn mini primary" data-action="manual-afternoon-execute" '+(manualAfternoonBusy||done||!windowOpen?'disabled':'')+'>核验并执行</button></div></div><p class="hint">'+(slot==='opening'?'09:35形成信号，09:36–09:44核验已完成的前五分钟量价，量比代理≥1.8。':'14:30–14:55核验累计量、行业和MA20，累计量比≥1.3。')+' 15秒报价、同股当日不重复成交、T+1；仅修改本地模拟账本。</p>'+(error?'<p class="hint">'+e(error)+'</p>':'')+(a?'<p>'+e(a.message||('核验 '+a.checkedAt))+'</p><div class="table-wrap"><table class="data-table"><thead><tr><th>证券/持仓股数</th><th>参考价</th><th>成本收益率</th><th>动作</th><th>股数</th><th>依据/状态</th></tr></thead><tbody>'+a.rows.map(x=>'<tr><td>'+e(x.name)+'<small>'+e(x.code)+' · '+num(x.held)+'股</small></td><td>'+(Number.isFinite(x.price)?money(x.price):'--')+'</td><td class="'+cls(x.pnl)+'">'+pnlPct(x.pnl)+'</td><td>'+e(label[x.action]||x.action)+'</td><td>'+num(x.quantity)+'</td><td>'+e(x.reason)+'<small>'+e(x.status||'未执行')+'</small></td></tr>').join('')+'</tbody></table></div>':'<p>尚无今日核验结果。</p>')+'</section>'+renderManualCandidates(a);
}
async function runManualAfternoon(execute){
 const slot=strategySlot;
 if(manualAfternoonBusy)return;
 if(execute&&!strategyWindow(Date.now(),slot)){toast('不在策略执行窗口，不补记成交');return;}
 if(execute&&!confirm('按本地实际账本和最新有效行情执行'+slotLabel(slot)+'模拟策略？只修改本浏览器模拟账本。'))return;
 manualAfternoonBusy=true;manualAfternoonError[slot]='正在核验行情';render();
 try{
  const snapshot=await collectManualAfternoon({proxy:quoteProxy(),slot,heldCodes:portfolio(state).holds.map(h=>h.code)});
  manualAfternoonPreview[slot]=planManualAfternoon(state,snapshot,Date.now(),slot);
  if(execute){
   const r=await editLedger((next,current)=>applyManualAfternoon(current,snapshot,Date.now(),slot));
   if(!r.ok){manualAfternoonError[slot]=r.error;toast(r.error);return;}
   state=r.state;manualAfternoonPreview[slot]=r.plan;manualAfternoonError[slot]='';toast(r.message);
  }else manualAfternoonError[slot]='仅核验，未写入任何成交';
 }catch(err){manualAfternoonError[slot]=String(err.message||err);toast(manualAfternoonError[slot]);}
 finally{manualAfternoonBusy=false;render();}
}
function renderAfternoon(){
 const slot=strategySlot,a=botAccount?.[slot==='opening'?'opening':'afternoon'],label=slotLabel(slot),done=a?.date===shDate();
 const head='<section class="panel"><div class="panel-head"><div><h2>'+label+' · 波段账户</h2><p>'+(done?'今日已执行':a?'今日待执行 · 上次 '+e(a.date):'等待首次执行')+'</p></div><div class="action-row"><button class="btn mini subtle" data-action="refresh-bot">刷新结果</button><a class="btn mini subtle" href="https://github.com/jackson-heylion/stock-market/actions/workflows/afternoon.yml" target="_blank" rel="noopener noreferrer">GitHub执行 ↗</a></div></div><p class="hint">'+(slot==='opening'?'09:35触发、09:36–09:44执行，09:40可重试。':'14:30触发，14:40可重试，最迟14:55。')+' 波段账户由GitHub独立执行；页面只读。</p>';
 if(!a)return head+'<p>'+e(botError||'尚无策略核验结果。')+'</p></section>';
 return head+'<p>'+e(a.date)+' · '+e(a.message)+'</p><div class="hint">行情核验 '+e(a.checkedAt)+' · '+(a.marketOk?'允许条件买入':'市场风控限制买入')+'</div><div class="table-wrap"><table class="data-table"><thead><tr><th>证券</th><th>动作</th><th>状态</th><th>依据</th></tr></thead><tbody>'+(a.results||[]).map(x=>'<tr><td>'+e(x.name)+'<small>'+e(x.code)+'</small></td><td>'+e(({OPEN:'开仓',ADD:'加仓',REDUCE:'减仓',CLEAR:'清仓',HOLD:'持有'})[x.action]||x.action)+'</td><td>'+e(x.status)+'</td><td>'+e(x.reason)+'</td></tr>').join('')+'</tbody></table></div><div class="table-wrap"><table class="data-table"><thead><tr><th>候选</th><th>参考价</th><th>量比</th><th>MA20</th><th>核验</th></tr></thead><tbody>'+(a.scores||[]).map(x=>'<tr><td>'+e(x.name)+'<small>'+e(x.code)+'</small></td><td>'+(Number.isFinite(x.price)?money(x.price):'--')+'</td><td>'+e(x.ratio??'--')+'</td><td>'+e(x.ma20??'--')+'</td><td>'+e(x.reason)+'</td></tr>').join('')+'</tbody></table></div></section>';
}
let dualBusy=false,dualPlans={},dualError={},dualSelected={short:new Set(),wave:new Set()};
const strategyType=()=>accountView==='robot'?'wave':'short';
function renderDual(){
 const type=strategyType(),cfg=STRATEGIES[type],tab=workspaceView.models;
 const plan=dualPlans[type]||(type==='wave'?botAccount?.wavePlan:state.shortPlan);
 const selection=dualSelected[type],names=Object.fromEntries(MODES[type]);
 const labels={OPEN:'开仓',ADD:'加仓',REDUCE:'减仓',CLEAR:'清仓',HOLD:'观察'};
 const queued=type==='short'?state.shortIntent:botAccount?.waveIntent;
 const held=type==='short'?portfolio(displayState()).holds:botAccount?robotReturns().rows.filter(row=>row.quantity>0):[];
 const title={held:'持仓处理',candidates:'新标的',results:'执行结果'}[tab];
 const opening=session()==='open';
 const executeLabel=type==='wave'?'提交所选':opening?'执行所选':'保存待核验';
 const actions=`<button class="btn primary" data-action="dual-refresh" ${dualBusy?'disabled':''}>${dualBusy?'核验中…':'刷新建议'}</button>
  <button class="btn subtle" data-action="dual-execute" ${dualBusy||!selection.size?'disabled':''}>${executeLabel}（${selection.size}）</button>
  ${queued&&type==='short'?'<button class="btn subtle" data-action="dual-resume">恢复待核验</button>':''}`;
 const details=r=>{
  const holding=r.held&&r.holdingStrength;
  return `<details data-detail-key="${e(r.code+':'+r.action)}"><summary>查看条件</summary>
   ${r.character?.metrics?`<small>股性样本 ${r.character.days} 日 · 强涨 ${r.character.strongDays} 次 · 次日均值 ${pnlPct(r.character.nextMean)} · 振幅 ${pnlPct(r.character.amplitude)} · 相对沪指 ${pnlPct(r.character.rs)}</small>`:''}
   ${holding?`<p>${holding.checks.map(x=>`<small>${e(x.label)}：${x.value===1?'强':x.value===-1?'弱':x.value===0?'中性':'待核'}</small>`).join('')}</p>`:''}
   ${r.modes.map(m=>`<p><b>${e(m.id+' '+names[m.id])} · ${m.pass?'通过':'未通过'}</b>${m.checks.map(c=>`<small>${e((c.pass===true?'通过':c.pass===false?'不通过':'待核')+' · '+c.name+'：'+c.detail)}</small>`).join('')}</p>`).join('')}
  </details>`;
 };
 const rows=tab==='held'?plan?.rows.filter(r=>r.held>0):plan?.rows.filter(r=>!r.held).sort((a,b)=>Number(b.executable)-Number(a.executable)||Number(Boolean(b.sentiment))-Number(Boolean(a.sentiment)));
 const toChart=(code,name)=>`<button class="section-action" data-action="radar-stock" data-code="${e(code)}" data-name="${e(name)}">${e(name)}</button>`;
 const suggested=(rows||[]).map(r=>{
  const key=r.code+':'+r.action;
  return `<tr>
   <td>${r.action==='HOLD'?'—':`<input type="checkbox" aria-label="选择 ${e(r.name)}" data-strategy-select="${e(key)}" ${selection.has(key)?'checked':''}>`}</td>
   <td>${toChart(r.code,r.name)}<small>${e(r.code)} · ${e(r.sector)}${r.hotRank?' · 人气 '+e(r.hotRank):''}</small><small>${r.held?`${num(r.held)} 股 · ${pnlPct(r.pnl)}`:''}</small></td>
   <td><strong>${e(labels[r.action])}${r.quantity?' · '+num(r.quantity)+' 股':''}</strong><small>${e(r.reason)}</small>
    ${r.intraday?`<small class="compass-row-note" title="${e(r.intraday.detail)}">分时 ${e(r.intraday.label)} · ${e(r.intraday.date.slice(11))}</small>`:''}
    ${r.sentiment?`<small class="compass-row-note">${e(r.sentiment.label)} · ${e(r.sentiment.count)}帖</small>`:''}</td>
   <td>${e(r.gates.join('；')||'可重新核验执行')}</td>
   <td>${pnlMoney(r.price)}<small>${e(r.priceKind)} · ${e(r.referenceDate||'待核')}</small><small>MA20 ${pnlMoney(r.m20)} / MA60 ${pnlMoney(r.m60)}</small></td>
   <td>${e(r.passed.map(id=>names[id]||id).join(' / ')||'暂未满足')}
    ${type==='short'?`<small>连板估算 ${r.streak??'待核'}</small>`:''}
    ${r.character?`<small>股性 ${r.character.score??'待核'} · ${e(r.character.label)}</small>`:''}
    ${r.holdingStrength?`<small>${e(r.holdingStrength.state)} · 强${r.holdingStrength.strong} / 弱${r.holdingStrength.weak} · 覆盖${r.holdingStrength.coverage}/5</small>`:''}
    ${r.checkScore?`<small>确认度 ${e(r.checkScore.score)}% · 覆盖 ${e(r.checkScore.coverage)}%</small>`:''}
    ${details(r)}${type==='wave'?`<button class="section-action" data-action="fundamental-stock" data-code="${e(r.code)}">基本面证据</button>`:''}</td>
  </tr>`;
 }).join('');
 const awaiting=tab==='held'&&!suggested?held.map(row=>`<tr>
  <td>—</td><td>${toChart(row.code,row.name)}<small>${e(row.code)} · ${num(row.quantity)} 股</small></td>
  <td>待核验</td><td>刷新后查看</td><td>${pnlMoney(row.quote??row.price)}<small>${e(row.priceDate||'账本参考价')}</small></td><td>—</td>
 </tr>`).join(''):'';
 const updates=plan?.checkedAt?new Date(plan.checkedAt):null;
 const timestamp=updates&&Number.isFinite(updates.getTime())?updates.toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false,month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}):'';
 const status=[opening?'连续交易':'仅查看建议',timestamp?'核验 '+timestamp:'',plan&&plan.version!==cfg.version?'旧版计划，请刷新':''].filter(Boolean).join(' · ');
 const empty=plan?'暂无符合条件的标的':type==='wave'&&!botAccount?'正在读取波段账本':'刷新建议后显示核验结果';
 const main=tab==='results'?(plan?.results?.length?`<div class="table-wrap workspace-table"><table class="data-table"><thead><tr><th>证券</th><th>状态</th><th>依据</th></tr></thead><tbody>${plan.results.map(r=>`<tr><td>${e(r.code)}</td><td>${e(r.status)}</td><td>${e(r.reason)}</td></tr>`).join('')}</tbody></table></div>`:'<p class="chart-empty">暂无执行记录</p>'):
  `<div class="table-wrap workspace-table"><table class="data-table strategy-table"><thead><tr><th>选择</th><th>证券 / 持仓</th><th>建议 / 数量</th><th>执行限制</th><th>参考价 / 时点</th><th>开仓条件</th></tr></thead>
   <tbody>${suggested||awaiting||`<tr><td class="strategy-empty" colspan="6">${e(empty)}</td></tr>`}</tbody></table></div>`;
 return `<section class="panel strategy-primary" aria-labelledby="strategy-primary-title">
  <div class="panel-head"><div><h2 id="strategy-primary-title">${title}${tab==='held'?` <span class="count">${rows?.length||held.length} 只</span>`:''}</h2><p>${e(status)}</p></div><div class="action-row">${actions}</div></div>
  ${dualError[type]?`<p class="strategy-status" role="status">${e(dualError[type])}</p>`:''}
  ${main}
 </section>
 <details class="workspace-notes" data-detail-key="strategy-method"><summary>策略规则与数据来源</summary>
  <p>上限 ${cfg.maxPositions} 只 · 单股 ${cfg.maxStock*100}% · 总仓 ${cfg.maxTotal*100}% · 止损 ${cfg.stop*100}% · 回撤 ${cfg.trail*100}%。${type==='wave'?'选择由 GitHub 提交，买入须有基本面证据。':'连续交易时核验成交，休市可保存选择。'}</p>
  <p>${e(MODES[type].map(([id,name])=>id+' '+name).join(' · '))}</p>
  ${queued?`<p>待核验 ${e(queued.selected.join('、'))}</p>`:''}
  ${plan?.regime?`<p>市场环境 ${e(plan.regime.state)} · 新买入总仓上限 ${Math.round(plan.regime.cap*100)}% · ${e(plan.regime.source)}</p>`:''}
  ${plan?`<p>完整日K ${e(plan.completedDate||'未核验')}。${e(plan.warning||'')}</p>`:''}
  ${plan?.community?`<p>社区 ${e(plan.community.state)} · ${e(plan.community.total)} 帖 <button class="section-action" data-page="radar">查看雷达</button></p>`:''}
 </details>`;
}
let fundamentalSnapshot={schema:1,records:[],sources:{},errors:[],state:'unavailable'},fundamentalPending=null,fundamentalCode='300308',fundamentalDraft={},fundamentalMessage='',fundamentalDraftCode=null;
const fundamentalVisible=()=>['models','charts'].includes(page)&&workspaceView[page]==='fundamentals';
function fundamentalPanel(code,selector){if(fundamentalDraftCode!==code){fundamentalDraftCode=code;fundamentalDraft={};fundamentalMessage='';}let notes=[],message=fundamentalMessage;try{notes=createNoteStore(localStorage).read();}catch(err){message=String(err.message||err);}return renderFundamentals({code,snapshot:fundamentalSnapshot,notes,draft:fundamentalDraft,loading:Boolean(fundamentalPending),message,selector});}
async function refreshFundamentals(){
 if(fundamentalPending)return fundamentalPending;
 fundamentalPending=loadFundamentalSnapshot().then(next=>{
  if(next.errors.length)next.records=mergeDisclosures(fundamentalSnapshot.records,next.records);
  fundamentalSnapshot=next;return next;
 }).catch(err=>{fundamentalSnapshot={...fundamentalSnapshot,sources:{},errors:[String(err.message||err)],state:'unavailable'};return fundamentalSnapshot;}).finally(()=>{fundamentalPending=null;if(fundamentalVisible())render();});
 if(fundamentalVisible())render();
 return fundamentalPending;
}
async function saveFundamentalNote(){
 try{
  const code=page==='charts'?chartCode:fundamentalCode;
  const input=Object.fromEntries([...document.querySelectorAll('[data-fundamental-field]')].map(el=>[el.dataset.fundamentalField,el.value]));
  const note=manualNote({...input,code},Date.now());
  if(!navigator.locks)throw Error('浏览器缺少研究存储写锁，避免跨标签覆盖');
  const count=await navigator.locks.request('stock-market-fundamental-notes-v1',()=>createNoteStore(localStorage).add(note));
  fundamentalDraft={};fundamentalMessage='已保存本地研究证据，累计 '+count+' 条';
 }catch(err){fundamentalMessage=String(err.message||err);}
 if(fundamentalVisible())render();
}

async function loadWaveEvidence(){const [snapshot,legacy]=await Promise.all([refreshFundamentals(),fetch('./data/wave-evidence.json',{cache:'no-store'}).then(r=>r.ok?r.json():null).catch(()=>null)]);return compileWaveEvidence(snapshot,legacy?.securities||{},Date.now());}
async function runDual(execute=false){
 if(dualBusy)return;const type=strategyType(),selected=[...dualSelected[type]],account=type==='short'?state:botAccount;
 if(!account){toast('账户未加载');return;}
 if(execute&&!selected.length){toast('请先勾选处理建议');return;}
 if(execute&&type==='wave'){
  const instruction=selected.join(',');
  window.open('https://github.com/jackson-heylion/stock-market/actions/workflows/afternoon.yml','_blank','noopener');
  try{await navigator.clipboard.writeText(instruction);}catch{}
  dualError.wave='选中指令：'+instruction+'。已尝试复制，请在GitHub Run workflow 的 selection 输入框粘贴，选择 selected。休市提交只保存待核验指令。';
  render();return;
 }
 if(execute&&!confirm('确认对选中短线建议重新核验？仅在连续交易有效行情下模拟成交；其他时段保存待核验选择。'))return;
 if(execute&&session()!=='open'){
  const r=await editLedger(next=>{next.shortIntent={selected,createdAt:new Date().toISOString()};return {};});
  if(r.ok){state=r.state;dualError.short='已保存待核验选择，交易时段重新核验执行；未成交。';}else dualError.short=r.error;render();return;
 }
 dualBusy=true;dualError[type]='正在核验公开行情与日K';render();
 try{
  const snapshot=await collectStrategy(account,type,{proxy:quoteProxy(),workspace:Boolean(researchHost),evidence:type==='wave'?await loadWaveEvidence():{},extraCodes:selected.map(k=>k.split(':')[0])});
  dualPlans[type]=planStrategy(account,snapshot,type,Date.now());
  if(execute){const r=await editLedger((next,current)=>applyShort(current,snapshot,selected,Date.now()));if(!r.ok)throw Error(r.error);state=r.state;dualPlans.short=r.plan;dualSelected.short.clear();dualError.short=r.message;}
  else{dualSelected[type].clear();dualError[type]='建议已更新';}
 }catch(err){dualError[type]=String(err.message||err);}
 finally{dualBusy=false;render();}
}

function renderEvidenceModels(){return `<div class="account-notes">可解释的规则清单核验；信号由11月19日公开事件初筛，突破与量能结合日K核验。</div>
<div class="model-grid">${MODEL_DEFINITIONS.map(m=>{const applied=SECURITIES.filter(s=>s.models.includes(m.id));return `<article class="model-card"><span class="model-no">MODEL / ${m.id}</span><h3>${m.name}</h3><div class="model-type">${m.type}</div><p>${m.description}</p><ul class="checklist">${m.checks.map((check,i)=>`<li><span>${String(i+1).padStart(2,'0')}</span>${check}</li>`).join('')}</ul><div class="risk">风险提示：${m.risk}</div><div class="model-applications"><div class="panel-head"><div><h2>观察股证据核验</h2><p>修改结果仅保存在当前浏览器</p></div></div>${applied.map(s=>{const info=modelEvidence(state,s.code,m.id);return `<div class="model-applied"><span class="tag">${e(s.name)}</span><small>${info.confirmed}/${info.total} 确认${info.contradicted?' · 存在反证':''}</small>${m.checks.map((c,i)=>`<div class="signal-row"><label title="${e(c)}">${i+1}. ${e(c)}</label><select aria-label="${e(s.name)} ${e(c)}" data-action="signal" data-code="${s.code}" data-model="${m.id}" data-index="${i}"><option value="0" ${info.flags[i]===0?'selected':''}>待核</option><option value="1" ${info.flags[i]===1?'selected':''}>确认</option><option value="-1" ${info.flags[i]===-1?'selected':''}>不符合</option></select></div>`).join('')}</div>`;}).join('')}</div></article>`;}).join('')}</div>`;}

const benchmarkKey='stock-market-custom-benchmarks-v1';
let benchmarkCode='',benchmarkTerm='',benchmarkBusy=false,benchmarkError='',benchmarkResult=null,benchmarkChoices=[],benchmarkSeq=0;
let benchmarkSaved=(()=>{try{const x=JSON.parse(localStorage.getItem(benchmarkKey)||'[]');return Array.isArray(x)?x.filter(v=>/^\d{6}$/.test(v?.code)&&Array.isArray(v?.episodes)).slice(0,30):[];}catch{return [];}})();
function saveBenchmarkList(){try{localStorage.setItem(benchmarkKey,JSON.stringify(benchmarkSaved));}catch{toast('浏览器存储失败');}}
async function findBenchmark(){
 const term=String($('#benchmark-term')?.value||'').trim();if(!term)return;
 benchmarkTerm=term;benchmarkError='';const seq=++benchmarkSeq;
 if(/^\d{6}$/.test(term)){await analyzeBenchmark(term);return;}
 benchmarkBusy=true;render();
 try{const found=await searchDirectoryStocks(term,{knownRows:Object.values(state.securities||{})});if(seq!==benchmarkSeq)return;benchmarkChoices=(found.rows||[]).slice(0,15);if(!benchmarkChoices.length)benchmarkError='未找到股票，请输入6位代码';}
 catch(err){if(seq===benchmarkSeq)benchmarkError=String(err.message||err);}
 finally{if(seq===benchmarkSeq){benchmarkBusy=false;render();}}
}
async function analyzeBenchmark(code){
 if(!/^(60|68|00|30)\d{4}$/.test(code)){benchmarkError='请输入沪深A股6位代码';render();return;}
 const seq=++benchmarkSeq;benchmarkCode=code;benchmarkBusy=true;benchmarkError='';benchmarkResult=null;benchmarkChoices=[];navigateWorkspace('models',{section:'custom'});
 try{const history=await loadBenchmarkHistory(code);if(seq!==benchmarkSeq)return;const result=historicalModels(history.bars,{code,cutoff:history.end});benchmarkResult={code,name:history.name,source:history.source,receivedAt:history.receivedAt,...result};}
 catch(err){if(seq===benchmarkSeq)benchmarkError=String(err.message||err);}
 finally{if(seq===benchmarkSeq){benchmarkBusy=false;render();}}
}
function renderCustomBenchmarks(){
 const v=benchmarkResult;
 const rows=v?.episodes||[];
 return '<section class="panel"><div class="panel-head"><div><h2>自定义历史标杆</h2><p>选择证券，识别2015年以来实际可取得的前复权日K上涨形态。</p></div></div><div class="action-row"><input id="benchmark-term" aria-label="股票名称或代码" placeholder="股票名称 / 6位代码" value="'+e(benchmarkTerm||benchmarkCode)+'"><button class="btn primary" data-action="benchmark-search" '+(benchmarkBusy?'disabled':'')+'>搜索并分析</button></div><div class="action-row">'+benchmarkChoices.map(x=>'<button class="btn mini subtle" data-action="benchmark-select" data-code="'+e(x.code)+'">'+e(x.name)+' '+e(x.code)+'</button>').join('')+'</div><p class="hint">'+(benchmarkBusy?'正在获取历史日K…':e(benchmarkError))+'</p><details><summary>研究口径</summary><p>信号仅使用截至信号日的历史价格和成交量；后续10/20/60/120个完整交易日收盘涨幅达到25/40/60/100%才作为大涨研究样本。去除高度重叠区间，不保证可成交；不推断历史基本面、盘口及板块证据，也不计算胜率。前复权价格可能随公司行为变化。</p></details></section>'+
 '<section class="panel"><div class="panel-head"><h2>我的标杆库</h2><span>'+benchmarkSaved.length+' / 30</span></div><div class="action-row">'+(benchmarkSaved.map(x=>'<button class="btn mini subtle" data-action="benchmark-open" data-code="'+e(x.code)+'">'+e(x.name)+' '+e(x.code)+'</button><button class="btn mini subtle" data-action="benchmark-delete" data-code="'+e(x.code)+'" aria-label="删除 '+e(x.name)+'">×</button>').join('')||'暂无已保存标杆')+'</div></section>'+
 (v?'<section class="panel"><div class="panel-head"><div><h2>'+e(v.name)+' '+e(v.code)+'</h2><p>'+e(v.source)+' · '+e(v.from||'--')+' 至 '+e(v.to||'--')+' · '+v.bars+'根日K</p></div><button class="btn primary" data-action="benchmark-save">保存标杆</button></div><p>'+e(v.reason)+'</p><div class="table-wrap workspace-table"><table class="data-table"><thead><tr><th>信号日 / 结束日</th><th>形态模型</th><th>窗口</th><th>区间收益</th><th>最高收盘收益</th><th>最大不利变动</th><th>量比</th></tr></thead><tbody>'+(rows.map(x=>'<tr><td>'+e(x.start)+'<small>'+e(x.end)+'</small></td><td>'+e(x.models.join(' / '))+'</td><td>'+x.window+'日</td><td class="up">'+pnlPct(x.gain)+'</td><td>'+pnlPct(x.peakGain)+'</td><td>'+pnlPct(x.maxAdverse)+'</td><td>'+num(x.volumeRatio)+'</td></tr>').join('')||'<tr><td colspan="7">没有满足条件的完整窗口</td></tr>')+'</tbody></table></div></section>':'');
}

function renderAccountBenchmarks(type){
 const names=Object.fromEntries(MODES[type]),rows=benchmarksFor(type);
 return '<section class="panel"><div class="panel-head"><div><h2>'+e(STRATEGIES[type].label)+'模型 · 历史标杆个股</h2><p>仅为带来源的历史研究样本，不代表完整模型通过、历史成交、胜率或当前荐股。</p></div><span class="count">'+rows.length+'个</span></div><div class="model-grid">'+rows.map(b=>'<article class="model-card"><span class="model-no">'+e(b.id+' / '+names[b.id])+'</span><h3>'+e(b.name)+' <small>'+e(b.code)+'</small></h3><div class="model-type">'+e(b.period)+'</div><p>'+e(b.fact)+'</p><p><b>按现行模型复核：</b>'+e(b.verify)+'</p><div class="risk">'+e(b.status)+' · 不参与自动选股或下单</div><button class="btn mini subtle" data-action="benchmark-select" data-code="'+e(b.code)+'">分析历史上涨形态</button><p>'+b.sources.map((url,i)=>'<a href="'+e(url)+'" target="_blank" rel="noopener noreferrer">历史来源 '+(i+1)+' ↗</a>').join(' · ')+'</p></article>').join('')+'</div></section>';
}
function renderModels(){
 const tab=workspaceView.models;
 return heading('MODELS','策略中心','短线与波段 · 分区查看，逐股选择模拟执行')+accountTabs()+workspaceTabs('models')+(tab==='research'?renderAccountBenchmarks(strategyType()):tab==='custom'?renderCustomBenchmarks():tab==='fundamentals'?fundamentalPanel(fundamentalCode,true):tab==='archive'?'<section class="panel"><h2>旧版 M1–M5 研究档案（非当前账户标杆）</h2></section>'+renderEvidenceModels():renderDual());
}
function renderTrades(){if(accountView==='robot')return heading('LEDGER','成交流水','波段账户 · GitHub只读成交记录','<button class="btn subtle" data-action="refresh-bot">刷新账本</button>')+accountTabs()+renderBotTrades();return `${heading('LEDGER','成交流水','短线账户 · 本地模拟成交记录','<button class="btn primary" data-action="open-trade">＋ 模拟下单</button><button class="btn subtle" data-action="import">导入备份</button><button class="btn subtle" data-action="reset">恢复初始盘</button>')}
${accountTabs()}<section class="panel"><div class="panel-head"><div><h2>交易流水</h2><p>按成交时间排序 · T+1交割约束</p></div><span class="count">${state.trades.length} 笔</span></div>${ledgerControls(state.trades)}<div class="table-wrap workspace-table"><table class="data-table"><thead><tr><th>单号 / 日期</th><th>证券</th><th>方向</th><th>数量</th><th>成交价</th><th>成交金额</th><th>费用</th><th>说明</th></tr></thead><tbody>${ledgerSlice(state.trades).map(t=>`<tr><td>${e(t.id)}<small>${e(t.date)}</small></td><td class="name">${e(stock(t.code)?.name||t.name||t.code)}<small>${e(t.code)}</small></td><td class="${t.side==='BUY'?'up':'down'}">${t.side==='BUY'?'买入':'卖出'}</td><td>${num(t.quantity)}</td><td>¥${t.price.toFixed(2)}</td><td>${money(t.gross)}</td><td>${money(t.fee)}</td><td>${t.seed?'<span class="tag">历史快照初始化</span>':[manualVersion('opening'),MANUAL_VERSION].includes(t.strategyVersion)?'<span class="tag">'+(t.strategyVersion===manualVersion('opening')?'09:35':'14:30')+'手动策略</span><small>'+e(t.reason)+'</small>':/^SHORT-v\d+$/.test(t.strategyVersion||'')?'<span class="tag">短线策略</span><small>'+e(t.reason)+'</small>':t.strategyVersion===HOLD_POLICY.version?'<span class="tag">开盘自动风控</span><small>'+e(t.reason)+'</small>':'<span class="tag">手动模拟成交</span>'}</td></tr>`).join('')}</tbody></table></div><div class="hint">模拟费率：佣金 0.025%（最低5元），过户费 0.001%，卖出印花税 0.05%。仅供参考测算。</div></section>`;}
let tradeEpoch=0,tradeRows=new Map(),tradeSecurity=null,tradeQuote=null,tradeBusy=false;
function tradeStatus(message){$('#trade-status').textContent=message;}
function tradePreviewResult(){return manualPreviewCheck(state,{security:tradeSecurity,quote:tradeQuote,side:$('input[name="side"]:checked')?.value,quantity:Number($('#trade-qty').value),previewPrice:Number($('#trade-price').value)});}
function tradeSubmitEnabled(){const result=tradePreviewResult(),btn=$('#trade-submit');btn.disabled=tradeBusy||!result.ok;btn.title=tradeBusy?'正在核验报价':result.ok?'点击后重新核验最新报价':result.error;return result;}
function tradeOptions(rows,selected=''){
 tradeRows=new Map(rows.filter(s=>validSymbol(s.code)&&typeof s.name==='string'&&s.name.trim()).map(s=>[s.code,s]));
 $('#trade-code').innerHTML='<option value="">请选择证券</option>'+[...tradeRows.values()].map(s=>'<option value="'+e(s.code)+'">'+e(s.name)+' '+e(s.code)+'</option>').join('');
 $('#trade-code').value=selected;
}
function tradeDefaultQuantity(){
 const side=$('input[name="side"]:checked')?.value,p=Number($('#trade-price').value),h=tradeSecurity&&positions(state).find(p=>p.code===tradeSecurity.code);
 $('#trade-qty').value=side==='SELL'?(tradeSecurity&&sellableQuantity(state,tradeSecurity.code)||''):(budgetQuantity(Math.min(uiPrefs.defaultBudget,state.cash),p)||'');
}
async function tradeFetchQuote(security){
 const result=await getQuotes([security.code],{proxy:quoteProxy()});
 return result.quotes.find(q=>q.code===security.code)||null;
}
async function selectTrade(code,{preserveQuantity=false}={}){
 const savedQuantity=preserveQuantity&&tradeSecurity?.code===code?$('#trade-qty').value:null;
 const priorQuote=savedQuantity!==null?tradeQuote:null,priorPrice=savedQuantity!==null?$('#trade-price').value:'';
 const token=++tradeEpoch;tradeSecurity=tradeRows.get(code)||null;tradeQuote=priorQuote;$('#trade-price').value=priorPrice;$('#trade-qty').value=savedQuantity??'';tradeBusy=false;updateOrderPreview();
 if(!tradeSecurity){tradeStatus('搜索或选择证券后核验报价。');return;}
 const security=tradeSecurity;tradeBusy=true;tradeStatus('正在核验 '+security.name+' '+security.code+' 的报价…');tradeSubmitEnabled();
 try{
  const quote=await tradeFetchQuote(security);
  if(token!==tradeEpoch||!$('#trade-dialog').open)return;
  if(!quote)throw Error('未取得报价');
  tradeQuote=quote;const result=manualQuoteCheck(state,security,quote);
  if(quote&&Number.isFinite(quote.price)&&quote.price>0)$('#trade-price').value=quote.price.toFixed(2);
  if(savedQuantity!==null)$('#trade-qty').value=savedQuantity;else tradeDefaultQuantity();tradeStatus((result.ok?'报价可用于模拟核验':result.error)+(quote?.source?' · '+quote.source:'')+(quote?.time?' · '+new Date(quote.time).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):''));
 }catch{if(token===tradeEpoch)tradeStatus(priorQuote?'新报价获取失败，保留原参考价和输入股数；确认时仍须重新核验。':'报价获取失败，禁止模拟成交；可重新核验。');}
 finally{if(token===tradeEpoch){tradeBusy=false;updateOrderPreview();}}
}
function openTrade(code,side='BUY',name){
 if(tradeBusy&&$('#trade-dialog').open)return;
 const dialog=$('#trade-dialog');++tradeEpoch;tradeBusy=false;tradeSecurity=null;tradeQuote=null;$('#trade-form').reset();
 const rows=[...SECURITIES.filter(s=>!s.halted),...Object.values(state.securities||{})];
 if(code&&validSymbol(code)){const target=stock(code)||externalStockLookup.get(code)||(name?{code,name}:null);if(target&&!rows.some(s=>s.code===code))rows.unshift(target);}
 tradeOptions(rows,code&&rows.some(s=>s.code===code)?code:'');
 $('#trade-search').value='';$('input[name="side"][value="'+(side==='SELL'?'SELL':'BUY')+'"]').checked=true;
 $('#trade-title').textContent='短线账户 · 模拟下单';
 $('#trade-status').textContent='可搜索股票代码、名称或拼音；新证券仅在成功模拟买入后登记。';
 if(!dialog.open)dialog.showModal();updateOrderPreview();
 if($('#trade-code').value)selectTrade($('#trade-code').value);else if(code&&validSymbol(code)){$('#trade-search').value=code;searchTrade();}
}
async function searchTrade(){
 if(tradeBusy&&$('#trade-submit').dataset.submitting==='true')return;
 const term=$('#trade-search').value.trim();if(!term)return;
 const token=++tradeEpoch;tradeSecurity=null;tradeQuote=null;tradeBusy=true;tradeOptions([]);$('#trade-price').value='';$('#trade-qty').value='';tradeStatus('正在搜索沪深证券…');updateOrderPreview();
 try{
  const result=await searchDirectoryStocks(term,{knownRows:Object.values(state.securities||{})});
  if(token!==tradeEpoch||!$('#trade-dialog').open)return;
  tradeOptions(result.rows);tradeStatus((result.rows.length?'找到 '+result.rows.length+' 只证券，请选择':'未找到证券')+(result.warning?' · '+result.warning:''));
  if(result.rows.length===1){$('#trade-code').value=result.rows[0].code;tradeBusy=false;selectTrade(result.rows[0].code);}
 }catch{if(token===tradeEpoch)tradeStatus('证券搜索失败，请重试。');}
 finally{if(token===tradeEpoch){tradeBusy=false;updateOrderPreview();}}
}
function updateOrderPreview(){
 const p=Number($('#trade-price').value),q=Number($('#trade-qty').value),side=$('input[name="side"]:checked')?.value??'BUY',h=tradeSecurity&&positions(state).find(p=>p.code===tradeSecurity.code);
 const available=h?sellableQuantity(state,h.code):0;
 $('#trade-position').textContent='短线可用资金 '+money(state.cash)+' · 当前持仓 '+num(h?.quantity||0)+'股 · 可卖 '+num(available)+'股 · 今日锁定 '+num((h?.quantity||0)-available)+'股';
 if(side==='SELL'&&q>available){$('#order-preview').textContent='超出T+1可卖数量（'+num(available)+'股）';tradeSubmitEnabled();return;}
 const preview=tradeSubmitEnabled();
 if(!preview.ok){$('#order-preview').textContent=preview.error;return;}
 const gross=p*q,fee=feeTotal(fees(side,gross));$('#order-preview').textContent='参考金额 '+money(gross)+' · 费用约 '+money(fee)+' · '+(side==='BUY'?'所需资金':'预计到账')+' '+money(side==='BUY'?gross+fee:gross-fee)+(preview.stale?' · 参考报价超过15秒，确认时自动重新核验':' · 确认时重新核验报价');
}
function openQuote(code){const sel=$('#quote-code');sel.innerHTML=[...SECURITIES.filter(s=>!s.halted),...Object.values(state.securities||{})].map(s=>`<option value="${e(s.code)}">${e(s.name)} ${e(s.code)}</option>`).join('');sel.value=code&&!stock(code).halted?code:SECURITIES[0].code;$('#quote-price').value=state.prices[sel.value]?.price;$('#quote-date').value=shDate();$('#quote-dialog').showModal();}
function exportFile(){const raw=JSON.stringify({exportedAt:new Date().toISOString(),kind:'stock-market-paper-v1',state},null,2);const url=URL.createObjectURL(new Blob([raw],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='stock-market-paper-'+shDate()+'.json';a.click();URL.revokeObjectURL(url);toast('账本已导出（仅本地文件）');}
async function importFile(file){if(!file)return;try{if(file.size>3_000_000)throw Error('文件过大');const data=JSON.parse(await file.text());if(data.kind!=='stock-market-paper-v1'||!migrateCapital(data.state))throw Error('账本不合法或版本不兼容');const upgraded=migrateCapital(data.state);if(!upgraded)throw Error('导入账本无法迁移到100万元');if(!confirm('导入将覆盖当前浏览器账本，是否继续？'))return;const write=await editLedger(()=>({state:upgraded}));if(!write.ok)throw Error(write.error);state=write.state;render();toast('已导入模拟账本'+(upgraded!==data.state?'（已补足100万初始资金）':''));}catch(err){toast('导入失败：'+err.message);}$('#import-file').value='';}
let releasePending=false;
function loadReleaseVersion(){
 if(releasePending||releaseVersion!=='未核验')return;
 releasePending=true;
 fetch('./data/version.json',{cache:'no-store'}).then(response=>response.ok?response.json():null).then(version=>{
  if(typeof version?.sha==='string'&&/^[0-9a-f]{40}$/.test(version.sha)){
   releaseVersion=version.sha.slice(0,8);
   if(!researchHost||page==='settings'&&workspaceView.settings==='data')render();
  }
 }).catch(()=>{}).finally(()=>{releasePending=false;});
}
export async function bootstrap(){
 initTheme();
 state=load();
 const initialized=await editLedger(()=>({}));
 if(initialized.ok)state=initialized.state;
 applyUiPrefs();render();
 if(!initialized.ok)toast(initialized.error);
 void refreshMorning(true);
 if(uiPrefs.autoBotRefresh)void refreshBot(true);
 loadReleaseVersion();
 window.addEventListener('storage',evt=>{if(evt.key===STORAGE_KEY&&evt.newValue){try{const v=migrateCapital(JSON.parse(evt.newValue));if(v){state=v;render();}}catch{}}});
 bindWorkspaceEvents(document);
 if(uiPrefs.autoQuotes)void refreshQuotes();
 planPoll();
}
function bindWorkspaceEvents(target,signal){
 const on=(type,listener)=>target.addEventListener(type,listener,{signal});
 on('input',evt=>{const k=evt.target.dataset?.fundamentalField;if(k)fundamentalDraft[k]=evt.target.value;});
 on('change',evt=>{const k=evt.target.dataset?.fundamentalField;if(k)fundamentalDraft[k]=evt.target.value;const key=evt.target.dataset?.strategySelect;if(key){const set=dualSelected[strategyType()];if(evt.target.checked)set.add(key);else set.delete(key);render();}});
 on('click',evt=>{
 const btn=evt.target.closest('button');if(!btn)return;
 if(btn.dataset.page){navigateWorkspace(btn.dataset.page);return;}
 if(btn.dataset.close){$('#'+btn.dataset.close)?.close();return;}
 if(btn.dataset.action?.startsWith('radar-')){
  handleRadarClick(btn,{
    onUpdate:()=>{if(page==='radar'){if(['radar-tab','radar-community-tab','radar-compass-topic','radar-ladder-tier'].includes(btn.dataset.action))$('#main').dataset.viewKey='';render();if(btn.dataset.action==='radar-tab')window.scrollTo(0,0);}},
    openStock:(code,name)=>{
      externalStockLookup.set(code,{code,name,price:null});
      navigateWorkspace('charts',{code,section:'chart'});
    },
    openSector:(code,name)=>{
      if(!/^(?:BK\d{3,6}|pt\d{6,10})$/.test(code)){toast('无效行业板块代码');return;}
      navigateWorkspace('quotes');
      handleTerminalClick({dataset:{action:'mt-sector',code,name}},{rerender:()=>{if(page==='quotes')render();},notify:toast,sinaRelay:Boolean(researchHost)});
      window.scrollTo(0,0);
    }
  });return;
 }
 if(btn.dataset.action?.startsWith('mt-')){
  handleTerminalClick(btn,{
   rerender:()=>{if(page==='quotes')render();},
   notify:toast,
   sinaRelay:Boolean(researchHost),
   openChart:(code,details)=>{
    if(details)externalStockLookup.set(code,details);
    navigateWorkspace('charts',{code,section:'chart'});
   }
  });return;
 }
 switch(btn.dataset.action){
case'profile-refresh':requestProfile(chartCode,true);render();break;
case'workspace-tab':{const group=btn.dataset.group,id=btn.dataset.value;if(group!==page||!WORKSPACE_SECTIONS[group]?.some(([key])=>key===id))break;
 if(researchHost){navigateWorkspace(group,{section:id,...(group==='charts'?{code:chartCode,period:chartPeriod}:{})});break;}
 workspaceView[group]=id;if(group==='overview')periodPage=1;render();if(group==='settings'&&id==='data')void refreshDataHealth();if(id==='fundamentals')void refreshFundamentals();if(group==='charts'&&id==='chart')void requestChart();window.scrollTo(0,0);break;}
case'fundamental-refresh':void refreshFundamentals();break;
case'fundamental-select':{const code=btn.dataset.code||String($('#fundamental-code')?.value||'').trim();if(!validSymbol(code)){toast('请输入沪深A股6位代码');break;}fundamentalCode=code;fundamentalDraft={};render();break;}
case'fundamental-stock':fundamentalDraft={};navigateWorkspace('charts',{code:btn.dataset.code,section:'fundamentals'});break;
case'fundamental-save':void saveFundamentalNote();break;
case'health-refresh':void refreshDataHealth();break;
case'health-save-indices':void saveResearchIndices();break;
case'ledger-side':if(['all','BUY','SELL'].includes(btn.dataset.value)){ledgerSide=btn.dataset.value;ledgerPage=1;render();}break;
case'ledger-page':ledgerPage+=btn.dataset.value==='prev'?-1:1;render();break;
case'benchmark-search':void findBenchmark();break;
case'benchmark-select':benchmarkTerm=btn.dataset.code;void analyzeBenchmark(btn.dataset.code);break;
case'benchmark-save':if(benchmarkResult){benchmarkSaved=[benchmarkResult,...benchmarkSaved.filter(x=>x.code!==benchmarkResult.code)].slice(0,30);saveBenchmarkList();render();}break;
case'benchmark-open':benchmarkResult=benchmarkSaved.find(x=>x.code===btn.dataset.code)||null;benchmarkError='';render();break;
case'benchmark-delete':benchmarkSaved=benchmarkSaved.filter(x=>x.code!==btn.dataset.code);saveBenchmarkList();render();break;
case'dual-refresh':runDual(false);break;
case'dual-execute':runDual(true);break;
case'dual-resume':if(state.shortIntent){dualSelected.short=new Set(state.shortIntent.selected);render();}break;
case'strategy-slot':strategySlot=btn.dataset.value==='opening'?'opening':'afternoon';render();break;
case'manual-afternoon-preview':runManualAfternoon(false);break;
case'manual-afternoon-execute':runManualAfternoon(true);break;
case'period-page':periodPage=Math.max(1,periodPage+(btn.dataset.value==='prev'?-1:1));render();break;case'equity-refresh':updateEquity(accountView==='robot',true);render();break;
case'account-switch':{
 const next=btn.dataset.value==='robot'?'robot':'manual';
 if(researchHost){navigateWorkspace(page,{account:next,section:workspaceView[page]});break;}
 accountView=next;monitorFilter='all';monitorPage=1;ledgerPage=1;ledgerSide='all';render();if(accountView==='robot')refreshBot(true);break;}
case'monitor-filter':if(['all','risk','quote','sellable'].includes(btn.dataset.value)){monitorFilter=btn.dataset.value;monitorPage=1;render();}break;
case'monitor-direction':monitorDescending=!monitorDescending;monitorPage=1;render();break;
case'monitor-layout':if(['table','cards'].includes(btn.dataset.value)){monitorLayout=btn.dataset.value;monitorPage=1;render();}break;
case'monitor-page':monitorPage+=btn.dataset.value==='prev'?-1:1;render();break;
case'settings-theme':{
 const theme=btn.dataset.value==='light'?'light':'dark';
 if(researchHost){researchHost.onTheme(theme);break;}
 applyTheme(theme,{root:document.documentElement,button:document.getElementById('theme-toggle'),
 meta:document.querySelector('meta[name="theme-color"]')});
 try{localStorage.setItem(THEME_KEY,theme);}catch{}
 render();break;
}
case'open-charts':case'open-external-chart':if(btn.dataset.code)navigateWorkspace('charts',{code:btn.dataset.code,section:'chart'});break;
case'index-select':indexKey=btn.dataset.key;render();requestIndexChart();break;
case'index-period':indexPeriod=btn.dataset.period;render();requestIndexChart();break;
case'index-refresh':refreshMarket(true);requestIndexChart(true);break;
case'rank-mode':ranked.mode=btn.dataset.mode;ranked.search='';ranked.rows=[];ranked.total=null;ranked.updatedAt=0;render();refreshRankings(true);break;
case'rank-scope':ranked.scope=btn.dataset.scope;ranked.search='';ranked.rows=[];ranked.total=null;ranked.updatedAt=0;render();refreshRankings(true);break;
case'rank-refresh':refreshRankings(true);break;case'chart-period':navigateWorkspace('charts',{code:chartCode,period:btn.dataset.period,section:'chart'});break;
case'chart-symbol':navigateWorkspace('charts',{code:btn.dataset.code,period:chartPeriod,section:'chart'});break;
case'chart-watch':navigateWorkspace('watch',{code:chartCode,section:'groups'});break;
case'chart-alert':navigateWorkspace('watch',{code:chartCode,section:'alerts'});break;
case'chart-compare':navigateWorkspace('compare',{code:chartCode});break;
case'trade-mark-toggle':tradeMarkersEnabled=!tradeMarkersEnabled;render();break;case'trade-mark-account':if(['all','short','wave'].includes(btn.dataset.value)){tradeMarkerAccount=btn.dataset.value;render();}break;case'minute-signals-toggle':minuteSignalsEnabled=!minuteSignalsEnabled;render();break;case'chart-refresh':requestChart(true);break;case'quotes-refresh':refreshQuotes();break;case'refresh-bot':refreshBot(true);break;case'tail-sell':executeTailRecommendation(btn.dataset.code);break;
case'tail-refresh':refreshQuotes();break;
case'open-trade':if(researchHost)researchHost.onOrder(btn.dataset.code,btn.dataset.side);else openTrade(btn.dataset.code,btn.dataset.side,btn.dataset.name);break;
case'open-quote':if(researchHost)researchHost.onNavigate('account-settings',{code:btn.dataset.code});else openQuote(btn.dataset.code);break;
case'import':if(researchHost)researchHost.onNavigate('account-settings',{});else $('#import-file').click();break;
case'export':exportFile();break;
case'refresh-morning':refreshMorning(true);break;
case'settings-reset-prefs':{const v=resetPrefs();if(!v){toast('存储不可用');break;}uiPrefs=v;applyUiPrefs();researchHost?.onPreferencesChange();render();toast('已恢复默认界面设置');break;}
case'settings-clear-recent':if(confirm('清除本浏览器行情中心最近访问记录？')){clearTerminalRecent();render();toast('最近访问已清除');}break;
case'settings-clear-follows':if(confirm('清空本浏览器行情中心的关注列表？')){clearTerminalFollows();render();toast('关注列表已清空');}break;
case'reset':if(researchHost){researchHost.onNavigate('account-settings',{section:'reset'});break;}if(confirm('恢复到11月19日的7笔初始模拟成交？当前所有手动交易和信号修改将被清除。'))transaction(next=>{return {state:initialState(),message:'已恢复初始模拟账户'};});break;}});
 if(!researchHost){
 $('#export-btn').addEventListener('click',exportFile);$('#import-file').addEventListener('change',evt=>importFile(evt.target.files?.[0]));
 $('#trade-code').addEventListener('change',evt=>selectTrade(evt.target.value));
 $('#trade-search-btn').addEventListener('click',searchTrade);
 $('#trade-search').addEventListener('keydown',evt=>{if(evt.key==='Enter'){evt.preventDefault();searchTrade();}});
 $('#trade-search').addEventListener('input',()=>{if($('#trade-submit').dataset.submitting==='true')return;++tradeEpoch;tradeBusy=false;tradeSecurity=null;tradeQuote=null;tradeOptions([]);$('#trade-price').value='';$('#trade-qty').value='';tradeStatus('输入关键词后点击搜索。');updateOrderPreview();});
 $('#trade-refresh').addEventListener('click',()=>{if(!tradeBusy)selectTrade($('#trade-code').value,{preserveQuantity:true});});
 document.querySelectorAll('input[name="side"]').forEach(el=>el.addEventListener('change',()=>{tradeDefaultQuantity();updateOrderPreview();}));
 ['input','change'].forEach(type=>$('#trade-form').addEventListener(type,updateOrderPreview));
 $('#trade-dialog').addEventListener('close',()=>{++tradeEpoch;tradeBusy=false;tradeSecurity=null;tradeQuote=null;});
 $('#trade-form').addEventListener('submit',async evt=>{
  evt.preventDefault();if(tradeBusy||!tradeSecurity)return;
  const security=tradeSecurity,side=$('input[name="side"]:checked')?.value,previewPrice=Number($('#trade-price').value),quantity=Number($('#trade-qty').value);
  const checked=tradePreviewResult();
  if(!checked.ok){tradeStatus(checked.error);updateOrderPreview();return;}
  if(!Number.isInteger(quantity)||quantity<=0||quantity%100!==0){tradeStatus('请输入100股整数倍。');return;}
  if(uiPrefs.confirmTrades&&!confirm('确认短线模拟'+(side==='BUY'?'买入':'卖出')+' '+security.name+' '+quantity+'股？按重新核验报价成交，价格变动超过0.5%将拒绝。'))return;
  const token=++tradeEpoch;tradeBusy=true;$('#trade-submit').dataset.submitting='true';tradeStatus('重新核验成交报价…');tradeSubmitEnabled();
  const controls=[...$('#trade-form').querySelectorAll('input,select,button')];controls.forEach(el=>el.disabled=true);
  try{
   const quote=await tradeFetchQuote(security);
   if(token!==tradeEpoch||!$('#trade-dialog').open)return;
   const check=manualQuoteCheck(state,security,quote);if(!check.ok){tradeStatus(check.error+'；可重新确认以再次核验，未成交。');return;}
   if(Math.abs(check.price/previewPrice-1)>.005){tradeQuote=quote;$('#trade-price').value=check.price.toFixed(2);tradeStatus('报价变动超过0.5%，请重新确认价格与数量。');return;}
   const ok=await transaction(next=>applyManualOrder(next,{security,quote,side,quantity,previewPrice,now:Date.now()}));
   if(ok){liveQuotes[security.code]=quote;$('#trade-dialog').close();render();}
   else tradeStatus('成交未保存，请核对资金、可卖股数及报价。');
  }catch{if(token===tradeEpoch)tradeStatus('重新核验失败，未成交。');}
  finally{controls.forEach(el=>el.disabled=false);delete $('#trade-submit').dataset.submitting;tradeBusy=false;if($('#trade-dialog').open)updateOrderPreview();}
 });
 $('#trade-dialog').addEventListener('cancel',evt=>{if($('#trade-submit').dataset.submitting==='true')evt.preventDefault();});
 $('#quote-code').addEventListener('change',evt=>{$('#quote-price').value=state.prices[evt.target.value]?.price;});
 $('#quote-form').addEventListener('submit',async evt=>{evt.preventDefault();if(await transaction(next=>markPrice(next,$('#quote-code').value,Number($('#quote-price').value),$('#quote-date').value)))$('#quote-dialog').close();});
 }
 on('input',evt=>{if(evt.target?.id==='mt-search'){terminalSearchInput(evt.target.value,()=>{if(page==='quotes')render();},false,Boolean(researchHost));return;}if(evt.target?.id==='rank-search'){ranked.search=evt.target.value.trim();const body=$('#rank-rows');if(body)body.innerHTML=renderRankingRows();const count=$('#rank-filter-count');if(count)count.textContent=ranked.search?'当前榜单内筛选':'已加载 '+ranked.rows.length+' 条';}});
 on('change',evt=>{
 if(evt.target?.dataset?.action==='index-select'){
  const key=evt.target.value;
  if(INDEXES.some(index=>index.key===key)){indexKey=key;render();requestIndexChart();}
  return;
 }
 if(evt.target?.dataset?.pref){
  const key=evt.target.dataset.pref;
  if(!Object.hasOwn(DEFAULT_PREFS,key))return;
  const next={...uiPrefs,[key]:evt.target.type==='checkbox'?evt.target.checked:evt.target.value};
  const saved=savePrefs(next);
  if(!saved){toast('浏览器存储不可用，设置未保存');render();return;}
  uiPrefs=saved;applyUiPrefs();researchHost?.onPreferencesChange();render();
  if(uiPrefs.autoQuotes)refreshQuotes();
  if(uiPrefs.autoBotRefresh&&['models','trades','settings'].includes(page))refreshBot();
  toast('设置已保存');
  return;
 }
const sel=evt.target;if(sel.dataset.action==='monitor-sort'){monitorSort=sel.value;monitorDescending=sel.value!=='name';monitorPage=1;render();return;}if(sel.dataset.action==='chart-select'){if(validSymbol(sel.value))navigateWorkspace('charts',{code:sel.value,period:chartPeriod,section:workspaceView.charts});return;}if(sel.dataset.action==='signal'){transaction(next=>{const code=sel.dataset.code,id=sel.dataset.model,index=Number(sel.dataset.index);if(!next.signals[code])next.signals[code]={};if(!next.signals[code][id])next.signals[code][id]=MODEL_DEFINITIONS.find(m=>m.id===id).checks.map(()=>0);next.signals[code][id][index]=Number(sel.value);return {message:'模型证据状态已更新'};});}});
 on('pointermove',evt=>showMinutePoint(evt.target));
 on('pointerdown',evt=>showMinutePoint(evt.target));
 on('keydown',evt=>{if(evt.target?.id==='mt-search'&&evt.key==='Enter'){evt.preventDefault();terminalSearchInput(evt.target.value,()=>{if(page==='quotes')render();},true,Boolean(researchHost));}});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&uiPrefs.autoQuotes)refreshQuotes();},{signal});
 window.addEventListener('storage',event=>{
  if(event.key!==PREF_KEY&&event.key!==null)return;
  uiPrefs=readPrefs();applyUiPrefs();render();
 },{signal});
}
async function refreshQuotes(){
 if(polling||document.hidden)return;
 polling=true;
 let symbols=[];
 try{
 symbols=[...new Set([...SECURITIES.filter(s=>!s.halted).map(s=>s.code),...positions(state).map(s=>s.code),...state.trades.filter(t=>t.date===shDate()).map(t=>t.code),...(page==='charts'&&validSymbol(chartCode)?[chartCode]:[]),...Object.keys(botAccount?.holdings||{}),...(botAccount?.trades||[]).filter(t=>t.date===shDate()).map(t=>t.code)])];
 const proxy=quoteProxy();
 const result=await getQuotes(symbols,{proxy});
 try{dataHealth.ingestQuotes(symbols,result);}catch{/* independent health diagnostics never block existing valuation */}
 const refreshed={...liveQuotes};
 for(const q of result.quotes){const old=refreshed[q.code];if(q.price>0&&(!old||Number.isFinite(q.time)&&(!Number.isFinite(old.time)||q.time>=old.time)))refreshed[q.code]=q;}if(result.quotes.length)lastQuoteAt=Date.now();
 liveQuotes=refreshed;quotePath=result.source;quoteError=result.errors.join('；');
 // Legacy one-off M5 opening execution retired; SHORT-v3 uses selected orders.
 if(page==='quotes'||page==='market'){
  const status=$('#market-status');if(status){const fresh=Object.values(liveQuotes).filter(q=>quoteState(q).fresh).length;status.textContent=(fresh?'行情接入 '+fresh+'只 · ':'')+quotePath+(quoteError?' · 部分源异常':'');}
 }else if(!document.activeElement?.closest('[data-fundamental-form]'))render();
 }catch(err){quoteError=String(err.message);try{dataHealth.ingestQuotes(symbols,{quotes:[],errors:[quoteError]});}catch{}render();}finally{polling=false;}
}
function planPoll(signal){
 if(signal?.aborted)return;
 const delay=session()==='open'||session()==='auction'?uiPrefs.quoteInterval:60000;
 setTimeout(()=>{
 if(signal?.aborted)return;
 if(!document.hidden){if(uiPrefs.autoQuotes)refreshQuotes();
  if(page==='market'&&Date.now()-marketBoard.updatedAt>35000)refreshMarket();
  if(page==='quotes')refreshTerminal(false,()=>{if(page==='quotes')render();},Boolean(researchHost));
  if(page==='charts'&&workspaceView.charts==='chart'&&chartPeriod==='minute')requestChart();
  if(page==='market'&&indexPeriod==='minute')requestIndexChart();
  if(page==='radar')refreshRadar({onUpdate:()=>{if(page==='radar')render();}});
  if(page==='watchlist'&&accountView==='robot'&&uiPrefs.autoBotRefresh)refreshBot();
 }planPoll(signal);},delay);
}
const profileCache=new Map();
function requestProfile(code,force=false){
 const old=profileCache.get(code);if(old?.loading||!force&&old&&Date.now()-old.at<120000)return;
 const item={loading:true,at:Date.now(),data:old?.data||null};profileCache.set(code,item);
 loadStockProfile(code).then(data=>{item.data=data;}).catch(err=>{item.error=String(err.message||err);}).finally(()=>{item.loading=false;item.at=Date.now();if(profileCache.size>80)profileCache.delete(profileCache.keys().next().value);if(page==='charts'&&chartCode===code)render();});
}
function renderStockProfile(tab){
 const item=profileCache.get(chartCode);if(!item||!item.loading&&Date.now()-item.at>120000)requestProfile(chartCode);
 const p=item?.data,m=p?.metrics,q=p?.quote,l=p?.limit;
 const head='<section class="panel"><div class="panel-head"><div><h2>'+e(p?.name||chartCode)+' · 个股研究</h2><p>'+(p?'历史日K截至 '+e(m?.cutoff||'待核')+' · 采集 '+cnTime(p.receivedAt):'等待获取独立研究数据')+'</p></div><button class="btn mini subtle" data-action="profile-refresh" '+(item?.loading?'disabled':'')+'>刷新研究数据</button></div>';
 if(!p)return head+'<p>'+e(item?.error||'正在获取行情、板块、历史日K和社区样本…')+'</p></section>';
 const metric=(k,v)=>'<div><span>'+e(k)+'</span><strong>'+e(v)+'</strong></div>',n=x=>Number.isFinite(x)?x.toFixed(2):'--',v=x=>pnlPct(x),amt=x=>Number.isFinite(x)?amountShort(x):'--';
 const limitText=l?.up?l.up.streak+'连板':l?.down?'跌停 · '+(l.down.streak??'--')+'日':l?.broken?'炸板':l?.upKnown&&l?.downKnown?'未入涨跌停池':'池数据待核';
 const latest='<div class="radar-summary">'+[['当日涨幅',v(q?.pct)],['5日涨幅',v(q?.fiveDayPct)],['10日涨幅',v(q?.tenDayPct)],['涨跌停状态',limitText],['所属行业',p.membership?.industry||l?.up?.industry||l?.down?.industry||'待核']].map(([k,v])=>metric(k,v)).join('')+'</div><p class="hint">行情时点 '+cnTime(q?.quoteTime)+' · '+e(q?.source||'行情未取得')+'；涨跌停池 '+e(l?.date||'待核')+(l?.historical?'（历史快照）':'')+'</p>';
 let body='';
 if(tab==='metrics'){
  body='<h3>短线指标</h3><div class="radar-summary">'+[['完整日K 5日',v(m?.returns?.[5])],['完整日K 10日',v(m?.returns?.[10])],['5日相对沪指',v(m?.rs5)],['换手率',v(q?.turnoverRate)],['成交额',amt(q?.turnover)],['完整日量比',n(m?.volumeRatio)],['MA5',n(m?.ma5)],['MA10',n(m?.ma10)],['历史连板估算',m?.streak??'待核'],['20日高点回落',v(m?.draw20)]].map(([k,v])=>metric(k,v)).join('')+'</div><h3>波段指标</h3><div class="radar-summary">'+[['20日涨幅',v(m?.returns?.[20])],['60日涨幅',v(m?.returns?.[60])],['120日涨幅',v(m?.returns?.[120])],['60日相对沪指',v(m?.rs60)],['MA20',n(m?.ma20)],['MA60',n(m?.ma60)],['MA120',n(m?.ma120)],['市盈率TTM',n(q?.peTtm)],['市净率',n(q?.pb)],['总市值',amt(q?.marketCap)]].map(([k,v])=>metric(k,v)).join('')+'</div><p class="hint">历史指标为未复权完整日K，除权可能影响收益；实时5/10日涨幅与完整收盘窗口不同。相对强度单位为百分点。</p>';
 }else if(tab==='character'){
  const dims={burst:'爆发性',continuation:'延续性',activity:'活跃度',acceptance:'承接能力',trend:'趋势性'},weights={short:[25,30,15,20,10],wave:[10,15,5,25,45]};
  body='<div class="workspace-overview-grid">'+['short','wave'].map(type=>{const x=m?.[type];return '<section class="panel"><div class="panel-head"><h3>'+(type==='short'?'短线':'波段')+'股性</h3><strong>'+e(x?.score??'--')+' / 100</strong></div><p>'+e(x?.label||'证据不足')+' · 覆盖 '+e(x?.coverage??'--')+'%</p><div class="table-wrap"><table class="data-table"><thead><tr><th>维度</th><th>权重</th><th>分值</th><th>加权贡献</th></tr></thead><tbody>'+Object.entries(dims).map(([k,label],i)=>{const weight=x?.weights?.[k]??weights[type][i],score=x?.metrics?.[k];return '<tr><td>'+label+'</td><td>'+weight+'%</td><td>'+n(score)+'</td><td>'+n(Number.isFinite(score)&&x?.coverage>0?score*weight/x.coverage:null)+'</td></tr>';}).join('')+'</tbody></table></div></section>';}).join('')+'</div><div class="radar-summary">'+[['样本交易日',m?.short?.days??'--'],['强涨次数',m?.short?.strongDays??'--'],['次日上涨比例',v(m?.short?.nextPositive)],['次日均值',v(m?.short?.nextMean)],['平均振幅',v(m?.short?.amplitude)],['强涨高点回落',v(m?.short?.upperDraw)]].map(([k,v])=>metric(k,v)).join('')+'</div><p class="hint">股性与策略v6共用计算模块，缺失维度按有效权重归一化；覆盖不足不评分，评分不是胜率。</p>';
 }else if(tab==='boards'){
  const boardRows=p.membership?.boards||[],ev=l?.up||l?.broken||l?.down;
  body='<h3>涨跌停与原因线索</h3><div class="radar-summary">'+[['状态',limitText],['首封',ev?.first||'--'],['末封',ev?.last||'--'],['封单金额',amt(ev?.fund)],['炸板次数',ev?.opens??'--']].map(([k,v])=>metric(k,v)).join('')+'</div><p>涨跌停原因：'+e(p.reasonHeadlines?.[0]?.title||'未取得明确归因；下方为相关新闻与所属板块线索，不代表实际原因。')+(p.reasonHeadlines?.length?' · '+e(p.reasonHeadlines[0].source||'公开快讯'):'')+'</p><div class="workspace-feed">'+(p.headlines?.map(x=>'<p>'+e(cnTime(x.time))+' · '+e(x.source||'公开快讯')+' · '+e(x.title)+'</p>').join('')||'<p>近期公开快讯未匹配该证券。</p>')+'</div><h3>所属板块 / 概念 / 地域</h3><div class="table-wrap workspace-table"><table class="data-table"><thead><tr><th>板块名称</th><th>当日涨幅</th><th>领涨股</th></tr></thead><tbody>'+(boardRows.map(x=>'<tr><td>'+e(x.name)+'<small>'+e(x.code)+'</small></td><td class="'+cls(x.pct)+'">'+v(x.pct)+'</td><td>'+e(x.leader||'--')+'</td></tr>').join('')||'<tr><td colspan="3">板块归属未取得</td></tr>')+'</tbody></table></div>';
 }else{
  const s=p.community;
  body='<h3>近24小时个股讨论</h3><div class="radar-summary">'+[['样本数量',s?.total??'--'],['偏多',s?.counts?.positive??'--'],['偏空',s?.counts?.negative??'--'],['分歧',s?.counts?.mixed??'--'],['方向指数',s?.score??'--'],['方向覆盖',s? s.coverage+'%':'--']].map(([k,v])=>metric(k,v)).join('')+'</div><p class="hint">'+(p.communityHistorical?'历史或未核验快照':'社区采集 '+cnTime(p.communityAt))+'；仅限已采集讨论区，标题分类非真实资金意图。</p><div class="workspace-feed">'+(s?.rows?.slice(0,50).map(x=>'<p><small>'+e(cnTime(x.time))+' · '+e(x.source)+'</small> <a href="'+e(x.url)+'" target="_blank" rel="noopener noreferrer">'+e(x.title)+'</a></p>').join('')||'<p>当前快照没有该个股的帖子。可查看原讨论区，不虚构舆情。</p>')+'</div><a href="https://guba.eastmoney.com/list,'+e(chartCode)+'.html" target="_blank" rel="noopener noreferrer">东方财富个股讨论区 ↗</a>';
 }
 return head+latest+body+(p.errors.length?'<p class="hint">未取得：'+e(p.errors.join('、'))+'</p>':'')+'</section>';
}

function stockProfileQuickSummary(){
 const item=profileCache.get(chartCode),p=item?.data,q=p?.quote,m=p?.metrics,l=p?.limit;
 const status=l?.up?l.up.streak+'连板':l?.down?'跌停':l?.broken?'炸板':l?.upKnown&&l?.downKnown?'未入涨跌停池':'待核';
 const vals=[['5日涨幅',pnlPct(q?.fiveDayPct)],['10日涨幅',pnlPct(q?.tenDayPct)],['短线股性',m?.short?.score??'--'],['波段股性',m?.wave?.score??'--'],['涨跌停',status],['行业',p?.membership?.industry||l?.up?.industry||l?.down?.industry||'--']];
 return '<div class="panel"><div class="panel-head"><div><h3>个股研究摘要</h3><p>'+e(p?'行情 '+cnTime(q?.quoteTime)+' · 完整日K '+(m?.cutoff||'待核'):item?.error||'正在获取研究数据')+'</p></div><button class="btn mini subtle" data-action="workspace-tab" data-group="charts" data-value="metrics">研究详情</button></div><div class="radar-summary">'+vals.map(([k,v])=>'<div><span>'+e(k)+'</span><strong>'+e(v)+'</strong></div>').join('')+'</div></div>';
}
function renderCharts(){
 const s=stock(chartCode)||externalStockLookup.get(chartCode)||{code:chartCode,name:chartCode,close:null,referencePrice:null},
 q=priceInfo(chartCode)||externalStockLookup.get(chartCode),price=q?.price??s.close??s.referencePrice;
 const periods=[['minute','分时'],['day','日K'],['week','周K'],['month','月K']];
 const key=chartCode+':'+chartPeriod,cached=chartCache.get(key);
 const expired=cached&&(Date.now()-cached.time>(chartPeriod==='minute'?15000:1800000));
 const data=cached?.data;
 const chartPrev=data?.prevClose??(chartPeriod==='minute'?(priceInfo(chartCode)?.prevClose??externalStockLookup.get(chartCode)?.prevClose??null):null);
 const signals=chartPeriod==='minute'&&data?analyzeIntraday(data.bars,{code:chartCode,name:data.identityVerified?(data.name||s.name):'',prevClose:data.prevClose,now:Date.now(),sampledAt:data.sampledAt??cached.time,source:data.source}):null;
 const personal=personalTradeMarkers({code:chartCode,period:chartPeriod,bars:data?.bars||[],short:state.trades,wave:botAccount?.trades||[],account:tradeMarkerAccount});
 const chart=data?chartSvg(data.bars,chartPeriod,chartPrev,minuteSignalsEnabled?signals?.events||[]:[],tradeMarkersEnabled?personal.groups:[]):'<div class="chart-empty">暂无走势数据，点击“刷新图表”重试。</div>';
 const first=data?.bars[0],last=data?.bars.at(-1);
 const detail=last?(chartPeriod==='minute'?'采样 '+e(last.date)+' · 现价 ¥'+last.price.toFixed(2):'周期 '+e(last.date)+' · 开 ¥'+last.open.toFixed(2)+' · 高 ¥'+last.high.toFixed(2)+' · 低 ¥'+last.low.toFixed(2)+' · 收 ¥'+last.close.toFixed(2)):'无有效行情数据';
 const active=workspaceView.charts;
 const options=[...SECURITIES,...Object.values(state.securities||{})];
 if(!options.some(x=>x.code===chartCode))options.unshift({code:chartCode,name:s.name});
 const buyDisabled=!validSymbol(chartCode)||s.halted;
 const sellDisabled=sellableQuantity(state,chartCode)<=0||s.halted;
 const toolbar=`<div class="chart-tools">
  <label><span class="research-sr-only">切换股票</span><select class="chart-symbol" data-action="chart-select">${options.map(x=>`<option value="${e(x.code)}" ${x.code===chartCode?'selected':''}>${e(x.name)} ${e(x.code)}</option>`).join('')}</select></label>
  <div class="action-row">
   <button class="btn primary" data-action="open-trade" data-code="${e(chartCode)}" data-name="${e(s.name)}" data-side="BUY" ${buyDisabled?'disabled':''}>模拟买入</button>
   <button class="btn subtle" data-action="open-trade" data-code="${e(chartCode)}" data-name="${e(s.name)}" data-side="SELL" ${sellDisabled?'disabled':''}>模拟卖出</button>
   ${researchHost?`<div class="chart-research-actions" aria-label="标的研究操作">
    <button class="section-action" data-action="chart-watch">自选</button>
    <button class="section-action" data-action="chart-alert">提醒</button>
    <button class="section-action" data-action="chart-compare">对比</button>
   </div>`:''}
  </div>
 </div>`;
 const output=active==='account'?chartAccountHoldings():active==='fundamentals'?fundamentalPanel(chartCode,false):active!=='chart'?renderStockProfile(active):`<section class="panel chart-panel">
  <div class="panel-head chart-tools"><div><h2>${e(s.name)} · ${e(chartCode)}</h2><p><strong>${Number.isFinite(price)?money(price):'—'}</strong> · ${e(stock(chartCode)?latestLabel(chartCode):(q?.source||'行情待核'))}</p></div>
   <div class="action-row"><button class="btn subtle" data-action="chart-refresh">刷新走势图</button></div>
  </div>
  <div class="chart-tabs" aria-label="走势周期">${periods.map(([id,label])=>`<button class="btn mini ${chartPeriod===id?'primary':'subtle'}" aria-pressed="${chartPeriod===id}" data-action="chart-period" data-period="${id}">${label}</button>`).join('')}</div>
  <div class="chart-canvas">${chart}</div>
  <div class="chart-legend"><span>${e(data?.source||'行情图表接口')}</span><span>${e(detail)}</span><span>${e(data?.adjustment||'')}</span>${expired?'<span>历史数据 · 待刷新</span>':''}</div>
  <div class="chart-keys">${chartPeriod==='minute'?'<span class="chart-accent-primary">成交价</span><span class="chart-accent-secondary">分时均价</span><span>虚线为昨收</span>':'<span class="chart-accent-ma5">MA5</span><span class="chart-accent-ma10">MA10</span><span class="chart-accent-ma20">MA20</span>'}</div>
  ${['minute','day'].includes(chartPeriod)?renderTradeMarkers(personal,{enabled:tradeMarkersEnabled,account:tradeMarkerAccount,period:chartPeriod,waveLoaded:Boolean(botAccount)}):''}
  ${chartPeriod==='minute'?renderIntradaySignals(signals,{enabled:minuteSignalsEnabled,loading:chartPending.has(key),expired:Boolean(expired),marketOpen:session()==='open'}):''}
 </section>`;
 const extra=active==='chart'?`<details class="workspace-notes" data-detail-key="stock-context"><summary>持仓与个股研究摘要</summary>
  ${chartHoldingQuick()}${stockProfileQuickSummary()}<button class="btn subtle" data-action="benchmark-select" data-code="${e(chartCode)}">历史标杆分析</button><button class="btn subtle" data-action="quotes-refresh">刷新报价</button>
 </details>`:'';
 return heading('CHARTS',e(s.name)+' · '+e(s.code),'分时与K线走势图表')+toolbar+workspaceTabs('charts')+output+extra;
}
async function requestChart(force=false){
 if(!botAccount)void refreshBot();
 if(workspaceView.charts==='fundamentals')void refreshFundamentals();
 requestProfile(chartCode,force);
 const key=chartCode+':'+chartPeriod,stored=chartCache.get(key),ttl=chartPeriod==='minute'?15000:1800000;
 if(!force&&stored&&Date.now()-stored.time<ttl)return;
 if(chartPending.has(key))return;
 chartPending.add(key);
 try{
  const data=await getHistory(chartCode,chartPeriod);
  chartCache.set(key,{data,time:Date.now()});if(chartCache.size>100)chartCache.delete(chartCache.keys().next().value);
 }catch(err){toast('图表接口不可用：'+String(err.message).slice(0,75));}
 finally{chartPending.delete(key);if(page==='charts'&&key===chartCode+':'+chartPeriod)render();}
}


// Market dashboards. Data is source-backed and remains outside the paper-trading ledger.
function cnTime(ts){
 return ts?new Date(ts).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):'未提供行情时间';
}

function amountShort(v){
 return typeof v==='number'&&Number.isFinite(v)&&v>=0?v>=1e8?(v/1e8).toFixed(2)+'亿':v>=1e4?(v/1e4).toFixed(1)+'万':v.toFixed(0):'--';
}

function renderMarketDashboard(){
 const b=marketBoard,reference=Object.fromEntries(b.indices.map(q=>[q.key,q]));
 const cached=indexChartCache.get(indexKey+':'+indexPeriod),data=cached?.data;
 const selected=INDEXES.find(x=>x.key===indexKey);
 const bars=data?.bars??[];
 const indexPrev=data?.prevClose??(indexPeriod==='minute'?reference[indexKey]?.prevClose??null:null);
 const sub=b.updatedAt?'数据请求于 '+cnTime(b.updatedAt)+' · 公开行情接口':'数据接口待连接';
 const indexCards=INDEXES.map(idx=>{
  const q=reference[idx.key],active=idx.key===indexKey;
  return `<button class="index-card ${active?'selected':''}" data-action="index-select" data-key="${idx.key}">
   <span class="index-name">${e(idx.name)}</span>
   <strong class="index-value">${q?q.price.toFixed(2):'--'}</strong>
   <span class="${q?cls(q.pct||0):'muted'}">${q&&q.pct!=null?`${q.change>=0?'+':''}${q.change.toFixed(2)}（${signed(q.pct)}）`:'暂缺报价'}</span>
   <small>${q?e(cnTime(q.time)):'等待返回'}</small>
  </button>`;
 }).join('');
 const breadth=b.breadth;
 const breadthHtml=breadth?`<div class="breadth-numbers"><span class="up">上涨 ${num(breadth.up)}</span><span class="down">下跌 ${num(breadth.down)}</span><span>平盘 ${num(breadth.flat)}</span></div>
  <div class="breadth-bar"><span style="width:${(breadth.up/(breadth.up+breadth.down+breadth.flat||1))*100}%;background:#f43f5e"></span><span style="width:${(breadth.down/(breadth.up+breadth.down+breadth.flat||1))*100}%;background:#10b981"></span></div><div class="smallnote">${e(breadth.source)} · 交易所统计口径</div>`:
  '<p class="smallnote">全市场涨跌统计待核验，已隐藏。</p>';
 const industries=b.sectors.slice(0,12).map((x,i)=>`<div class="sector-row"><span class="sector-num">${i+1}</span><span class="sector-name">${e(x.name)}</span><strong class="${cls(x.pct)}">${signed(x.pct)}</strong><small>${amountShort(x.turnover)}</small></div>`).join('')||'<div class="chart-empty">板块数据暂不可用</div>';
 const leaders=b.leaders.slice(0,10).map((x,i)=>`<tr><td>${i+1}</td><td><button class="rank-stock" data-action="open-external-chart" data-code="${x.code}">${e(x.name)}<small>${e(x.code)}</small></button></td><td class="${cls(x.pct)}">${signed(x.pct)}</td><td>${amountShort(x.turnover)}</td></tr>`).join('')||'<tr><td colspan="4">涨幅榜暂不可用</td></tr>';
 return heading('MARKET','大盘市场','主要指数、行业热度与市场资金方向','<button class="btn primary" data-action="index-refresh">刷新指数</button>')+
 ` ${workspaceTabs('market')}
 ${workspaceView.market==='indices'?`<div class="market-grid">
  <section class="panel market-chart-box">
    <div class="panel-head chart-tools"><h2>${e(selected.name)} · 指数走势</h2>
    <label>指数 <select data-action="index-select" aria-label="选择指数">${INDEXES.map(idx=>`<option value="${e(idx.key)}" ${idx.key===indexKey?'selected':''}>${e(idx.name)}</option>`).join('')}</select></label></div>
    <div class="chart-tabs">${[['minute','分时'],['day','日K'],['week','周K'],['month','月K']].map(([id,label])=>`<button class="btn mini ${id===indexPeriod?'primary':'subtle'}" data-action="index-period" data-period="${id}">${label}</button>`).join('')}</div>
    <div class="chart-legend">${data?`${e(data.source)} · ${bars.length}个真实数据点 · ${e(data.adjustment||'原始指数数据')}`:'正在获取指数图表'}</div>
    <div class="chart-canvas">${data?chartSvg(bars,indexPeriod,indexPrev):'<div class="chart-empty">指数图表暂无有效数据，点击“刷新市场”重试。</div>'}</div>
  </section>
  <div class="index-grid" aria-label="主要指数报价">${indexCards}</div>
  <section class="panel market-breadth-box">
    <div class="panel-head"><div><h2>市场温度</h2><p>全市场涨跌与覆盖</p></div></div>
    <div class="market-kpi"><div><span>排名覆盖量</span><strong>${b.total!=null?num(b.total):'--'}</strong><small>股票统计样本</small></div><div><span>板块统计</span><strong>${b.sectors.length||'--'}</strong><small>前列板块数</small></div></div>
    <hr class="divider"><h3 class="minor-title">市场涨跌家数</h3>${breadthHtml}
  </section>
 </div>`:`<div class="market-grid bottom">
  <section class="panel"><div class="panel-head"><div><h2>行业涨幅榜</h2><p>按板块涨跌幅排序</p></div></div><div class="sector-list">${industries}</div></section>
  <section class="panel"><div class="panel-head"><div><h2>A股涨幅前列</h2><p>全市场领涨个股</p></div><button class="section-action" data-page="quotes">完整榜单 ↗</button></div>
   <div class="table-wrap"><table class="data-table market-leaders"><thead><tr><th>#</th><th>股票</th><th>涨跌幅</th><th>成交额</th></tr></thead><tbody>${leaders}</tbody></table></div>
  </section>
 </div>`}`+`<details class="workspace-notes" data-detail-key="index-method"><summary>数据来源${b.errors.length?'与异常':''}</summary><p>${e(sub)}</p>${b.errors.length?`<p>${e(b.errors.join('；'))}</p>`:''}</details>`;
}

function renderRankingRows(){
 const word=ranked.search.trim().toLowerCase();
 const matches=ranked.rows.filter(row=>!word||row.code.includes(word)||row.name.toLowerCase().includes(word));
 if(!matches.length){
  const exact=/^[036]\d{5}$/.test(word);
  return `<tr><td colspan="7" class="empty">${ranked.loading?'正在加载行情':'当前已加载榜单没有匹配项'}${exact?`<button class="btn mini subtle" data-action="open-external-chart" data-code="${e(word)}">按代码 ${e(word)} 查看图表</button>`:''}</td></tr>`;
 }
 return matches.map((x,i)=>{
  const prev=x.prevClose?x.prevClose.toFixed(2):'--';
  return `<tr><td>${i+1}</td>
   <td><button class="rank-stock" data-action="open-external-chart" data-code="${e(x.code)}">${e(x.name)}<small>${e(x.code)} · ${e(x.exchange)}</small></button></td>
   <td class="quote-price">${x.price.toFixed(2)}</td>
   <td class="${cls(x.pct)}"><strong>${signed(x.pct)}</strong></td>
   <td>${amountShort(x.turnover)}</td><td>${x.volume!=null?amountShort(x.volume)+'手':'--'}</td>
   <td><button class="btn mini subtle" data-action="open-external-chart" data-code="${e(x.code)}">走势图</button></td></tr>`;
 }).join('');
}

function renderQuotesCenter(){
 const sort=RANK_MODES[ranked.mode],scope=SCOPES[ranked.scope];
 const source=ranked.updatedAt?'最近接口查询：'+cnTime(ranked.updatedAt)+' · 来源东方财富（行情时点可能不同步）':'行情榜单尚未加载';
 return heading('MARKET / QUOTES','行情中心','沪深A股涨跌幅、成交额与成交量排行；支持市场筛选与榜单内搜索。','<button class="btn primary" data-action="rank-refresh">刷新排行</button><button class="btn subtle" data-page="market">大盘市场 ↗</button>')+
 `<div class="rank-controls"><div class="rank-segment">${Object.entries(RANK_MODES).map(([id,v])=>`<button data-action="rank-mode" data-mode="${id}" class="btn mini ${id===ranked.mode?'primary':'subtle'}">${e(v.label)}</button>`).join('')}</div>
 <div class="rank-scope">${Object.entries(SCOPES).map(([id,v])=>`<button data-action="rank-scope" data-scope="${id}" class="btn mini ${id===ranked.scope?'primary':'subtle'}">${e(v.label)}</button>`).join('')}</div></div>
 <section class="panel"><div class="panel-head rank-summary"><div><h2>${e(scope.label)} · ${e(sort.label)}</h2><p>${e(source)}</p></div>
 <div><span class="count">${ranked.total!=null?'覆盖 '+num(ranked.total)+' 只':'覆盖量待核'}</span> <span class="count" id="rank-filter-count">${ranked.search?'当前榜单内筛选':'已加载 '+ranked.rows.length+' 条'}</span></div></div>
 <div class="rank-search"><input id="rank-search" type="search" value="${e(ranked.search)}" placeholder="在本页榜单筛选股票名称或代码" aria-label="搜索已加载榜单股票" autocomplete="off"/><p class="smallnote">搜索仅在当前已加载的前${ranked.rows.length}条榜单中查找；输入6位A股代码可以单独打开该股票图表。</p></div>
 <div class="table-wrap"><table class="data-table rank-table"><thead><tr><th>#</th><th>证券</th><th>最新价（元）</th><th>涨跌幅</th><th>成交额</th><th>成交量</th><th>操作</th></tr></thead><tbody id="rank-rows">${renderRankingRows()}</tbody></table></div>
 <div class="hint">榜单为第三方接口公开数据，不承诺行情实时性。请求完成时间不等于交易所更新时间。行内股票点击后可查看分时、日K、周K、月K；模拟交易仍仅限原有8只观察股。</div></section>`+
 (ranked.error?`<div class="hint">榜单接口失败：${e(ranked.error)}。页面可能保留上次成功的榜单数据。</div>`:'');
}

function refreshMarket(force=false){
 if(marketBoard.loading)return;
 if(!force&&marketBoard.updatedAt&&Date.now()-marketBoard.updatedAt<35000)return;
 marketBoard.loading=true;
 const requests=[getMarketIndices(),getSectors(),getRankings('gainers','all',{size:30,sinaRelay:Boolean(researchHost)}),getMarketBreadth()];
 return Promise.allSettled(requests).then(async results=>{
  const errors=[];
  if(results[0].status==='fulfilled')marketBoard.indices=results[0].value;else errors.push('指数：'+results[0].reason.message);
  if(results[1].status==='fulfilled')marketBoard.sectors=results[1].value.rows;
  else{
   let rescued=false;
   try{const snap=await getRadarSnapshot();const rows=snap?.feeds?.sectors?.rows;if(rows?.length){marketBoard.sectors=[...rows].sort((a,b)=>b.pct-a.pct);rescued=true;}}catch{}
   if(!rescued)errors.push('行业：'+results[1].reason.message);
  }
  if(results[2].status==='fulfilled'){
   marketBoard.leaders=results[2].value.rows;
   marketBoard.total=results[2].value.total;
   for(const q of marketBoard.leaders)externalStockLookup.set(q.code,q);
  }else errors.push('涨幅榜：'+results[2].reason.message);
  if(results[3].status==='fulfilled')marketBoard.breadth=results[3].value;else marketBoard.breadth=null;
  marketBoard.errors=errors;marketBoard.updatedAt=Date.now();
 }).finally(()=>{marketBoard.loading=false;if(page==='market')render();});
}

function refreshRankings(force=false){
 if(ranked.loading&&!force)return;
 if(!force&&ranked.updatedAt&&Date.now()-ranked.updatedAt<45000)return;
 const seq=++rankFetchSeq;
 ranked.loading=true;const mode=ranked.mode,scope=ranked.scope;
 return getRankings(mode,scope,{size:50,sinaRelay:Boolean(researchHost)}).then(result=>{
  if(seq!==rankFetchSeq||ranked.mode!==mode||ranked.scope!==scope)return;
  ranked.rows=result.rows;ranked.total=result.total;ranked.updatedAt=Date.now();ranked.error='';
  for(const q of result.rows)externalStockLookup.set(q.code,q);
 }).catch(err=>{
  if(seq===rankFetchSeq&&ranked.mode===mode&&ranked.scope===scope){ranked.error=String(err.message);ranked.updatedAt=Date.now();}
 }).finally(()=>{
  if(seq!==rankFetchSeq)return;
  ranked.loading=false;if(page==='quotes')render();
 });
}
function requestIndexChart(force=false){
 const key=indexKey+':'+indexPeriod,previous=indexChartCache.get(key),ttl=indexPeriod==='minute'?45000:1800000;
 if(!force&&previous&&Date.now()-previous.time<ttl)return;
 if(pendingIndexCharts.has(key))return;
 pendingIndexCharts.add(key);
 return getIndexHistory(indexKey,indexPeriod).then(data=>{
  indexChartCache.set(key,{time:Date.now(),data});
 }).catch(err=>{if(key===indexKey+':'+indexPeriod)toast('指数图表：'+String(err.message).slice(0,80));})
 .finally(()=>{pendingIndexCharts.delete(key);if(page==='market'&&key===indexKey+':'+indexPeriod)render();});
}
