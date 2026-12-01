
import {getLiveSectors,getLiveNews,getLiveChanges,getNewsTerms,treemapLayout,newsSentiment,sentimentTerms} from './market-radar.js';
import {getMarketBreadth,getMarketIndices} from './market-center.js';
import {calculateFearGreed} from './fear-greed.js';
import {getCommunity,communityReport} from './community.js';
import {getRadarSnapshot,withRadarFallback,MARKET_KEYS} from './radar-snapshot.js';
import {getMarketStyles,analyzeStyles} from './market-styles.js';
import {sentimentCompass} from './sentiment-compass.js';
import {getLadderWithFallback,ladderStats} from './limit-up.js';
let serverFearGreed=null;
let radarTab='overview',communityTab='compass',communityPage=1;
const radarTabs=[['overview','市场总览'],['styles','赚钱效应'],['ladder','连板梯队'],['sectors','行业热点'],['community','舆情风向'],['news','财经快讯'],['changes','盘口异动']];
const radarNav=(action,items,selected)=>'<nav class="workspace-tabs" aria-label="内容分区">'+items.map(([id,label])=>'<button class="'+(selected===id?'active':'')+'" aria-pressed="'+(selected===id)+'" data-action="'+action+'" data-value="'+id+'">'+label+'</button>').join('')+'</nav>';
const ladder={data:null,date:null,loading:false,error:'',checkedAt:0,filter:'all',seq:0};
const RADAR_CACHE='stock-market-radar-cache-v2';
let cacheLoaded=false;
function restoreRadarCache(){if(cacheLoaded)return;cacheLoaded=true;try{const x=JSON.parse(localStorage.getItem(RADAR_CACHE));for(const key of ['breadth','indices','sectors','news','changes','community']){const f=x?.[key];if(f&&Array.isArray(f.rows)&&Number.isFinite(f.updatedAt)&&f.updatedAt<=Date.now()&&Date.now()-f.updatedAt<96*3600000&&!radarState[key].updatedAt)Object.assign(radarState[key],f,{warning:'浏览器上次成功快照，正在核验',historical:true,checkedAt:0,loading:false,error:''});}}catch{}}
function persistRadarCache(){try{const out={};for(const key of ['breadth','indices','sectors','news','changes','community']){const f=radarState[key];if(f.rows.length&&f.updatedAt)out[key]={rows:f.rows,boards:f.boards,truncated:f.truncated,source:f.source,updatedAt:f.updatedAt,marketDate:f.marketDate,warning:f.warning,historical:true};}localStorage.setItem(RADAR_CACHE,JSON.stringify(out));}catch{}}
export const radarState={
 community:{rows:[],boards:[],updatedAt:0,checkedAt:0,source:'',warning:'',error:'',loading:false},
 communityHours:6,communityTone:'all',communityWord:'',communityBoard:'all',communitySource:'all',
 breadth:{rows:[],updatedAt:0,checkedAt:0,source:'',error:'',loading:false},
 indices:{rows:[],updatedAt:0,checkedAt:0,source:'',error:'',loading:false},
 sectors:{rows:[],updatedAt:0,checkedAt:0,source:'',error:'',loading:false},
 news:{rows:[],updatedAt:0,checkedAt:0,source:'',warning:'',error:'',loading:false},
 changes:{rows:[],updatedAt:0,checkedAt:0,source:'',error:'',loading:false},
 filter:'all',selectedWord:'',newsHours:6,newsTone:'all'
};
export function h(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}

export function radarShort(v){
 if(!Number.isFinite(v))return '--';
 if(v>=1e8)return (v/1e8).toFixed(2)+'亿';
 if(v>=1e4)return (v/1e4).toFixed(1)+'万';
 return v.toFixed(0);
}

export function radarClock(ts){
 if(!Number.isFinite(ts))return '--';
 return new Date(ts).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hour12:false});
}

export function radarSourceStatus(key){
 const s=radarState[key];
 if(s.loading)return '获取中…';
 if(s.error)return (s.updatedAt?'源异常 · 沿用'+radarClock(s.updatedAt)+'成功快照':'源异常 · 无有效快照')+' · '+h(s.error.slice(0,38));
 if(s.updatedAt)return h(s.source||'公开数据')+' · '+(s.marketDate?h(s.marketDate)+' · ':'')+(s.historical?'历史/同域快照 · ':'')+'采集 '+radarClock(s.updatedAt)+(s.warning?' · '+h(s.warning):'');
 if(s.warning)return h(s.warning);
 return '尚未加载';
}

export function heatmapHtml(rows){
 if(!rows.length)return '<div class="radar-empty">板块数据尚未获取，无法生成真实热度图。</div>';
 // Only the largest 16 use treemap rectangles. The full 36-name list below
 // guarantees readable labels without squeezing 3-line text into tiny tiles.
 const selected=rows.slice(0,16),nodes=treemapLayout(selected,100,100);
 const grid='<div class="radar-treemap" role="group" aria-label="前16成交额行业热度图，更多板块见下方完整榜单">'+
  nodes.map(x=>{
   const intensity=Math.min(88,Math.max(20,20+Math.abs(x.pct)*10));
   const up=x.pct>=0,prec=x.pct>0?'+':'';
   const style=`left:${x.x.toFixed(4)}%;top:${x.y.toFixed(4)}%;width:${x.w.toFixed(4)}%;height:${x.h.toFixed(4)}%;--heat-intensity:${intensity.toFixed(1)}%;--heat-active:var(${up?'--radar-up':'--radar-down'});`;
   return `<button class="radar-heat-cell" style="${style}" data-action="radar-sector" data-code="${h(x.code)}" data-name="${h(x.name)}" title="${h(x.name)}：${prec}${x.pct.toFixed(2)}%，成交额${radarShort(x.turnover)}">
      <span class="radar-heat-index">${String(x.index+1).padStart(2,"0")}</span>
      <span class="radar-heat-name">${h(x.name)}</span>
      <strong class="radar-heat-pct">${prec}${x.pct.toFixed(2)}%</strong>
      <small class="radar-heat-turnover">${radarShort(x.turnover)}</small>
   </button>`;
  }).join('')+'</div>';
 const list='<div class="radar-sector-detail"><div class="radar-sector-detail-heading"><strong>板块完整榜单</strong><span>按成交额排序 · '+rows.length+'个板块，全部可读、可点击</span></div><div class="radar-sector-grid">'+
  rows.map((x,i)=>`<button class="radar-sector-item" data-action="radar-sector" data-code="${h(x.code)}" data-name="${h(x.name)}" title="查看${h(x.name)}成分股">
    <small>${String(i+1).padStart(2,'0')}</small><span class="radar-sector-item-name">${h(x.name)}</span>
    <strong class="${x.pct>=0?'radar-gain':'radar-loss'}">${x.pct>0?'+':''}${x.pct.toFixed(2)}%</strong>
    <small class="radar-sector-amount">${radarShort(x.turnover)}</small>
   </button>`).join('')+'</div></div>';
 return grid+list;
}

