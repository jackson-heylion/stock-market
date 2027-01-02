
import {SCOPES,SORT_COLUMNS,getRankings,getSectors,getWatchQuotes,searchStocks,enrichIntervalReturns} from './market-center.js';
import {getHotRankWithFallback} from './hot-rank.js';
import {SECURITIES} from './seed.js';
import {searchDirectoryStocks} from './stock-directory.js';
import {readPrefs} from './preferences.js';
export const MT_FOLLOW_KEY='stock-market-terminal-follows-v1';
export const MT_RECENT_KEY='stock-market-terminal-recent-v1';
const mt={view:'rank',scope:'all',sectorCode:null,sectorLabel:'',sortKey:'pct',descending:true,
 page:1,size:readPrefs().tablePageSize,rows:[],total:null,search:'',loading:false,error:'',updatedAt:0,sourceLabel:'东财/新浪/腾讯',
 seq:0,knownRows:new Map(),searchTimer:null,searchTruncated:false,searchSource:'',followed:null,recent:null,sectors:[],sectorError:'',loadingSectors:false,lookupCode:null,lookupRows:[]};
export function terminalFmt(value,digits=2){
 if(typeof value!=='number'||!Number.isFinite(value))return '--';
 return value.toFixed(digits);
}

export function terminalSigned(value,digits=2){
 if(typeof value!=='number'||!Number.isFinite(value))return '--';
 return (value>0?'+':'')+value.toFixed(digits);
}

export function terminalPercent(value){return typeof value==='number'&&Number.isFinite(value)?terminalSigned(value)+'%':'--';}

export function terminalUnit(value){
 if(typeof value!=='number'||!Number.isFinite(value)||value<0)return '--';
 if(value>=1e8)return (value/1e8).toFixed(2)+'亿';
 if(value>=1e4)return (value/1e4).toFixed(2)+'万';
 return value.toFixed(0);
}

export function terminalPe(value){
 if(typeof value!=='number'||!Number.isFinite(value))return '--';
 if(value<0)return '亏损';
 return value.toFixed(2);
}

export function terminalEsc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}

export function terminalColor(value){return typeof value==='number'&&Number.isFinite(value)?value>0?'mt-rise':value<0?'mt-fall':'mt-flat':'mt-flat';}

export function terminalMoney(n){return typeof n==='number'&&Number.isFinite(n)?terminalUnit(n):'--';}

export function terminalGetStorage(key,fallback){
 try{const v=JSON.parse(localStorage.getItem(key));return Array.isArray(v)?v:fallback;}catch{return fallback;}
}

export function terminalSave(key,array){try{localStorage.setItem(key,JSON.stringify(array));}catch{/* no persistent storage */}}

export function terminalFollowed(){
 if(!mt.followed)mt.followed=new Set(terminalGetStorage(MT_FOLLOW_KEY,SECURITIES.map(x=>x.code)).filter(c=>/^\d{6}$/.test(String(c))));
 return mt.followed;
}

export function terminalRecent(){
 if(!mt.recent)mt.recent=terminalGetStorage(MT_RECENT_KEY,[]).filter(x=>x&&/^\d{6}$/.test(String(x.code))&&typeof x.name==='string').slice(0,10);
 return mt.recent;
}

export function terminalViewTitle(){
 if(mt.view==='hot')return '热门人气股 TOP100';
 if(mt.view==='follow')return '我的关注';
 if(mt.view==='recent')return '最近访问';
 if(mt.view==='lookup')return '代码查询';
 if(mt.view==='search')return '全市场搜索';
 if(mt.view==='sector')return mt.sectorLabel||'行业板块';
 return mt.scope==='all'?'沪深一览':mt.scope==='sh'?'沪市一览':mt.scope==='sz'?'深市一览':SCOPES[mt.scope]?.label??'沪深一览';
}

export function terminalRowList(){
 const word=mt.search.trim().toLowerCase();
 return mt.rows;
}

