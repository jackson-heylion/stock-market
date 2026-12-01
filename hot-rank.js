import {getWatchQuotes} from './market-center.js';
import {fetchTimeout} from './market.js';
const URL='https://emappdata.eastmoney.com/stockrank/getAllCurrentList';
export function parseHotRank(payload){
 if(!Array.isArray(payload?.data))throw Error('人气榜格式无效');
 const seen=new Set(),ranks=new Set(),rows=[];
 for(const x of payload.data){
  const m=String(x?.sc||'').match(/^(SH|SZ)(\d{6})$/),rank=Number(x?.rk);
  if(!m||!Number.isInteger(rank)||rank<1||rank>100||seen.has(m[2])||ranks.has(rank))continue;
  seen.add(m[2]);ranks.add(rank);
  const delta=x.rc===null||x.rc===undefined||x.rc===''?null:Number(x.rc);
  rows.push({code:m[2],exchange:m[1],hotRank:rank,rankChange:Number.isFinite(delta)?delta:null});
 }
 if(!rows.length)throw Error('人气榜无有效沪深股票');
 return rows.sort((a,b)=>a.hotRank-b.hotRank);
}
export async function getHotRank({fetchImpl=fetch,quoteLoader=getWatchQuotes,now=()=>Date.now()}={}){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6500);let base;
 try{
  const response=await fetchImpl(URL,{method:'POST',mode:'cors',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({appId:'appId01',globalId:'786e4c21-70dc-435a-93bb-38',marketType:'',pageNo:1,pageSize:100}),signal:controller.signal});
  if(!response.ok)throw Error('人气榜 HTTP '+response.status);
  base=parseHotRank(await response.json());
 }finally{clearTimeout(timer);}
 const receivedAt=now();let quotes=[];
 try{quotes=await quoteLoader(base.map(x=>x.code),fetchImpl);}catch{}
 const by=new Map(quotes.map(q=>[q.code,q]));
 return {rows:base.map(x=>({...by.get(x.code),...x,name:by.get(x.code)?.name||x.code})),receivedAt,source:'东方财富股吧人气榜'};
}
export function validHotSnapshot(s,now=Date.now()){
 return Boolean(s&&Number.isFinite(s.receivedAt)&&s.receivedAt<=now&&now-s.receivedAt<=96*3600000&&Array.isArray(s.rows)&&s.rows.length&&s.rows.length<=100&&new Set(s.rows.map(x=>x.code)).size===s.rows.length&&new Set(s.rows.map(x=>x.hotRank)).size===s.rows.length&&s.rows.every(x=>/^\d{6}$/.test(x.code)&&['SH','SZ'].includes(x.exchange)&&typeof x.name==='string'&&Number.isInteger(x.hotRank)&&x.hotRank>=1&&x.hotRank<=100));
}
export async function getHotRankWithFallback(options={}){
 try{return await getHotRank(options);}catch(err){
  try{const s=(await fetchTimeout('./data/radar-market.json?v='+Math.floor(Date.now()/60000),'json',options.fetchImpl||fetch,6500)).hotRank;
   if(validHotSnapshot(s))return {...s,source:'东方财富股吧人气榜 · 同域历史快照',warning:'直连失败，显示历史人气排名，采集时间 '+new Date(s.receivedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})};
  }catch{}
  throw err;
 }
}