const TONE_LABELS={positive:'偏正面',negative:'偏负面',mixed:'正负并存',neutral:'无明确方向'};
export function sentimentHtml(report){
 const keys=Object.keys(TONE_LABELS),n=report.total;
 const direction=report.score===null?'方向不足':report.score>=25?'偏正面':report.score<=-25?'偏负面':'方向分歧';
 return '<div class="radar-sentiment"><div class="radar-sentiment-title"><strong>标题情绪：'+direction+'</strong><span>方向指数 '+(report.score??'--')+' / ±100 · '+n+'条去重标题</span></div>'+
 '<div class="radar-sentiment-bar" role="img" aria-label="正面、负面、混合、中性标题比例">'+keys.map(k=>'<span class="tone-'+k+'" style="width:'+(n?report.counts[k]/n*100:0)+'%"></span>').join('')+'</div>'+
 '<div class="radar-tone-filters">'+[['all','全部'],...keys.map(k=>[k,TONE_LABELS[k]])].map(([k,label])=>'<button data-action="radar-news-tone" data-value="'+k+'" class="'+(radarState.newsTone===k?'active':'')+' tone-text-'+k+'">'+label+' '+(k==='all'?n:report.counts[k])+'</button>').join('')+'</div>'+
 '<div class="radar-caveat">仅东方财富已获取标题的词典方向；明确方向覆盖 '+report.coverage+'%。不是全网投资者情绪或涨跌预测，混合/中性不计入方向指数。</div></div>';
}
export function wordCloudHtml(news){
 const report=newsSentiment(news,{hours:radarState.newsHours});
 const terms=sentimentTerms(report,{hours:radarState.newsHours,limit:32});
 if(!terms.length)return '<div class="radar-empty">所选时段没有足够的真实新闻标题，暂不生成词云。</div>';
 const max=Math.max(1,...terms.map(x=>x.count)),min=Math.min(...terms.map(x=>x.count));
 return '<div class="radar-cloud" aria-label="新闻标题词频及方向">'+terms.map(x=>{
   const scale=(x.count-min)/Math.max(1,max-min),size=(15+scale*22).toFixed(1),active=radarState.selectedWord===x.word;
   const c=x.counts;
   return '<button class="radar-word tone-word-'+x.tone+(active?' active':'')+'" data-action="radar-word" data-word="'+h(x.word)+'" style="font-size:'+size+'px" title="正面 '+c.positive+' · 负面 '+c.negative+' · 混合 '+c.mixed+' · 中性 '+c.neutral+'"><span>'+h(x.word)+'</span><small>'+x.count+'</small></button>';
 }).join('')+'</div>';
}
export function newsListHtml(news){
 const report=newsSentiment(news,{hours:radarState.newsHours}),word=radarState.selectedWord;
 const selected=report.rows.filter(x=>(!word||x.title.toUpperCase().includes(word.toUpperCase()))&&(radarState.newsTone==='all'||x.tone===radarState.newsTone));
 if(!selected.length)return '<p class="radar-empty">所选时段/情绪/词语没有匹配的真实新闻。</p>';
 return '<div class="radar-news-list sentiment-news-list workspace-feed">'+selected.slice(0,60).map(x=>{
  const evidence=[...x.positive,...x.negative].map(h).join('、');
  return '<article class="radar-news-line"><time>'+h(x.timeLabel||radarClock(x.time))+'</time><div><span class="radar-tone-label tone-text-'+x.tone+'">'+TONE_LABELS[x.tone]+'</span> <span>'+h(x.title)+'</span>'+(evidence?'<small>识别词：'+evidence+'</small>':'')+'</div></article>';
 }).join('')+'</div>';
}

export function anomaliesHtml(){
 const types=radarState.filter;
 const items=radarState.changes.rows.filter(x=>types==='all'||x.category===types).slice(0,45);
 if(!items.length)return '<div class="radar-empty">当前过滤条件下没有真实异动记录。</div>';
 return `<div class="radar-anomalies workspace-feed"><div class="radar-events-head"><span>时间</span><span>股票</span><span>异动事件</span><span>原始参数</span></div>`+
  items.map(x=>`<div class="radar-event">
    <time>${h(x.time)}</time>
    <button data-action="radar-stock" data-code="${h(x.code)}" data-name="${h(x.name)}" title="打开${h(x.name)}走势图">${h(x.name)}<small>${h(x.code)}</small></button>
    <span class="radar-event-type ${x.category}">${h(x.label)}</span>
    <small class="radar-raw" title="接口原始附加参数（未解释含义）">${h(x.info||'--')}</small>
   </div>`).join('')+'</div>';
}

