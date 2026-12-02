import {createMarketRecord,validateMarketRecord,marketIdentity,utcTime,chinaDay} from './data-contract.js';
const DAY=86400000,TTL=120*DAY,SCAN_TTL=2*DAY,KEY='stock-market-fundamental-notes-v1';
export const GATES=Object.freeze({growth:'成长',valuation:'估值',surprise:'业绩超预期',cycle:'产业景气 / 周期',leader:'行业龙头',ai:'旧版AI证据'});
const clean=(s,n=240)=>typeof s==='string'&&s.trim()&&s.length<=n?s.trim():(()=>{throw Error('文本缺失或超长');})();
const date=s=>{if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))throw Error('日期无效');utcTime(s+'T00:00:00+08:00');return s;};
const link=s=>{const u=new URL(clean(s,500));if(u.protocol!=='https:'||u.username||u.password||u.port)throw Error('仅接受HTTPS公开来源');return u.href;};
const reportKinds=['report','forecast','order','restructure','policy','price','revision','withdrawal','notice'];
const metricsKeys=['revenue','netProfit','deductProfit','revenueYoY','netProfitYoY','deductProfitYoY'];
function financialMetrics(raw){
 if(raw==null)return null;
 const out={};
 for(const scope of ['quarter','ytd']){
  const s=raw[scope];if(!s||!metricsKeys.every(k=>typeof s[k]==='number'&&Number.isFinite(s[k])))throw Error('财报数值或口径不完整');
  out[scope]=Object.fromEntries(metricsKeys.map(k=>[k,s[k]]));
 }
 return out;
}
export function normalizeDisclosure(raw){
 const identity=marketIdentity('stock',raw.code),url=link(raw.url),u=new URL(url),id=clean(raw.id,50);
 const m=u.pathname.match(/^\/finalpage\/(\d{4}-\d{2}-\d{2})\/(\d{6,20})\.pdf$/i);
 if(u.hostname!=='static.cninfo.com.cn'||!m||m[2]!==id||u.search||u.hash)throw Error('公告原文链接/ID不匹配');
 const disclosedDate=date(raw.disclosedDate);
 if(m[1]!==disclosedDate)throw Error('公告路径日期不一致');
 const fetchedAt=utcTime(raw.fetchedAt),observedAt=raw.publishedAt==null?null:utcTime(raw.publishedAt);
 if(disclosedDate>chinaDay(fetchedAt)||observedAt!==null&&observedAt>fetchedAt)throw Error('公告时间来自未来');
 if(!reportKinds.includes(raw.kind)||!['reviewed','collected'].includes(raw.origin))throw Error('证据分类无效');
 const periodEnd=raw.periodEnd==null?null:date(raw.periodEnd);
 if(periodEnd&&periodEnd>disclosedDate)throw Error('财报期间无效');
 const metrics=financialMetrics(raw.metrics);
 if(metrics&&(raw.kind!=='report'||raw.origin!=='reviewed'||!periodEnd))throw Error('机器采集标题不能冒充已复核财报');
 return createMarketRecord({kind:'disclosure',source:'巨潮资讯网 / 公司公告',sourceId:id,identity,observedAt,fetchedAt,quality:observedAt===null?'unknown':'verified',coverage:{accepted:1,received:1,target:null},payload:{name:clean(raw.name,80),title:clean(raw.title),url,disclosedDate,kind:raw.kind,origin:raw.origin,periodEnd,summary:clean(raw.summary||'公告目录记录，原文待复核',500),metrics,sourceType:'official',classification:'fact',supersedes:Array.isArray(raw.supersedes)?[...new Set(raw.supersedes.map(x=>clean(x,50)))]:[],locator:raw.locator?clean(raw.locator,100):null}});
}
function validRecord(r){
 const x=validateMarketRecord(r);
 if(x.kind!=='disclosure'&&x.kind!=='fundamental-note')throw Error('证据类型错误');
 if(x.kind==='disclosure'){
  const p=x.payload;
  const reconstructed=normalizeDisclosure({code:x.identity?.code,id:x.sourceId,fetchedAt:x.fetchedAt,publishedAt:x.observedAt,...p});
  if(JSON.stringify(reconstructed)!==JSON.stringify(x))throw Error('证据合同内容不一致');
 }
 return x;
}
// Preserve every contradictory capture; deduplicate identical content (and keep first known capture).
export function mergeDisclosures(old=[],incoming=[]){
 const by=new Map();
 for(const r of [...old,...incoming].map(validRecord).sort((a,b)=>a.availableAt-b.availableAt)){
  const k=JSON.stringify([r.identity?.id,r.sourceId,r.kind,r.payload]);
  if(!by.has(k))by.set(k,r);
 }
 return [...by.values()].sort((a,b)=>a.availableAt-b.availableAt||a.sourceId.localeCompare(b.sourceId));
}
const unknown=detail=>({pass:null,detail,source:null,asOf:null});
const dated=(r,now)=>r.availableAt<=now&&r.payload.disclosedDate<=chinaDay(now);
const positive=s=>metricsKeys.every(k=>Number.isFinite(s[k])&&s[k]>0);
function visible(records,now){return records.map(validRecord).filter(r=>r.kind==='disclosure'&&dated(r,now));}
export function evaluateFundamentals(records,now=Date.now(),scan={}){
 const out=Object.fromEntries(Object.keys(GATES).map(k=>[k,unknown(k==='surprise'?'缺少公告前可取得的预期与实际同口径对照':k==='valuation'?'缺少同口径估值、价格时点与可比基准':k==='cycle'?'缺少独立行业供需/价格证据':k==='leader'?'缺少可核验市场份额与行业排名':'缺少有效财报成长证据')]));
 const rows=visible(records,now);
 const reviewed=rows.filter(r=>r.payload.kind==='report'&&r.payload.metrics).sort((a,b)=>b.payload.periodEnd.localeCompare(a.payload.periodEnd)||b.payload.disclosedDate.localeCompare(a.payload.disclosedDate)||b.availableAt-a.availableAt);
 const current=reviewed[0];if(!current)return out;
 const p=current.payload,age=now-utcTime(p.disclosedDate+'T00:00:00+08:00');
 const invalid=reason=>({...out,growth:unknown(reason)});
 if(age>TTL)return invalid('财报披露已超过120日');
 const conflicting=reviewed.some(r=>r!==current&&r.sourceId===current.sourceId&&JSON.stringify(r.payload.metrics)!==JSON.stringify(p.metrics));
 if(conflicting)return invalid('同一原文数值冲突，待重新复核');
 const relevant=rows.filter(r=>r.identity.id===current.identity.id&&r.sourceId!==current.sourceId&&!p.supersedes.includes(r.sourceId)&&r.payload.disclosedDate>=p.disclosedDate);
 const superseded=relevant.some(r=>r.payload.supersedes.includes(current.sourceId)||(['revision','withdrawal'].includes(r.payload.kind)&&(!r.payload.periodEnd||r.payload.periodEnd===p.periodEnd))||r.payload.kind==='report'&&r.payload.periodEnd&&r.payload.periodEnd>=p.periodEnd);
 if(superseded)return invalid('发现更正、撤回或更新财报，旧成长证据暂停');
 if(scan.state!=='ok'||!Number.isFinite(scan.checkedAt)||scan.checkedAt>now||now-scan.checkedAt>SCAN_TTL||typeof scan.coverageFrom!=='string'||scan.coverageFrom>p.disclosedDate)return invalid('公告复查未成功、覆盖不足或超过48小时；保留财报事实但不放行');
 if(!positive(p.metrics.quarter)||!positive(p.metrics.ytd))return invalid('本季和累计收入、归母及扣非利润正值与正同比条件未全部满足；不自动判定基本面转坏');
 out.growth={pass:true,detail:'已复核财报成长代理：本季及累计收入、归母净利、扣非净利均为正且同比正增长；非持续成长保证',source:p.url,asOf:p.disclosedDate,availableAt:current.availableAt};
 return out;
}
export function compileWaveEvidence(snapshot,legacy={},now=Date.now()){
 const out={...legacy};if(snapshot?.schema!==1)throw Error('公告快照版本不支持');
 const all=(snapshot?.records||[]).map(validRecord);
 const groups=new Map();
 for(const r of all){if(r.kind!=='disclosure'||!dated(r,now))continue;const code=r.identity.code;if(!groups.has(code))groups.set(code,[]);groups.get(code).push(r);}
 for(const [code,records] of groups){
  const scan=snapshot.sources?.[code]||{state:snapshot.state,checkedAt:snapshot.checkedAt};
  out[code]={name:records.at(-1).payload.name,structuredEvidence:{records,scan},legacy:legacy[code]||null};
 }
 return out;
}
export function manualNote(raw,now=Date.now()){
 const identity=marketIdentity('stock',raw.code),disclosedDate=date(raw.date),fetchedAt=utcTime(now);
 if(disclosedDate>chinaDay(fetchedAt)||!['fact','inference','rumor'].includes(raw.classification))throw Error('研究日期或分类无效');
 const url=link(raw.url),title=clean(raw.title),summary=clean(raw.summary,500);
 return createMarketRecord({kind:'fundamental-note',source:'用户人工补充',sourceId:JSON.stringify([identity.id,url,title,disclosedDate]).slice(0,500),identity,observedAt:null,fetchedAt,quality:'reference',coverage:{accepted:1,received:1,target:null},payload:{title,url,summary,classification:raw.classification,sourceType:'manual',disclosedDate}});
}
export function createNoteStore(storage){
 const read=()=>{const v=JSON.parse(storage.getItem(KEY)||'{"schema":1,"records":[]}');if(v.schema!==1||!Array.isArray(v.records))throw Error('研究笔记格式异常，保留原内容');return v.records.map(validRecord).filter(r=>r.kind==='fundamental-note');};
 return {read,add(r){const rows=read(),next=mergeDisclosures(rows,[r]);if(r.kind!=='fundamental-note'||next.length>300)throw Error('笔记类型或容量超限');if(next.length!==rows.length)storage.setItem(KEY,JSON.stringify({schema:1,records:next}));return next.length;}};
}
export function combineFundamentalSnapshots(reviewed,notices,initialErrors=[]){
 const rows=[],errors=[...initialErrors];
 for(const x of [reviewed,notices]){
  if(x?.schema!==1||!Array.isArray(x.disclosures)){errors.push('公告快照版本或结构无效');continue;}
  for(const raw of x.disclosures)try{rows.push(normalizeDisclosure(raw));}catch(e){errors.push('无效公告：'+String(e.message||e));}
 }
 const sources={};
 for(const [code,v] of Object.entries(notices?.sources||{})){
  try{
   marketIdentity('stock',code);
   if(!['ok','unavailable','blocked'].includes(v.state))throw Error('来源状态无效');
   const checkedAt=v.checkedAt===null?null:utcTime(v.checkedAt),coverageFrom=v.coverageFrom===null?null:date(v.coverageFrom);
   sources[code]={...v,checkedAt,coverageFrom,lastSuccessAt:v.lastSuccessAt?utcTime(v.lastSuccessAt):null};
  }catch(e){errors.push('公告复查状态无效 '+code);}
 }
 if(errors.length)for(const v of Object.values(sources)){v.state='unavailable';v.error=errors.join('；').slice(0,250);}
 return {schema:1,records:mergeDisclosures([],rows),sources,state:'unavailable',checkedAt:notices?.checkedAt??null,errors};
}
export async function loadFundamentalSnapshot(fetchImpl=fetch){
 const results=await Promise.allSettled(['./data/fundamental-reviewed.json','./data/fundamental-notices.json'].map(async url=>{const r=await fetchImpl(url,{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('HTTP '+r.status);return r.json();}));
 const errors=results.filter(x=>x.status==='rejected').map(x=>String(x.reason?.message||x.reason));
 return combineFundamentalSnapshots(...results.map(x=>x.status==='fulfilled'?x.value:null),errors);
}