export function renderTerminalRows(){
 const rows=terminalRowList();
 if(!rows.length){
  const msg=mt.loading?(mt.view==='search'?'正在检索证券目录…':'正在读取行情…'):mt.error?'行情暂未取得，可以搜索证券或重新刷新。':'没有匹配的证券记录';
  return '<tr><td class="mt-empty" colspan="16">'+terminalEsc(msg)+'</td></tr>';
 }
 const followed=terminalFollowed();
 return rows.map((x,i)=>{
  const isFollowed=followed.has(x.code);
  const position=(mt.page-1)*mt.size+i+1;
  return `<tr class="mt-row">
   <td class="mt-code"><button data-action="mt-chart" data-code="${terminalEsc(x.code)}">${x.exchange==='SH'?'SH':'SZ'}${terminalEsc(x.code)}</button></td>
   <td class="mt-name"><button data-action="mt-chart" data-code="${terminalEsc(x.code)}">${terminalEsc(x.name)}</button>${mt.view==='hot'?'<small>人气第 '+x.hotRank+' 名</small>':''}${Number.isFinite(x.price)?'':'<small>暂无报价</small>'}</td>
   <td class="${terminalColor(x.pct)} mt-number">${terminalFmt(x.price)}</td>
   <td class="${terminalColor(x.change)} mt-number">${terminalSigned(x.change)}</td>
   <td class="${terminalColor(x.pct)} mt-number">${terminalPercent(x.pct)}</td>
   <td class="${terminalColor(x.speed)} mt-number">${terminalPercent(x.speed)}</td>
   <td title="${terminalEsc(x.intervalSource||x.source||'公开行情')}" class="${terminalColor(x.fiveDayPct)} mt-number">${terminalPercent(x.fiveDayPct)}</td>
   <td title="${terminalEsc(x.intervalSource||x.source||'公开行情')}" class="${terminalColor(x.tenDayPct)} mt-number">${terminalPercent(x.tenDayPct)}</td>
   <td class="${terminalColor(x.ytdPct)} mt-number">${terminalPercent(x.ytdPct)}</td>
   <td class="mt-number">${terminalUnit(Number.isFinite(x.volume)?x.volume*100:null)}</td>
   <td class="mt-number">${terminalMoney(x.turnover)}</td>
   <td class="mt-number">${x.turnoverRate===null?'--':terminalPercent(x.turnoverRate)}</td>
   <td class="mt-number">${terminalPe(x.peTtm)}</td>
   <td class="mt-number">${terminalFmt(x.pb)}</td>
   <td class="mt-number">${terminalMoney(x.marketCap)}</td>
   <td class="mt-action"><button aria-label="${isFollowed?'取消关注':'关注'} ${terminalEsc(x.name)}" data-action="mt-follow" data-code="${terminalEsc(x.code)}" class="${isFollowed?'mt-following':'mt-follow'}">${isFollowed?'已关注':'关注'}</button></td>
  </tr>`;
 }).join('');
}