export function fearGreedHtml(report){
 const {score,label,tone,coverage,factors,marketDate,session}=report;
 const angle=score===null?null:Math.PI*(1-score/100);
 const needle=angle===null?'':('<line x1="160" y1="151" x2="'+(160+110*Math.cos(angle)).toFixed(2)+'" y2="'+(151-110*Math.sin(angle)).toFixed(2)+'" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><circle cx="160" cy="151" r="5" fill="currentColor"/>');
 const arcs=[[0,25,'#16896e'],[25,45,'#6eae93'],[45,56,'#b4a26c'],[56,76,'#e48582'],[76,100,'#d84c62']].map(([a,b,c])=>{
  const point=v=>[160+126*Math.cos(Math.PI*(1-v/100)),151-126*Math.sin(Math.PI*(1-v/100))].map(x=>x.toFixed(2)).join(' ');
  return '<path d="M '+point(a)+' A 126 126 0 0 1 '+point(b)+'" fill="none" stroke="'+c+'" stroke-width="20"/>';
 }).join('');
 return '<section class="panel radar-panel fg-panel"><div class="panel-head"><div><h2>A股恐慌与贪婪指数</h2><p>自研风险偏好代理 · 0–100 · '+h(session)+'</p></div><button class="btn mini subtle" data-action="radar-refresh" data-source="fear-greed">刷新指数</button></div>'+
 '<div class="fg-layout"><div class="fg-meter"><svg viewBox="0 0 320 180" role="img" aria-label="恐慌贪婪指数 '+h(score??'未计算')+'">'+arcs+needle+'<text x="24" y="176" font-size="11" fill="currentColor">0 恐慌</text><text x="296" y="176" font-size="11" text-anchor="end" fill="currentColor">100 贪婪</text><text x="160" y="18" text-anchor="middle" font-size="10" fill="currentColor">50</text></svg>'+
 '<div class="fg-value '+h(tone)+'"><strong>'+(score??'--')+'</strong><span>'+h(label)+'</span></div><small>有效权重 '+coverage+'% · 行情日期 '+h(marketDate||'未核验')+'</small></div>'+
 '<div class="fg-factors">'+factors.map(f=>'<div class="fg-factor"><div><b>'+h(f.label)+'</b><span>权重 '+f.weight+'% · '+(f.score??'缺失')+'</span></div><div class="fg-track"><i style="width:'+(f.score??0)+'%"></i></div><small>'+h(f.detail)+'</small></div>').join('')+'</div></div>'+
 '<p class="radar-caveat">0–24极度恐慌，25–44恐慌，45–55中性，56–75贪婪，76–100极度贪婪。指数动量按±3%映射到0–100；涨跌家数和行业强弱按上涨加半数平盘比例；新闻方向映射到0–100。三项市场因子必须有效，缺少新闻则按85%权重归一。非连续交易时段不生成新的综合指数。东方财富/腾讯公开报价，非CNN官方指数或交易指令。</p></section>';
}

