export const DATA_SCHEMA_VERSION=1;
const STORE_KEY='stock-market-research-records-v1';
const finite=Number.isFinite;
const text=(v,label,max=300)=>{if(typeof v!=='string'||!v.trim()||v.length>max)throw Error(label+'无效');return v;};
export function utcTime(value){
 if(typeof value==='number'&&Number.isSafeInteger(value)&&value>0&&value<=8640000000000000)return value;
 if(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)){
  const [y,m,d]=value.slice(0,10).split('-').map(Number),h=Number(value.slice(11,13)),mi=Number(value.slice(14,16)),s=Number(value.slice(17,19));
  const calendar=new Date(Date.UTC(y,m-1,d));
  const t=Date.parse(value);if(finite(t)&&t>0&&calendar.getUTCFullYear()===y&&calendar.getUTCMonth()===m-1&&calendar.getUTCDate()===d&&h<24&&mi<60&&s<60)return t;
 }
 throw Error('时间必须为UTC毫秒或带时区的ISO时间');
}
export function chinaDay(value){return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(utcTime(value)));}
export function createMarketClock(read=Date.now){const now=()=>utcTime(read());return Object.freeze({now,tradeDate:()=>chinaDay(now())});}
export function marketIdentity(kind,code,exchange){
 if(kind==='index'&&/^(sh|sz)\d{6}$/i.test(code)){const prefix=code.slice(0,2).toUpperCase();if(exchange&&exchange.toUpperCase()!==prefix)throw Error('指数交易所冲突');exchange=prefix;code=code.slice(2);}
 if(kind==='stock'&&/^(?:60|68|00|30)\d{4}$/.test(code)){const expected=code.startsWith('6')?'SH':'SZ';if(exchange&&exchange.toUpperCase()!==expected)throw Error('证券交易所冲突');exchange=expected;}
 if(!['stock','index'].includes(kind)||!/^\d{6}$/.test(code)||!['SH','SZ'].includes(exchange))throw Error('证券身份无效');
 if(kind==='stock'&&!/^(?:60|68|00|30)\d{4}$/.test(code))throw Error('不支持的沪深A股代码');
 return Object.freeze({kind,exchange,code,id:exchange+':'+code+':'+kind});
}
export function normalizeCoverage(value){
 const {accepted,received,target=null}=value||{};
 if(!Number.isInteger(accepted)||accepted<0||!Number.isInteger(received)||received<accepted||target!==null&&(!Number.isInteger(target)||target<accepted))throw Error('覆盖统计无效');
 return {accepted,received,target};
}
function canonical(value){
 if(value===null||typeof value==='string'||typeof value==='boolean')return value;
 if(typeof value==='number'&&finite(value))return value;
 if(Array.isArray(value))return value.map(canonical);
 if(value&&typeof value==='object'&&Object.getPrototypeOf(value)===Object.prototype)return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));
 throw Error('记录必须是有限、可序列化的JSON');
}
export function createMarketRecord(input){
 const {kind,source,sourceId,identity=null,observedAt=null,fetchedAt,availableAt=fetchedAt,quality,coverage,payload}=input;
 const captured=utcTime(fetchedAt),known=utcTime(availableAt),observed=observedAt===null?null:utcTime(observedAt);
 if(observed!==null&&observed>captured||known<captured)throw Error('时间顺序无效：不得提前使用未取得的数据');
 if(!['verified','unknown','reference'].includes(quality)||observed===null&&quality==='verified')throw Error('质量状态与观察时点不一致');
 const who=identity===null?null:marketIdentity(identity.kind,identity.code,identity.exchange);
 const k=text(kind,'记录类型',50),s=text(source,'来源'),id=text(sourceId,'来源ID',500);
 const recordId=JSON.stringify([k,s,id,who?.id??null,captured]);
 return canonical({schemaVersion:DATA_SCHEMA_VERSION,recordId,kind:k,source:s,sourceId:id,identity:who,observedAt:observed,fetchedAt:captured,availableAt:known,tradeDate:observed===null?null:chinaDay(observed),quality,coverage:normalizeCoverage(coverage),payload});
}
export function validateMarketRecord(record){
 if(record?.schemaVersion!==DATA_SCHEMA_VERSION)throw Error('数据合同版本不支持');
 const next=createMarketRecord(record);
 if(JSON.stringify(canonical(record))!==JSON.stringify(next))throw Error('数据合同不一致');
 return next;
}
export function recordsAsOf(records,at,{includeReference=false}={}){
 const cutoff=utcTime(at);
 return records.map(validateMarketRecord).filter(r=>r.availableAt<=cutoff&&r.observedAt!==null&&r.observedAt<=cutoff&&(r.quality==='verified'||includeReference&&r.quality==='reference')).sort((a,b)=>a.availableAt-b.availableAt||a.recordId.localeCompare(b.recordId));
}
// Only research captures use this store. No migration or mutation of trading/preferences keys.
export function createResearchStore({storage=null,maxRecords=1000}={}){
 if(!Number.isInteger(maxRecords)||maxRecords<1)throw Error('容量无效');
 let memory={schemaVersion:DATA_SCHEMA_VERSION,records:[]};
 function read(){
  const raw=storage?.getItem(STORE_KEY),v=raw===null||raw===undefined?memory:JSON.parse(raw);
  if(v.schemaVersion!==DATA_SCHEMA_VERSION||!Array.isArray(v.records))throw Error('研究存储版本无效，原数据保留');
  const records=v.records.map(validateMarketRecord);
  if(new Set(records.map(r=>r.recordId)).size!==records.length)throw Error('研究存储记录重复');
  return records;
 }
 function append(incoming){
  const prior=read(),by=new Map(prior.map(r=>[r.recordId,r]));let added=0;
  for(const r of incoming.map(validateMarketRecord)){
   const old=by.get(r.recordId);
   if(old&&JSON.stringify(old)!==JSON.stringify(r))throw Error('同一采集记录冲突，未覆盖');
   if(!old){by.set(r.recordId,r);added++;}
  }
  if(by.size>maxRecords)throw Error('研究存储达到容量上限，未覆盖原记录');
  if(added){const next={schemaVersion:DATA_SCHEMA_VERSION,records:[...by.values()]};if(storage)storage.setItem(STORE_KEY,JSON.stringify(next));memory=next;}
  return {added,total:by.size};
 }
 return Object.freeze({append,read,readAsOf:(at,options)=>recordsAsOf(read(),at,options)});
}