export function renderMarketTerminal(){
 const followed=terminalFollowed(),recent=terminalRecent();
 const header=[
  ['code','股票代码'],['name','股票名称'],['price','当前价'],['change','涨跌额'],['pct','涨跌幅'],['speed','涨速'],
  ['fiveDayPct','5日涨幅'],['tenDayPct','10日涨幅'],['ytdPct','年初至今'],['volume','成交量'],['turnover','成交额'],['turnoverRate','换手率'],
  ['peTtm','市盈率(TTM)'],['pb','市净率'],['marketCap','市值']
 ];
 const sortValue=(name)=>mt.sortKey===name?(mt.descending?' ▼':' ▲'):' ▾';
 const marketSections=[
  ['all','沪深一览'],['sh','沪市一览'],['sz','深市一览'],
  ['main','沪深主板'],['gem','创业板'],['star','科创板']
 ];
 const rankItems=[
  ['pct','涨幅排行'],['speed','涨速排行'],['change','涨跌额排行'],['turnover','成交额排行'],
  ['volume','成交量排行'],['turnoverRate','换手率排行'],['fiveDayPct','5交易日涨幅排行'],['tenDayPct','10交易日涨幅排行'],['ytdPct','年初至今排行'],['marketCap','市值排行']
 ];
 const menus=(items,type)=>items.map(([id,label])=>`<button class="mt-side-item ${type==='scope'&&mt.view==='rank'&&mt.scope===id?'selected':''}${type==='sort'&&mt.view==='rank'&&mt.sortKey===id?' selected':''}" data-action="${type==='scope'?'mt-scope':'mt-sort-menu'}" data-value="${terminalEsc(id)}">${terminalEsc(label)}</button>`).join('');
 const sectors=(mt.sectors||[]).map(s=>`<button class="mt-side-item ${mt.view==='sector'&&mt.sectorCode===s.code?'selected':''}" data-action="mt-sector" data-code="${terminalEsc(s.code)}" data-name="${terminalEsc(s.name)}">${terminalEsc(s.name)}</button>`).join('');
 const recentList=recent.length?recent.map(s=>`<button class="mt-side-item" data-action="mt-chart" data-code="${terminalEsc(s.code)}">${terminalEsc(s.name)} <small>${terminalEsc(s.code)}</small></button>`).join(''):'<p>暂无访问记录</p>';
 const maxPage=mt.total===null?null:Math.max(1,Math.ceil(mt.total/mt.size));
 const updated=mt.updatedAt?new Date(mt.updatedAt).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false,hour:'2-digit',minute:'2-digit'}):'';
 const viewTitle=terminalViewTitle();
 const source=mt.view==='search'?(mt.searchTruncated?'匹配超过 100 项，请缩小关键词':mt.searchSource||'证券目录'):(mt.sourceLabel||'公开行情');
 return `<section class="market-terminal market-board" aria-labelledby="market-board-title">
  <div class="mt-content">
   <div class="mt-toolbar">
    <div class="mt-heading"><h2 id="market-board-title">${terminalEsc(viewTitle)}</h2><span>${mt.view==='rank'?terminalEsc(SORT_COLUMNS[mt.sortKey]?.label||'涨跌幅'):mt.view==='hot'?'东方财富人气排名':'证券报价'}</span></div>
    <div class="mt-utilities">
     <input id="mt-search" type="search" aria-label="搜索证券" value="${terminalEsc(mt.search)}" placeholder="代码、名称或拼音" autocomplete="off"/>
     <button class="mt-lookup" data-action="mt-lookup">搜索</button>
     <button class="mt-refresh" data-action="mt-refresh" ${mt.loading?'disabled':''}>${mt.loading?'更新中…':'刷新行情'}</button>
    </div>
   </div>
   <nav class="mt-filters" aria-label="市场筛选">
    ${menus(marketSections,'scope')}
    <button class="mt-side-item ${mt.view==='follow'?'selected':''}" data-action="mt-view" data-value="follow">自选 (${followed.size})</button>
    <details class="mt-filter-menu" data-detail-key="market-filter-menu">
      <summary>排行和板块</summary>
      <div class="mt-filter-options">
        <div class="mt-filter-group"><strong>排行</strong><div><button class="mt-side-item ${mt.view==='hot'?'selected':''}" data-action="mt-view" data-value="hot">热门人气股</button>${menus(rankItems,'sort')}</div></div>
        <div class="mt-filter-group"><strong>行业板块</strong><div><button class="mt-side-item" data-action="mt-load-sectors">加载行业</button>${sectors}</div>
          ${mt.sectorError?`<p>${terminalEsc(mt.sectorError)}</p>`:''}</div>
      </div>
    </details>
   </nav>
   <div class="mt-table-wrap"><table class="mt-table">
     <thead><tr>${header.map(([key,label])=>`<th aria-sort="${mt.sortKey===key?(mt.descending?'descending':'ascending'):'none'}"><button class="mt-sort ${mt.sortKey===key?'active':''}" data-action="mt-sort" data-value="${key}" title="按${terminalEsc(label)}排序">${terminalEsc(label)}<span aria-hidden="true">${sortValue(key)}</span></button></th>`).join('')}<th>操作</th></tr></thead>
     <tbody id="mt-table-body">${renderTerminalRows()}</tbody>
   </table></div>
   <div class="mt-bottomline">
    <div class="mt-source">${mt.error?'行情源异常 · ':''}${terminalEsc(source)}${updated?' · '+updated:''} · ${mt.rows.length} 条${mt.total===null?'':' / 共 '+mt.total.toLocaleString('zh-CN')+' 条'}</div>
    <div class="mt-pagesize"><span>每页</span>${[30,60,90].map(v=>`<button aria-pressed="${mt.size===v}" data-action="mt-size" data-value="${v}" class="${mt.size===v?'selected':''}">${v}</button>`).join('')}</div>
    <div class="mt-pagination">
      <button data-action="mt-page" data-value="prev" ${mt.page<=1||mt.loading?'disabled':''}>上一页</button>
      <span>${mt.page}${maxPage?' / '+maxPage:''} 页</span>
      <button data-action="mt-page" data-value="next" ${mt.loading||!mt.rows.length||(maxPage!==null&&mt.page>=maxPage)?'disabled':''}>下一页</button>
    </div>
   </div>
   <div class="mt-notes">
    <details class="workspace-notes" data-detail-key="market-recent"><summary>最近访问（${recent.length}）</summary>
     <div class="mt-filter-group"><div><button class="mt-side-item" data-action="mt-view" data-value="recent" ${recent.length?'':'disabled'}>查看最近报价</button>${recentList}<button class="mt-side-item" data-action="mt-clear-recent" ${recent.length?'':'disabled'}>清空最近访问</button></div></div>
    </details>
    <details class="workspace-notes" data-detail-key="market-method"><summary>数据口径${mt.error?'与来源状态':''}</summary>
     ${mt.error?`<p>${terminalEsc(mt.error)}</p>`:''}
     <p>成交量按股，成交额与市值按元。区间榜由数据源排序，普通列表缺少区间涨幅时仅补算当页。搜索以证券目录为准，报价缺失显示 —。</p>
    </details>
   </div>
  </div>
 </section>`;
}