function compassReport(){
 const s=radarState.community;
 return sentimentCompass({rows:s.rows,boards:s.boards,receivedAt:s.updatedAt,historical:s.historical,truncated:s.truncated},{hours:6});
}
function compassHtml(compact=false){
 const m=compassReport(),pct=x=>Number.isFinite(x)?(x>0?'+':'')+Math.round(x)+'%':'--';
 const direction=x=>Number.isFinite(x)?(x>0?'+':'')+Math.round(x):'--';
 const tiles='<div class="radar-summary compass-summary">'+[['社区方向',m.available?m.state:m.score!==null?'历史 · '+m.state:'样本不足'],['方向指数',direction(m.score)],['方向变化',Number.isFinite(m.directionChange)?direction(m.directionChange)+'点':'--'],['讨论量变化',pct(m.attentionChange)],['样本可信度',m.confidence],['近6小时样本',String(m.total)],['有效平台',String(m.sources.filter(x=>x.ok&&x.score!==null).length)]].map(([k,v])=>'<div><span>'+k+'</span><strong>'+h(v)+'</strong></div>').join('')+'</div>';
 const label=m.confidence==='不足'?'等待有效社区样本，策略不使用舆情。':m.state==='跨平台分歧'?'平台方向不一致，观察价格与量能是否确认。':m.state==='偏多'?'关注讨论升温与实际承接是否一致，警惕过热。':m.state==='偏空'?'关注负面讨论与价格是否背离，不直接抄底。':'关注方向变化与个股分化，不用中性分数替代行情。';
 const strategy='<div class="compass-brief"><strong>策略观察</strong><p>'+h(label)+'</p><small>'+h(m.reason)+' · '+(m.asOf?new Date(m.asOf).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'尚无采集时点')+'</small><button class="btn mini subtle" data-page="models">进入策略中心</button></div>';
 if(compact)return '<section class="panel radar-panel"><div class="panel-head"><h2>社区风向</h2><button class="btn mini subtle" data-action="radar-tab" data-value="community">查看专题</button></div>'+tiles+strategy+'</section>';
 const sources='<div class="table-wrap workspace-table"><table class="data-table"><thead><tr><th>平台</th><th>采集覆盖</th><th>近6h样本</th><th>方向指数</th><th>方向覆盖</th><th>讨论量变化</th></tr></thead><tbody>'+m.sources.map(x=>'<tr><td>'+h(x.source)+'</td><td>'+x.ok+'/'+x.boards+'</td><td>'+x.total+'</td><td>'+direction(x.score)+'</td><td>'+Math.round(x.coverage*100)+'%</td><td>'+pct(x.attentionChange)+'</td></tr>').join('')+'</tbody></table></div>';
 const stocks='<div class="table-wrap workspace-table"><table class="data-table"><thead><tr><th>个股讨论区</th><th>帖子样本</th><th>多 / 空</th><th>方向指数</th><th>讨论量变化</th><th>证据</th></tr></thead><tbody>'+m.stocks.slice(0,20).map(x=>'<tr><td><button class="section-action" data-action="radar-stock" data-code="'+h(x.code)+'" data-name="'+h(x.name)+'">'+h(x.name)+'</button><small>'+h(x.code)+'</small></td><td>'+x.total+'</td><td>'+x.counts.positive+' / '+x.counts.negative+'</td><td>'+direction(x.score)+'</td><td>'+pct(x.attentionChange)+'</td><td><button class="btn mini subtle" data-action="radar-compass-stock" data-value="'+h(x.code)+'">原帖</button></td></tr>').join('')+'</tbody></table></div>';
 const topics='<div class="radar-filters">'+(m.topics||[]).map(t=>'<button data-action="radar-compass-topic" data-value="'+h(t.word)+'">'+h(t.word)+' · '+t.count+'</button>').join('')+'</div>';
 return tiles+strategy+'<h3>讨论主题 · 点击查看证据</h3>'+topics+'<h3>平台方向与覆盖</h3>'+sources+'<h3>个股讨论热度 TOP20</h3>'+stocks+'<details><summary>指标口径</summary><p>方向指数按有效平台等权，范围 -100 至 +100；注意力变化比较最近6小时与之前6小时同讨论区样本，采样不等于全站发帖量。活动时间帖不参与发帖量及方向指数。至少10帖且5帖方向明确、覆盖率至少15%才生成平台分数；单股至少8帖及5帖方向明确、覆盖率至少15%。样本截断影响比较窗口时不计算热度或方向变化。样本不足、过期、来源失败不生成新的策略依据。仅为观察线索，不构成买卖信号。</p></details>';
}
export function communityHtml(){
 const s=radarState.community,now=Date.now(),fresh=s.updatedAt&&now-s.updatedAt<=24*3600000&&s.rows.length>0;
 const report=communityReport(fresh?s.rows:[],{now,hours:radarState.communityHours,board:radarState.communityBoard,source:radarState.communitySource});
 const word=radarState.communityWord,tone=radarState.communityTone;
 const rows=report.rows.filter(x=>(tone==='all'||x.tone===tone)&&(!word||x.title.toUpperCase().includes(word.toUpperCase())));
 const maxPage=Math.max(1,Math.ceil(rows.length/30));communityPage=Math.min(Math.max(1,communityPage),maxPage);
 const paging='<div class="workspace-toolbar"><span>'+rows.length+' 条 · '+communityPage+' / '+maxPage+' 页</span><div class="action-row"><button class="btn mini subtle" data-action="radar-community-page" data-value="prev" '+(communityPage<=1?'disabled':'')+'>上一页</button><button class="btn mini subtle" data-action="radar-community-page" data-value="next" '+(communityPage>=maxPage?'disabled':'')+'>下一页</button></div></div>';
 const labels={positive:'偏多',negative:'偏空',mixed:'分歧',neutral:'中性'};
 const controls='<div class="radar-filters">'+[2,6,24].map(n=>'<button data-action="radar-community-hours" data-value="'+n+'" class="'+(radarState.communityHours===n?'active':'')+'">近'+n+'小时</button>').join('')+'</div><div class="radar-filters">'+[['all','全部平台'],['东方财富股吧','东方财富股吧'],['虎扑','虎扑'],['淘股吧','淘股吧']].map(([id,l])=>'<button data-action="radar-community-source" data-value="'+h(id)+'" class="'+(radarState.communitySource===id?'active':'')+'">'+l+'</button>').join('')+'</div>';
 const posts=controls+'<div class="radar-tone-filters">'+[['all','全部'],...Object.entries(labels)].map(([k,l])=>'<button data-action="radar-community-tone" data-value="'+k+'" class="'+(tone===k?'active':'')+'">'+l+' '+(k==='all'?report.total:report.counts[k])+'</button>').join('')+'</div><div class="radar-filters">'+report.terms.slice(0,12).map(t=>'<button data-action="radar-community-word" data-value="'+h(t.word)+'" class="'+(word===t.word?'active':'')+'">'+h(t.word)+' '+t.count+'</button>').join('')+(word?'<button data-action="radar-community-word" data-value="">清除关键词</button>':'')+'</div>'+(radarState.communityBoard!=='all'?'<button class="btn mini subtle" data-action="radar-community-board" data-value="all">清除个股筛选 '+h(radarState.communityBoard)+'</button>':'')+paging+'<div class="radar-news-list workspace-feed">'+(rows.length?rows.slice((communityPage-1)*30,communityPage*30).map(x=>'<article class="radar-news-line"><time>'+h(new Date(x.time).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}))+'</time><div><span class="radar-tone-label tone-text-'+x.tone+'">'+labels[x.tone]+'</span> <a href="'+h(x.url)+'" target="_blank" rel="noopener noreferrer">'+h(x.title)+'</a><small>'+h(x.source)+' · '+h(x.board)+' · '+(x.timeKind==='activity'?'活动时间':'发帖时间')+' · 评论 '+(x.comments??'--')+'</small></div></article>').join(''):'<div class="radar-empty">当前筛选没有真实帖子</div>')+'</div>';
 const health='<div class="table-wrap workspace-table"><table class="data-table"><thead><tr><th>来源 / 讨论区</th><th>采集状态</th><th>帖子数</th><th>原因</th></tr></thead><tbody>'+s.boards.map(b=>'<tr><td>'+h(b.source)+'<small>'+h(b.board)+'</small></td><td>'+h(({ok:'正常',blocked:'规则禁止',unavailable:'不可用'})[b.status]||b.status)+'</td><td>'+h(b.count??'--')+'</td><td>'+h(b.error||'--')+'</td></tr>').join('')+'</tbody></table></div>';
 return '<section class="panel radar-panel"><div class="panel-head"><div><h2>社区舆情风向</h2><p>'+radarSourceStatus('community')+'</p></div><button class="btn mini subtle" data-action="radar-refresh" data-source="community">读取最新快照</button></div>'+radarNav('radar-community-tab',[['compass','风向标'],['posts','原帖与热词'],['health','数据源状态']],communityTab)+(communityTab==='compass'?compassHtml():communityTab==='posts'?posts:health)+'</section>';
}

