import {createMarketRecord,marketIdentity,utcTime,chinaDay,normalizeCoverage,recordsAsOf,createMarketClock} from './data-contract.js';
import {fetchTimeout,quoteState} from './market.js';
import {parseRadarSnapshot} from './radar-snapshot.js';
import {parseNewsSnapshot} from './market-radar.js';
import {parseCommunity} from './community.js';
import {validLadderSnapshot} from './limit-up.js';
import {validHotSnapshot} from './hot-rank.js';
const H=3600000;
const KEYS={radar:['indices','breadth','sectors','changes','limitUp','hotRank','marketStyles'],news:['news'],community:['community','community:eastmoney','community:tgb','community:hupu']};
const LABELS={indices:'主要指数',breadth:'全市场涨跌家数',sectors:'行业板块',changes:'盘口异动',limitUp:'涨停/炸板池',hotRank:'股吧人气榜',marketStyles:'赚钱效应样本',news:'财经快讯',community:'社区快照','community:eastmoney':'东方财富股吧','community:tgb':'淘股吧','community:hupu':'虎扑',quotes:'本地关注证券报价'};
const TTL={indices:96*H,breadth:96*H,sectors:96*H,changes:96*H,limitUp:96*H,hotRank:96*H,marketStyles:96*H,news:2*H,community:24*H,'community:eastmoney':24*H,'community:tgb':24*H,'community:hupu':24*H,quotes:15*1000};
const errText=e=>String(e?.message||e||'').slice(0,220);
const safeTime=(x,at)=>{try{const t=utcTime(x);return t<=at?t:null;}catch{return null;}};
const requiredTime=(x,at)=>{const t=safeTime(x,at);if(t===null)throw Error('缺少有效采集时间或快照来自未来');return t;};
const str=(v,fallback)=>typeof v==='string'&&v.trim()?v.slice(0,250):fallback;
function uniqueRows(rows,key){const seen=new Set();return rows.filter(r=>{const k=key(r);if(!k||seen.has(k))return false;seen.add(k);return true;});}
function contractBatch(key,source,fetchedAt,items,{received=items.length,target=null,error='',mode='snapshot',marketDate=null,meta=null,completeEmpty=false}={}){
 const coverage=normalizeCoverage({accepted:items.length,received,target});
 const records=items.map(i=>createMarketRecord({kind:i.kind||key,source:i.source||source,sourceId:i.id,identity:i.identity??null,observedAt:i.time??null,fetchedAt:i.fetchedAt??fetchedAt,quality:i.time==null?'unknown':i.quality||'verified',coverage,payload:i.payload}));
 const times=records.map(r=>r.observedAt).filter(Number.isFinite);
 return {key,label:LABELS[key]||key,source,fetchedAt,observedAt:times.length?Math.max(...times):null,marketDate,coverage,records,error:errText(error),mode,meta,completeEmpty};
}
const blank=(key,error,meta=null)=>({key,label:LABELS[key]||key,source:'未取得',fetchedAt:null,observedAt:null,marketDate:null,coverage:{accepted:0,received:0,target:null},records:[],error:errText(error),mode:'unavailable',meta});
const attempt=(key,fn)=>{try{return fn();}catch(e){return blank(key,e);}};
function identity(kind,code,exchange){try{return marketIdentity(kind,code,exchange);}catch{return null;}}
function rowPayload(row){return JSON.parse(JSON.stringify(row));}
export function publicSnapshotBatches(group,raw,now=Date.now()){
 if(!KEYS[group]||raw?.schema!==1)throw Error('公开快照版本无效');
 if(group==='radar'){
  const checked=requiredTime(raw.checkedAt,now),parsed=parseRadarSnapshot(raw,{now:checked});
  const batches=KEYS.radar.slice(0,4).map(key=>attempt(key,()=>{
   const f=raw.feeds?.[key],valid=parsed.feeds[key];if(!f||!valid?.rows.length)throw Error(f?.error||'缺少有效记录');
   const captured=requiredTime(f.receivedAt,checked),source=str(f.source,LABELS[key]);
   const rows=uniqueRows(valid.rows,r=>key==='indices'?r.key:key==='breadth'?'market':key==='sectors'?r.code:r.id);
   const items=rows.map(r=>({id:key+':'+(r.key||r.id||r.code||'market'),identity:key==='indices'?identity('index',r.key):key==='changes'?identity('stock',r.code,r.market):null,time:key==='indices'?safeTime(r.time,captured):key==='sectors'?safeTime(r.quoteTime,captured):null,payload:rowPayload(r)}));
   return contractBatch(key,source,captured,items,{received:f.rows.length,error:f.error,marketDate:valid.marketDate});
  }));
  batches.push(attempt('limitUp',()=>{
   const v=raw.limitUp;if(!validLadderSnapshot(v,checked))throw Error('涨停池缺失或过期');
   return contractBatch('limitUp',str(v.source,'东方财富涨停池'),requiredTime(v.receivedAt,checked),uniqueRows(v.rows,r=>r.code).map(r=>({id:'limit:'+v.date+':'+r.code,identity:identity('stock',r.code),payload:rowPayload(r)})),{received:v.rows.length,marketDate:v.date,completeEmpty:true,error:v.historical?v.warning||'沿用旧涨停池':''});
  }));
  batches.push(attempt('hotRank',()=>{
   const v=raw.hotRank;if(!validHotSnapshot(v,checked))throw Error('人气榜缺失或过期');
   return contractBatch('hotRank',str(v.source,'东方财富股吧人气榜'),requiredTime(v.receivedAt,checked),v.rows.map(r=>({id:'hot:'+r.code,identity:identity('stock',r.code,r.exchange),payload:rowPayload(r)})),{received:v.rows.length,error:v.warning||''});
  }));
  batches.push(attempt('marketStyles',()=>{
   const v=raw.marketStyles;if(!v||!v.rankings||!Array.isArray(v.industries)||!Array.isArray(v.concepts))throw Error('赚钱效应快照缺失');
   const captured=requiredTime(v.receivedAt,checked);const n=Object.values(v.rankings).reduce((s,a)=>s+(Array.isArray(a)?a.length:0),0);
   if(!n)throw Error('赚钱效应样本为空');
   return contractBatch('marketStyles','东方财富行情/板块与人气样本',captured,[{id:'styles:'+String(v.date||'unknown'),payload:rowPayload(v)}],{marketDate:v.date||null,error:[...(Array.isArray(v.errors)?v.errors:[]),...(v.historical?['沿用历史样本']:[])].join('；'),meta:{sampleRows:n}});
  }));
  return batches;
 }
 if(group==='news'){
  const captured=requiredTime(raw.fetchedAt,now),v=parseNewsSnapshot(raw,{now:captured,maxAgeMs:24*H});
  const items=uniqueRows(v.rows,r=>r.id).filter(r=>safeTime(r.time,captured)!==null).map(r=>({id:'news:'+r.id,source:r.source,time:r.time,payload:rowPayload(r)}));
  if(!items.length)throw Error('没有可核验快讯');
  return [contractBatch('news',str(raw.source,'东方财富7×24'),captured,items,{received:raw.articles.length,error:raw.state==='fresh'?'':'上游快照状态 '+String(raw.state||'未知')})];
 }
 const captured=requiredTime(raw.fetchedAt,now),v=parseCommunity(raw,{now:captured});
 const items=v.rows.filter(r=>safeTime(r.time,captured)!==null).map(r=>({id:'post:'+r.id,source:r.source,time:r.timeKind==='activity'?null:r.time,identity:/^\d{6}$/.test(r.code)?identity('stock',r.code):/^zs(?:sh|sz)\d{6}$/.test(r.code)?identity('index',r.code.slice(2)):null,payload:rowPayload(r)}));
 const meta={boards:v.boards.length,okBoards:v.boards.filter(b=>b.status==='ok').length,truncated:v.truncated};
 const batches=[contractBatch('community',v.source,captured,items,{received:raw.posts.length,error:raw.state!=='fresh'?String(raw.state||'未知'):v.warning,meta})];
 for(const [key,source] of [['community:eastmoney','东方财富股吧'],['community:tgb','淘股吧'],['community:hupu','虎扑']]){
  const boards=v.boards.filter(b=>b.source===source),ok=boards.filter(b=>b.status==='ok').length,subset=items.filter(r=>r.source===source);
  const meta={boards:boards.length,okBoards:ok,truncated:v.truncated};
  const error=boards.filter(b=>b.status!=='ok').map(b=>b.status+':'+(b.error||b.board)).join('；');
  if(!ok){batches.push({...blank(key,error||'无成功采集讨论区',meta),source});continue;}
  batches.push(contractBatch(key,source,captured,subset,{received:raw.posts.filter(p=>(p.source||'东方财富股吧')===source).length,error:raw.state!=='fresh'?String(raw.state||'未知')+'；'+error:error,meta,completeEmpty:true}));
 }
 return batches;
}
export function quoteBatch(symbols,result,now=Date.now()){
 const requested=new Set(symbols.filter(code=>identity('stock',code))),incoming=Array.isArray(result?.quotes)?result.quotes:[],by=new Map();
 for(const q of incoming){
  if(!requested.has(q?.code)||!Number.isFinite(q.price)||q.price<=0)continue;
  const captured=q.receivedAt==null?now:safeTime(q.receivedAt,now);
  if(captured===null)continue;
  const time=safeTime(q.time,captured);
  if(q.time!=null&&time===null)continue;
  const old=by.get(q.code);if(!old||time!==null&&(old.time===null||time>old.time))by.set(q.code,{q,captured,time});
 }
 const items=[...by.values()].map(({q,captured,time})=>({id:'quote:'+q.code,identity:identity('stock',q.code),source:str(q.source,'公开报价'),fetchedAt:captured,time,quality:time!==null&&chinaDay(time)===chinaDay(now)&&quoteState(q,now).fresh?'verified':'reference',payload:{price:q.price,prevClose:Number.isFinite(q.prevClose)?q.prevClose:null}}));
 return contractBatch('quotes',str(result?.source,'公开报价'),now,items,{received:incoming.length,target:requested.size,mode:'live',error:[...(result?.errors||[]),...(items.length<requested.size?['请求 '+requested.size+' 只，接受 '+items.length+' 只']:[]),...(!items.length?['无有效报价']:[])].join('；')});
}
export function createDataHealth({now=Date.now}={}){
 const clock=createMarketClock(now),state=new Map(),attempts=new Map();let pending=null;
 function ingest(b,checked=clock.now()){
  const old=state.get(b.key);
  let error=b.error;
  if(old&&b.fetchedAt!==null&&b.fetchedAt<old.fetchedAt)error='收到较旧快照，保留最近有效版本'+(error?'；'+error:'');
  if(old&&b.fetchedAt===old.fetchedAt&&JSON.stringify(old.records)!==JSON.stringify(b.records))error='同一采集时点内容冲突，保留原版本';
  attempts.set(b.key,{checkedAt:checked,error,meta:b.meta,receivedAt:b.fetchedAt});
  if(b.fetchedAt===null||!b.records.length&&!b.completeEmpty)return;
  if(!old||b.fetchedAt>old.fetchedAt)state.set(b.key,b);
 }
 async function refresh({load=async key=>fetchTimeout('./data/'+({radar:'radar-market',news:'fast-news',community:'community'})[key]+'.json?v='+Math.floor(clock.now()/60000),'json',fetch,6500)}={}){
  if(pending){await pending;return status();}
  pending=Promise.all(Object.keys(KEYS).map(async key=>{
   try{const raw=await load(key),checked=clock.now();for(const b of publicSnapshotBatches(key,raw,checked))ingest(b,checked);}
   catch(err){const checked=clock.now();for(const k of KEYS[key])ingest(blank(k,err),checked);}
  })).finally(()=>{pending=null;});
  await pending;return status();
 }
 function status(){
  const at=clock.now();
  return [...Object.values(KEYS).flat(), 'quotes'].map(key=>{
   const b=state.get(key),a=attempts.get(key);
   if(!b)return {...blank(key,a?.error||'尚未读取',a?.meta),checkedAt:a?.checkedAt??null,lastSuccessAt:null,status:'unavailable',usable:false,verified:0};
   const expired=at-b.fetchedAt>TTL[key]||b.fetchedAt>at;
   const failed=Boolean(a?.error);
   const verified=b.records.filter(r=>r.quality==='verified'&&r.availableAt<=at&&r.observedAt<=at).length;
   const usable=!expired&&!failed&&verified>0;
   return {...b,records:undefined,checkedAt:a?.checkedAt??null,lastSuccessAt:b.fetchedAt,error:a?.error||b.error,status:expired?'expired':failed?(a?.receivedAt===b.fetchedAt&&a?.error===b.error?'partial':'fallback'):b.mode==='live'?'live':'snapshot',usable,verified};
  });
 }
 return Object.freeze({refresh,ingestQuotes:(symbols,result)=>ingest(quoteBatch(symbols,result,clock.now())),status,recordsAsOf:(key,at)=>recordsAsOf(state.get(key)?.records||[],at),capture:key=>JSON.parse(JSON.stringify(state.get(key)?.records||[]))});
}