export function terminalLookupCurrent(code){return mt.rows.find(x=>x.code===code)||mt.lookupRows?.find(x=>x.code===code)||null;}

export function terminalVisit(code,name){
 const rec=terminalRecent().filter(x=>x.code!==code);
 rec.unshift({code,name:name||code});
 mt.recent=rec.slice(0,10);terminalSave(MT_RECENT_KEY,mt.recent);
}

export function terminalSetScope(scope){
 if(!Object.hasOwn(SCOPES,scope))return false;
 if(mt.sortKey==='hotRank'){mt.sortKey='pct';mt.descending=true;}
 Object.assign(mt,{view:'rank',scope,sectorCode:null,sectorLabel:'',page:1,rows:[],total:null,updatedAt:0,error:'',search:''});
 return true;
}

export function terminalSetSort(sort){
 if(!Object.hasOwn(SORT_COLUMNS,sort))return false;
 Object.assign(mt,{view:'rank',sortKey:sort,descending:sort==='code'?false:true,page:1,rows:[],total:null,updatedAt:0,error:'',search:''});
 return true;
}

export function refreshTerminal(force=false,rerender=()=>{},sinaRelay=false){
 if(mt.loading&&!force)return;
 if(!force&&mt.updatedAt&&Date.now()-mt.updatedAt<45000)return;
 const seq=++mt.seq;
 mt.loading=true;
 rerender();
 const view=mt.view,scope=mt.scope,sectorCode=mt.sectorCode,sortKey=mt.sortKey,descending=mt.descending,page=mt.page,size=mt.size;
 const codes=view==='follow'?[...terminalFollowed()]:view==='recent'?terminalRecent().map(x=>x.code):view==='lookup'?mt.lookupCode?[mt.lookupCode]:[]:null;
 const request=view==='hot'?getHotRankWithFallback():view==='search'?searchDirectoryStocks(mt.search,{knownRows:[...mt.knownRows.values(),...terminalRecent()]}):codes!==null?codes.length?getWatchQuotes(codes,fetch,{workspace:sinaRelay}):Promise.resolve([]):
 getRankings('gainers',scope,{page,size,sortKey,descending,sectorCode:view==='sector'?sectorCode:null,sinaRelay});
 return Promise.resolve(request).then(result=>{
  if(seq!==mt.seq)return;
  if(view==='hot'){
   const sorted=[...result.rows].sort((a,b)=>{if(sortKey==='hotRank')return a.hotRank-b.hotRank;const x=a[sortKey],y=b[sortKey];if(x==null)return y==null?0:1;if(y==null)return -1;return (typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y),'zh'))*(descending?-1:1);});mt.total=sorted.length;mt.rows=sorted.slice((page-1)*size,page*size);
  }else if(view==='search'){
   const sorted=[...result.rows].sort((a,b)=>{const x=a[sortKey],y=b[sortKey];if(x==null)return y==null?0:1;if(y==null)return -1;return (typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y),'zh'))*(descending?-1:1);});
   mt.total=sorted.length;mt.searchTruncated=result.truncated;mt.searchSource=result.searchSource||'证券检索';mt.rows=sorted.slice((page-1)*size,page*size);
  }else if(codes!==null){
   const byCode=new Map(result.map(x=>[x.code,x]));
   mt.lookupRows=result;
   const savedNames=new Map([...SECURITIES,...terminalRecent(),...mt.knownRows.values()].map(row=>[row.code,row.name]));
   mt.rows=codes.map(code=>byCode.get(code)||(sinaRelay?{
    code,name:savedNames.get(code)||code,exchange:code.startsWith('6')?'SH':'SZ',price:null,
   }:null)).filter(Boolean).sort((a,b)=> {
    const one=a[sortKey],two=b[sortKey];
    return (typeof one==='number'&&typeof two==='number'?(one-two):String(one||'').localeCompare(String(two||'')))*(descending?-1:1);
   });
   mt.total=mt.rows.length;
  }else{
   mt.rows=result.rows;
   mt.total=result.total;
  }
  for(const row of mt.rows)mt.knownRows.set(row.code,row);
  mt.sourceLabel=result.source||(view==='search'?(mt.searchSource||'东财/腾讯'):mt.rows[0]?.source||'东财/新浪/腾讯');
  mt.error=result.warning||(codes?.length&&!result.length?'暂无有效报价，保留证券名称':'');mt.updatedAt=Date.now();
  const visible=mt.rows.slice();
  // Keep globally sorted interval lists in server order; only enrich ordinary visible pages.
  if(!(view==='rank'||view==='sector')||!['fiveDayPct','tenDayPct'].includes(sortKey)){
   void (async()=>{let rows=visible;
    const missing=rows.filter(x=>Number.isFinite(x.price)&&!Number.isFinite(x.quoteTime)&&(!Number.isFinite(x.fiveDayPct)||!Number.isFinite(x.tenDayPct)));
    if(missing.length){try{const batch=await getWatchQuotes(missing.map(x=>x.code),fetch,{workspace:sinaRelay}),by=new Map(batch.map(x=>[x.code,x]));rows=rows.map(x=>{const q=by.get(x.code);return q&&Math.abs(q.price/x.price-1)<=.005?{...x,quoteTime:q.quoteTime,fiveDayPct:x.fiveDayPct??q.fiveDayPct,tenDayPct:x.tenDayPct??q.tenDayPct}:x;});}catch{}}
    if(seq!==mt.seq)return;
    const enriched=await enrichIntervalReturns(rows);if(seq!==mt.seq)return;
    mt.rows=enriched;for(const row of enriched)mt.knownRows.set(row.code,row);rerender();
   })().catch(()=>{});
  }
 }).catch(err=>{
  if(seq===mt.seq){mt.error=String(err.message);mt.updatedAt=Date.now();}
 }).finally(()=>{
  if(seq!==mt.seq)return;
  mt.loading=false;rerender();
 });
}