const FG_KEY='stock-market-fg-last-v1';
function displayedFearGreed(){const current=calculateFearGreed(radarState);if(current.score!==null){try{localStorage.setItem(FG_KEY,JSON.stringify(current));}catch{}return current;}let old=null;try{old=JSON.parse(localStorage.getItem(FG_KEY));}catch{}const valid=[old,serverFearGreed].filter(x=>x?.version===current.version&&Number.isInteger(x.score)&&x.score>=0&&x.score<=100&&Number.isFinite(x.asOf)&&x.asOf<=Date.now()&&Date.now()-x.asOf<=96*3600000&&Array.isArray(x.factors)).sort((a,b)=>b.asOf-a.asOf)[0];return valid?{...valid,session:'历史有效快照 · '+new Date(valid.asOf).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})+' · 非实时'}:current;}
async function refreshLadder({force=false,onUpdate=()=>{}}={}){
 if(!force&&(ladder.loading||Date.now()-ladder.checkedAt<60000))return;
 const seq=++ladder.seq;ladder.loading=true;ladder.error='';onUpdate();
 try{const result=await getLadderWithFallback({date:ladder.date});if(seq!==ladder.seq)return;ladder.data=result;}
 catch(err){if(seq===ladder.seq)ladder.error=String(err.message||err);}
 finally{if(seq===ladder.seq){ladder.loading=false;ladder.checkedAt=Date.now();onUpdate();}}
}
function renderLadder(){
 const d=ladder.data,selected=ladder.date||d?.dates[0],s=d&&ladderStats(d.rows,d.broken,d.previous);
 const pct=n=>Number.isFinite(n)?n.toFixed(2)+'%':'--';
 const stockButton=x=>'<button class="section-action" data-action="radar-stock" data-code="'+h(x.code)+'" data-name="'+h(x.name)+'">'+h(x.name)+'</button><small>'+h(x.code)+'</small>';
 const nav='<button class="btn mini '+(!ladder.date?'primary':'subtle')+'" data-action="radar-ladder-date" data-value="">最新交易日</button>'+((d?.dates||[]).map(v=>'<button class="btn mini '+(ladder.date===v?'primary':'subtle')+'" data-action="radar-ladder-date" data-value="'+h(v)+'">'+h(v.slice(5))+'</button>').join(''));
 const head='<section class="panel radar-panel"><div class="panel-head"><div><h2>连板梯队</h2><p>东方财富涨停池 · '+h(d?.date||'交易日待核验')+'</p></div><button class="btn mini subtle" data-action="radar-refresh" data-source="ladder">刷新梯队</button></div><div class="action-row" style="flex-wrap:wrap">'+nav+'</div>';
 const status='<p class="hint">'+(ladder.loading?'正在获取涨停池…':ladder.error?'数据源异常：'+h(ladder.error):d?h(d.historical?'同域历史快照 · 非实时':'公开行情 · 采集 '+radarClock(d.receivedAt)): '尚未加载')+'</p>';
 if(!s||ladder.date&&d.date!==ladder.date)return head+status+'<div class="radar-empty">暂无所选交易日的有效涨停池</div></section>';
 const summary='<div class="radar-summary">'+[['涨停',s.total+'家'],['首板',s.first+'家'],['连板',s.continuous+'家'],['最高连板',s.height+'板'],['昨日连板晋级',s.prior===null?'--':s.promoted+'/'+s.prior+' · '+pct(s.promotionRate)],['炸板',s.broken===null?'--':s.broken+'家 · '+pct(s.breakRate)]].map(([label,v])=>'<div><span>'+label+'</span><strong>'+v+'</strong></div>').join('')+'</div>';
 const tabs='<div class="radar-filters">'+[['all','全部梯队'],['continuous','仅连板'],['broken','炸板池'],['failed','昨日连板未晋级']].map(([k,v])=>'<button data-action="radar-ladder-filter" data-value="'+k+'" class="'+(ladder.filter===k?'active':'')+'">'+v+'</button>').join('')+'</div>';
 const groups=ladder.filter==='broken'?[{label:'炸板池',stocks:d.broken}]:ladder.filter==='failed'?[{label:'昨日连板未封板',stocks:s.failed}]:s.tiers.filter(t=>ladder.filter!=='continuous'||t.streak>=2).map(t=>({label:t.streak===1?'首板':t.streak+'连板',stocks:t.stocks}));
 const tierChoices=groups.map((g,i)=>'<button class="btn mini '+((ladder.tier||'0')===String(i)?'primary':'subtle')+'" data-action="radar-ladder-tier" data-value="'+i+'">'+h(g.label)+' '+(g.stocks?.length??'--')+'</button>').join('');
 const tier=Number.isInteger(Number(ladder.tier))&&groups[Number(ladder.tier)]?Number(ladder.tier):0;
 const visible=groups.length?[groups[tier]]:[];
 const table=visible.map(g=>'<div style="margin-top:12px"><h3>'+g.label+' · '+(g.stocks===null?'--':g.stocks.length+'家')+'</h3>'+(g.stocks===null?'<p class="hint">数据未取得</p>':!g.stocks.length?'<p class="hint">无记录</p>':'<div class="table-wrap workspace-table"><table class="data-table"><thead><tr><th>证券</th><th>行业</th><th>涨幅</th><th>首封</th><th>末封</th><th>封单金额</th><th>开板次数</th></tr></thead><tbody>'+g.stocks.map(x=>'<tr><td>'+stockButton(x)+'</td><td>'+h(x.industry||'--')+'</td><td class="'+(x.pct>=0?'up':'down')+'">'+pct(x.pct)+'</td><td>'+h(x.first||'--')+'</td><td>'+h(x.last||'--')+'</td><td>'+radarShort(x.fund)+'</td><td>'+h(x.opens??'--')+'</td></tr>').join('')+'</tbody></table></div>')+'</div>').join('');
 return head+status+summary+tabs+'<div class="action-row" style="flex-wrap:wrap">'+tierChoices+'</div>'+(table||'<div class="radar-empty">当前涨停池没有匹配股票</div>')+'<p class="hint">晋级率＝上一交易日连板股中今天连板数增加1的数量／昨日连板股数；炸板率＝炸板池／（涨停池＋炸板池）。盘中随行情变化；昨日未封板列表显示昨日数据。仅限数据源覆盖证券。</p></section>';
}