export async function loadTerminalSectors(rerender=()=>{}){
 if(mt.loadingSectors)return;
 mt.loadingSectors=true;
 try{const result=await getSectors();mt.sectors=result.rows;mt.sectorError='';}
 catch(err){mt.sectorError=String(err.message);}
 finally{mt.loadingSectors=false;rerender();}
}

export function terminalSearchInput(input,rerender=()=>{},immediate=false,sinaRelay=false){
 const value=String(input||'').trim().slice(0,40);
 clearTimeout(mt.searchTimer);mt.seq++;mt.loading=false;
 mt.search=value;mt.page=1;mt.updatedAt=0;mt.rows=[];mt.total=null;mt.error='';
 mt.view=value?'search':'rank';if(mt.sortKey==='hotRank'){mt.sortKey='pct';mt.descending=true;}
 const run=()=>{if(mt.search!==value)return;refreshTerminal(true,rerender,sinaRelay);};
 if(immediate||!value)run();else mt.searchTimer=setTimeout(run,300);
}

export function handleTerminalClick(btn,{rerender=()=>{},openChart=()=>{},notify=()=>{},sinaRelay=false}={}){
 const action=btn.dataset.action,v=btn.dataset.value,code=btn.dataset.code;
 switch(action){
 case'mt-scope':if(!terminalSetScope(v))return;rerender();refreshTerminal(true,rerender,sinaRelay);break;
 case'mt-sort-menu':if(!terminalSetSort(v))return;rerender();refreshTerminal(true,rerender,sinaRelay);break;
 case'mt-sort':{
  if(!Object.hasOwn(SORT_COLUMNS,v))return;
  const reverse=mt.sortKey===v;
  mt.sortKey=v;mt.descending=reverse?!mt.descending:v==='code'?false:true;mt.page=1;mt.updatedAt=0;mt.rows=[];
  rerender();refreshTerminal(true,rerender,sinaRelay);break;
 }
 case'mt-size':{
  const size=Number(v);if(![30,60,90].includes(size))return;
  mt.size=size;mt.page=1;mt.rows=[];mt.updatedAt=0;rerender();refreshTerminal(true,rerender,sinaRelay);break;
 }
 case'mt-page':{
  const next=mt.page+(v==='prev'?-1:v==='next'?1:0);
  const maxPage=mt.total===null?null:Math.max(1,Math.ceil(mt.total/mt.size));
  if(next<1||maxPage!==null&&next>maxPage||next===mt.page)return;
  mt.page=next;mt.rows=[];mt.updatedAt=0;rerender();refreshTerminal(true,rerender,sinaRelay);break;
 }
 case'mt-refresh':refreshTerminal(true,rerender,sinaRelay);break;
 case'mt-follow':{
  if(!/^\d{6}$/.test(code))return;
  const follow=terminalFollowed();
  if(follow.has(code))follow.delete(code);else follow.add(code);
  terminalSave(MT_FOLLOW_KEY,[...follow]);
  if(mt.view==='follow'){mt.updatedAt=0;refreshTerminal(true,rerender,sinaRelay);}else rerender();
  break;
 }
 case'mt-view':{
  if(!['follow','recent','hot'].includes(v))return;
  if(v==='hot'){mt.sortKey='hotRank';mt.descending=false;}else if(mt.sortKey==='hotRank'){mt.sortKey='pct';mt.descending=true;}
  mt.view=v;mt.page=1;mt.rows=[];mt.total=null;mt.search='';mt.updatedAt=0;
  rerender();refreshTerminal(true,rerender,sinaRelay);break;
 }
 case'mt-clear-recent':mt.recent=[];terminalSave(MT_RECENT_KEY,[]);rerender();break;
 case'mt-load-sectors':loadTerminalSectors(rerender);break;
 case'mt-sector':{
  if(!/^(?:BK\d{3,6}|pt\d{6,10})$/.test(code)){notify('无效行业板块代码');return;}
  mt.view='sector';if(mt.sortKey==='hotRank'){mt.sortKey='pct';mt.descending=true;}mt.sectorCode=code;mt.sectorLabel=btn.dataset.name||code;mt.page=1;
  mt.rows=[];mt.total=null;mt.updatedAt=0;mt.search='';
  rerender();refreshTerminal(true,rerender,sinaRelay);break;
 }
 case'mt-chart':{
  if(!/^\d{6}$/.test(code))return;
  const row=terminalLookupCurrent(code),s=SECURITIES.find(x=>x.code===code);
  terminalVisit(code,row?.name||s?.name||code);
  openChart(code,row||s||{code,name:code});break;
 }
 case'mt-lookup':{
  const query=mt.search.trim();if(!query){notify('请输入证券代码、名称或拼音');return;}
  terminalSearchInput(query,rerender,true,sinaRelay);break;
 }
 }
}

export function setTerminalPageSize(size){
 if([30,60,90].includes(size)&&mt.size!==size){mt.size=size;mt.page=1;mt.updatedAt=0;mt.rows=[];}
}

export function clearTerminalRecent(){mt.recent=[];terminalSave(MT_RECENT_KEY,[]);if(mt.view==='recent'){mt.rows=[];mt.total=0;mt.seq++;mt.loading=false;}}
export function clearTerminalFollows(){mt.followed=new Set();terminalSave(MT_FOLLOW_KEY,[]);if(mt.view==='follow'){mt.rows=[];mt.total=0;mt.seq++;mt.loading=false;}}