const styleState={data:null,loading:false,error:'',checkedAt:0,window:5};
async function refreshStyles(force,onUpdate){
 if(styleState.loading||!force&&Date.now()-styleState.checkedAt<120000)return;
 styleState.loading=true;styleState.error='';
 try{styleState.data=await getMarketStyles();}catch(err){styleState.error=String(err.message||err);if(styleState.data)styleState.data={...styleState.data,historical:true};}
 finally{styleState.loading=false;styleState.checkedAt=Date.now();onUpdate();}
}
function styleHtml(compact=false){
 const d=styleState.data,m=d?analyzeStyles(d,{window:styleState.window}):null;
 const p=x=>Number.isFinite(x)?(x>0?'+':'')+x.toFixed(2)+'%':'--',n=x=>Number.isFinite(x)?x:'--';
 const head='<section class="panel radar-panel"><div class="panel-head"><div><h2>近期赚钱效应</h2><p>'+h(d?.date||'交易日待核')+(d?.historical?' · 历史快照':'')+' · '+(d?radarClock(d.receivedAt):'')+'</p></div><button class="btn mini subtle" data-action="'+(compact?'radar-tab':'radar-refresh')+'" '+(compact?'data-value="styles"':'data-source="styles"')+'>'+(compact?'查看专题':'刷新风格')+'</button></div>';
 const nav=compact?'':radarNav('radar-style-window',[[1,'当日'],[5,'近5日'],[10,'近10日']],styleState.window);
 if(!m)return head+nav+'<p class="hint">'+h(styleState.loading?'采集榜单与板块样本…':styleState.error||'暂无有效风格样本')+'</p></section>';
 const forms=m.forms.filter(x=>x.count!==null&&x.count>0).sort((a,b)=>b.count-a.count),themes=m.themes.filter(x=>x.count>0).sort((a,b)=>b.mean-a.mean);
 const summary='<div class="radar-summary">'+[['观察窗口',m.window+'交易日'],['有效强势样本',m.sample+'只'],['形态最多',forms[0]?.label||'待核'],['行业偏好',themes[0]?.label||'待核']].map(([k,v])=>'<div><span>'+k+'</span><strong>'+h(v)+'</strong></div>').join('')+'</div>';
 if(compact)return head+summary+'<p class="hint">同一股票可同时属于多种风格，基于强势样本而非市场整体。</p></section>';
 const evidence=x=>(x.examples||[]).map(a=>'<button class="section-action" data-action="radar-stock" data-code="'+h(a.code)+'" data-name="'+h(a.name)+'">'+h(a.name)+'</button>').join(' · ');
 const table='<div class="table-wrap workspace-table"><table class="data-table"><thead><tr><th>交易形态</th><th>样本数量</th><th>强势榜占比</th><th>窗口平均涨幅</th><th>代表个股</th></tr></thead><tbody>'+m.forms.map(x=>'<tr><td>'+h(x.label)+'</td><td>'+n(x.count)+'</td><td>'+p(x.share)+'</td><td>'+p(x.mean)+'</td><td>'+evidence(x)+'</td></tr>').join('')+'</tbody></table></div>';
 const industry='<div class="table-wrap workspace-table"><table class="data-table"><thead><tr><th>产业 / 资产风格</th><th>板块样本</th><th>窗口平均涨幅</th><th>上涨板块比例</th><th>相对样本均值</th></tr></thead><tbody>'+m.themes.map(x=>'<tr><td>'+h(x.label)+'</td><td>'+n(x.count)+'</td><td class="'+(x.mean>0?'up':'down')+'">'+p(x.mean)+'</td><td>'+p(x.positive)+'</td><td>'+p(x.relative)+'</td></tr>').join('')+'</tbody></table></div>';
 const boardTable=(rows,title)=>'<h3>'+title+'</h3><div class="table-wrap workspace-table"><table class="data-table"><thead><tr><th>板块</th><th>当日</th><th>5日</th><th>10日</th><th>上涨 / 下跌</th></tr></thead><tbody>'+(rows.map(x=>'<tr><td>'+h(x.name)+'</td><td>'+p(x.pct)+'</td><td>'+p(x.fiveDayPct)+'</td><td>'+p(x.tenDayPct)+'</td><td>'+n(x.up)+' / '+n(x.down)+'</td></tr>').join('')||'<tr><td colspan="5">缺少有效板块行情</td></tr>')+'</tbody></table></div>';
 return head+nav+summary+'<h3>资金偏好的上涨形态</h3>'+table+'<h3>产业及资产偏好</h3>'+industry+boardTable(m.topConcepts,'热点题材 Top12')+boardTable(m.topIndustries,'领涨行业 Top10')+'<details><summary>数据覆盖与口径</summary><p>'+h(m.warning)+'</p><p>人气榜 '+m.coverage.hot+'只 · 成交额榜 '+m.coverage.turnover+'只 · 行业 '+m.coverage.industries+' · 概念 '+m.coverage.concepts+' · 连板 '+(m.coverage.ladder?'已取得':'待核')+'</p><p>'+h([styleState.error,...(d.errors||[])].filter(Boolean).join('、'))+'</p><p>连板是当前涨停池与区间上涨榜交集；人气抱团是当前人气前30交集；容量是当前成交额前30交集；小市值定义为总市值低于100亿元。主题由真实板块排名和名称匹配获得，非历史资金流向或真实抱团持仓证明。</p></details></section>';
}

export function renderRadar(){
 const sectors=radarState.sectors.rows,news=radarState.news.rows,changes=radarState.changes.rows;
 const positive=sectors.filter(x=>x.pct>0).length,negative=sectors.filter(x=>x.pct<0).length;
 const headline=news[0],strongest=sectors.reduce((v,x)=>!v||x.pct>v.pct?x:v,null);
 const latest=changes[0],selWord=radarState.selectedWord;
 const press=(key,label)=>`<button class="btn mini subtle" data-action="radar-refresh" data-source="${key}">${label}</button>`;
 const stats=`<div class="radar-summary">
  <div><span>板块样本</span><strong>${sectors.length||'--'}</strong><small>展示成交额前36</small></div>
  <div><span>板块涨 / 跌</span><strong class="radar-dual"><span class="up">${sectors.length?positive:'--'}</span> / <span class="down">${sectors.length?negative:'--'}</span></strong><small>仅限图中样本</small></div>
  <div><span>最新快讯</span><strong>${headline?radarClock(headline.time):'--'}</strong><small>${news.length}条真实标题 · 含近期留存</small></div>
  <div><span>异动记录</span><strong>${changes.length||'--'}</strong><small>接口最近一页 · 非全日合计</small></div>
 </div>`;
 const fg=displayedFearGreed(),ld=ladder.data?ladderStats(ladder.data.rows,ladder.data.broken,ladder.data.previous):null;
 const overview=()=>'<div class="radar-summary">'+[['市场风险偏好',fg.score===null?'--':fg.score+' · '+fg.label],['最高连板',ld?ld.height+'板':'--'],['涨停家数',ld?ld.total+'家':'--'],['领涨行业',strongest?strongest.name+' '+strongest.pct.toFixed(2)+'%':'--']].map(([label,value])=>'<div><span>'+label+'</span><strong>'+h(value)+'</strong></div>').join('')+'</div><div class="workspace-overview-grid"><section class="panel radar-panel"><div class="panel-head"><h2>市场重点</h2><button class="btn mini subtle" data-action="radar-tab" data-value="sectors">行业热点</button></div>'+stats+'<div class="compass-brief"><strong>最新快讯</strong><p>'+h(headline?.title||'暂无有效快讯')+'</p><button class="btn mini subtle" data-action="radar-tab" data-value="news">查看快讯</button></div><div class="compass-brief"><strong>连板结构</strong><p>'+h(ld?ld.continuous+'家连板 · '+(ladder.data?.date||''):'暂无可核验涨停池')+'</p><button class="btn mini subtle" data-action="radar-tab" data-value="ladder">查看梯队</button></div></section>'+compassHtml(true)+'</div>'+styleHtml(true)+'<details class="panel" data-detail-key="risk-factors"><summary>风险偏好指数 · 因子明细</summary>'+fearGreedHtml(fg)+'</details>';
 const views={overview,styles:()=>styleHtml(),ladder:()=>renderLadder(),sectors:()=>`  <section class="panel radar-panel">
   <div class="panel-head"><div><h2>行业板块热度图</h2><p>按成交额与涨跌幅呈现行业热度</p></div>
   <div class="radar-panel-actions"><span class="radar-status">${radarSourceStatus('sectors')}</span>${press('sectors','刷新板块')}</div></div>
   <div class="radar-legend"><span class="radar-legend-up">上涨板块 ${sectors.length?positive:'--'}</span><span class="radar-legend-down">下跌板块 ${sectors.length?negative:'--'}</span><span>东方财富行业板块 · 成交额排序</span></div>
   ${heatmapHtml(sectors)}
  </section>
`,community:()=>communityHtml(),news:()=>`    <section class="panel radar-panel">
     <div class="panel-head"><div><h2>财经舆情与词云</h2><p>新闻标题方向、关键词及实际快讯</p></div>
     <div class="radar-panel-actions"><span class="radar-status">${radarSourceStatus('news')}</span>${press('news','刷新快讯')}</div></div>
     <div class="radar-filters">${[2,6,24].map(h=>`<button data-action="radar-news-hours" data-value="${h}" class="${radarState.newsHours===h?'active':''}">近${h}小时</button>`).join('')}</div>
     ${sentimentHtml(newsSentiment(news,{hours:radarState.newsHours}))}
     ${wordCloudHtml(news)}
     <div class="radar-news-head"><strong>最新财经快讯</strong><div>${selWord?`<button class="btn mini subtle" data-action="radar-clear-word">清除“${h(selWord)}”筛选</button>`:''}<a href="https://kuaixun.eastmoney.com/" target="_blank" rel="noopener noreferrer">查看来源 ↗</a></div></div>
     ${newsListHtml(news)}
    </section>
`,changes:()=>`    <section class="panel radar-panel">
     <div class="panel-head"><div><h2>实时盘口异动</h2><p>盘口大单、拉升与跳水事件监控</p></div>
      <div class="radar-panel-actions"><span class="radar-status">${radarSourceStatus('changes')}</span>${press('changes','刷新异动')}</div></div>
      <div class="radar-filters">${[['all','全部'],['up','上涨类'],['down','下跌类'],['flow','大单类']].map(([id,label])=>`<button class="${radarState.filter===id?'active':''}" data-action="radar-filter" data-value="${id}">${label}</button>`).join('')}</div>
      ${anomaliesHtml()}
      <p class="radar-caveat">接口返回最新分笔异动，休市展示当日最后事件。<a href="https://quote.eastmoney.com/changes/" target="_blank" rel="noopener noreferrer">异动来源 ↗</a></p>
    </section>
`};
 const current=views[radarTab]||overview;
 return '<div class="radar-root"><div class="hero"><div><div class="eyebrow">RADAR</div><h1>市场雷达</h1><p class="subheading">总览先看方向，专题查看证据</p></div><div class="action-row"><button class="btn primary" data-action="radar-refresh" data-source="all">刷新数据</button><button class="btn subtle" data-page="quotes">行情中心</button></div></div>'+radarNav('radar-tab',radarTabs,radarTab)+'<div class="workspace-pane">'+(typeof current==='function'?current():current)+'</div></div>';
}

export async function refreshRadar({force=false,source='all',onUpdate=()=>{}}={}){
 restoreRadarCache();
 if(source==='all'||source==='styles')void refreshStyles(force,onUpdate);
 if(source==='styles')return;
 if(source==='all'||source==='ladder')void refreshLadder({force,onUpdate});
 if(source==='ladder')return;
 const config=[
  {key:'breadth',ttl:45000,fn:async()=>{const b=await getMarketBreadth();if(!b)throw Error('涨跌家数不可用');return {rows:[b],source:b.source,receivedAt:Date.now()};}},
  {key:'indices',ttl:45000,fn:async()=>({rows:await getMarketIndices(),source:'腾讯财经主要指数',receivedAt:Date.now()})},
  {key:'sectors',ttl:45000,fn:getLiveSectors},
  {key:'news',ttl:60000,fn:getLiveNews},
  {key:'community',ttl:60000,fn:getCommunity},
  {key:'changes',ttl:15000,fn:getLiveChanges}
 ];
 const now=Date.now();
 const snapshotTask=(source==='all'||source==='fear-greed')?getRadarSnapshot().then(x=>{serverFearGreed=x.lastFearGreed;}).catch(()=>{}):Promise.resolve();
 const tasks=config.filter(c=>source==='all'||source===c.key||source==='fear-greed'&&['breadth','indices','sectors','news'].includes(c.key)).filter(c=>{
  const target=radarState[c.key];return !target.loading&&(force||!(target.checkedAt||target.updatedAt)||now-(target.checkedAt||target.updatedAt)>=c.ttl);
 }).map(async c=>{
  const s=radarState[c.key];s.loading=true;
  try{
   const result=await (MARKET_KEYS.includes(c.key)?withRadarFallback(c.key,c.fn):c.fn());
   if(result.lastFearGreed)serverFearGreed=result.lastFearGreed;
   if(result.rows.length||!s.rows.length){s.rows=result.rows;s.source=result.source;s.updatedAt=result.receivedAt||0;s.marketDate=result.marketDate||null;s.historical=Boolean(result.historical||result.via==='snapshot');}else{s.historical=true;}
   if(c.key==='community'){s.boards=result.boards||[];s.truncated=Boolean(result.truncated);}s.warning=result.warning||'';s.error='';
  }catch(err){s.error=String(err.message||err);s.historical=Boolean(s.rows.length);}
  finally{s.checkedAt=Date.now();s.loading=false;}
 });
 if(!tasks.length)return;
 try{await Promise.allSettled([...tasks,snapshotTask]);}finally{persistRadarCache();onUpdate();}
}

export function handleRadarClick(btn,{onUpdate=()=>{},openStock=()=>{},openSector=()=>{}}={}){
 const action=btn.dataset.action,source=btn.dataset.source;
 if(action==='radar-style-window'&&[1,5,10].includes(Number(btn.dataset.value))){styleState.window=Number(btn.dataset.value);onUpdate();return true;}
 if(action==='radar-tab'&&radarTabs.some(([id])=>id===btn.dataset.value)){radarTab=btn.dataset.value;if(radarTab==='styles')void refreshStyles(false,onUpdate);onUpdate();return true;}
 if(action==='radar-community-page'){communityPage+=btn.dataset.value==='prev'?-1:1;onUpdate();return true;}
 if(action==='radar-compass-stock'&&/^\d{6}$/.test(btn.dataset.value)){radarState.communityBoard=btn.dataset.value;radarState.communityWord='';radarState.communityHours=6;radarState.communitySource='all';radarState.communityTone='all';communityPage=1;communityTab='posts';onUpdate();return true;}
 if(action==='radar-compass-topic'){communityPage=1;radarState.communityWord=String(btn.dataset.value||'');radarState.communityHours=6;radarState.communityBoard='all';radarState.communitySource='all';radarState.communityTone='all';communityTab='posts';onUpdate();return true;}
 if(action==='radar-community-tab'&&['compass','posts','health'].includes(btn.dataset.value)){communityTab=btn.dataset.value;onUpdate();return true;}
 if(action==='radar-ladder-date'){const v=btn.dataset.value||null;if(v&&!ladder.data?.dates.includes(v))return true;ladder.date=v;ladder.tier='0';void refreshLadder({force:true,onUpdate});return true;}
 if(action==='radar-ladder-tier'&&/^\d+$/.test(btn.dataset.value)){ladder.tier=btn.dataset.value;onUpdate();return true;}
 if(action==='radar-ladder-filter'&&['all','continuous','broken','failed'].includes(btn.dataset.value)){ladder.filter=btn.dataset.value;ladder.tier='0';onUpdate();return true;}
 if(action==='radar-refresh'){refreshRadar({force:true,source,onUpdate});return true;}
 if(action==='radar-filter'&&['all','up','down','flow'].includes(btn.dataset.value)){
  radarState.filter=btn.dataset.value;onUpdate();return true;
 }
 if(action==='radar-news-hours'&&[2,6,24].includes(Number(btn.dataset.value))){radarState.newsHours=Number(btn.dataset.value);onUpdate();return true;}
 if(action==='radar-news-tone'&&['all',...Object.keys(TONE_LABELS)].includes(btn.dataset.value)){radarState.newsTone=btn.dataset.value;onUpdate();return true;}
 if(action==='radar-community-source'&&['all','东方财富股吧','虎扑','淘股吧'].includes(btn.dataset.value)){communityPage=1;radarState.communitySource=btn.dataset.value;radarState.communityBoard='all';radarState.communityWord='';onUpdate();return true;}
 if(action==='radar-community-hours'&&[2,6,24].includes(Number(btn.dataset.value))){communityPage=1;radarState.communityHours=Number(btn.dataset.value);onUpdate();return true;}
 if(action==='radar-community-tone'&&['all','positive','negative','mixed','neutral'].includes(btn.dataset.value)){communityPage=1;radarState.communityTone=btn.dataset.value;onUpdate();return true;}
 if(action==='radar-community-word'){const w=String(btn.dataset.value||'');communityPage=1;radarState.communityWord=radarState.communityWord===w?'':w;onUpdate();return true;}
 if(action==='radar-community-board'){const v=String(btn.dataset.value||'all');if(v==='all'||radarState.community.rows.some(x=>x.code===v)){communityPage=1;radarState.communityBoard=v;onUpdate();}return true;}
 if(action==='radar-word'){
  const word=String(btn.dataset.word||'');
  if(!word)return true;
  radarState.selectedWord=radarState.selectedWord===word?'':word;onUpdate();return true;
 }
 if(action==='radar-clear-word'){radarState.selectedWord='';onUpdate();return true;}
 if(action==='radar-stock'&&/^\d{6}$/.test(btn.dataset.code||'')){
  openStock(btn.dataset.code,btn.dataset.name);return true;
 }
 if(action==='radar-sector'&&/^(?:BK\d{3,6}|pt\d{6,10})$/.test(btn.dataset.code||'')){
  openSector(btn.dataset.code,btn.dataset.name);return true;
 }
 return false;
}
