import test from 'node:test';
import assert from 'node:assert/strict';
import {marketIdentity,chinaDay,createMarketRecord,recordsAsOf,createResearchStore,createMarketClock,utcTime} from '../data-contract.js';
import {createDataHealth,publicSnapshotBatches,quoteBatch} from '../data-health.js';
const now=Date.parse('2026-12-02T02:00:00Z'),observed=now-1000;
const coverage={accepted:1,received:1,target:1};
const record=(more={})=>createMarketRecord({kind:'quote',source:'腾讯财经',sourceId:'quote:SH:600000',identity:marketIdentity('stock','600000'),observedAt:observed,fetchedAt:now,availableAt:now,quality:'verified',coverage,payload:{price:10},...more});
test('identity, China day and explicit clock do not confuse index with Shenzhen stock',()=>{
 assert.equal(marketIdentity('stock','000001').id,'SZ:000001:stock');
 assert.equal(marketIdentity('index','sh000001').id,'SH:000001:index');
 assert.throws(()=>marketIdentity('stock','600000','SZ'));
 assert.equal(chinaDay(Date.parse('2026-12-01T16:00:00Z')),'2026-12-02');
 const c=createMarketClock(()=>now);assert.equal(c.now(),now);assert.equal(c.tradeDate(),'2026-12-02');
});
test('as-of uses availability, rejects future observations and never assumes timestamp from fetching',()=>{
 const r=record();assert.equal(r.schemaVersion,1);assert.equal(r.tradeDate,'2026-12-02');
 assert.equal(recordsAsOf([r],now-1).length,0);assert.equal(recordsAsOf([r],now).length,1);
 assert.throws(()=>record({observedAt:now+1}));assert.throws(()=>record({availableAt:observed,fetchedAt:now}));
 const unknown=record({observedAt:null,quality:'unknown'});assert.equal(unknown.tradeDate,null);
 assert.equal(recordsAsOf([unknown],now).length,0);
 assert.throws(()=>record({observedAt:'2026-12-02 10:00:00'}));
});
test('research storage is idempotent, isolated, rejects invalid data and does not overwrite conflicts',()=>{
 const data=new Map([['stock-market-paper-mvp-v1','ledger']]),storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};
 const store=createResearchStore({storage});const r=record();
 assert.equal(store.append([r]).added,1);assert.equal(store.append([r]).added,0);
 assert.equal(store.readAsOf(now-1).length,0);assert.equal(store.readAsOf(now).length,1);
 assert.throws(()=>store.append([{...r,payload:{price:11}}]));
 assert.equal(store.readAsOf(now)[0].payload.price,10);assert.equal(data.get('stock-market-paper-mvp-v1'),'ledger');
});
const radar={schema:1,checkedAt:now,feeds:{indices:{source:'腾讯财经',receivedAt:now,marketDate:'2026-12-02',rows:[{key:'sh000001',price:3600,pct:1,time:observed}]},breadth:{source:'腾讯财经',receivedAt:now,marketDate:'2026-12-02',rows:[{up:1000,down:3000,flat:100}]}},hotRank:null,limitUp:null};
test('real-format radar distinguishes observed timestamps and unverified collection time',()=>{
 const batches=publicSnapshotBatches('radar',radar,now);
 const i=batches.find(b=>b.key==='indices'),b=batches.find(b=>b.key==='breadth');
 assert.equal(i.records[0].observedAt,observed);assert.equal(i.records[0].availableAt,now);
 assert.equal(b.records[0].observedAt,null);assert.equal(b.records[0].quality,'unknown');
 assert.equal(b.coverage.target,null);assert.equal(b.coverage.accepted,1);
 assert.throws(()=>publicSnapshotBatches('radar',{...radar,checkedAt:now+1},now));
});
test('health preserves last valid batch and original timestamps when latest acquisition fails',async()=>{
 let t=now;const h=createDataHealth({now:()=>t});
 await h.refresh({load:async key=>{if(key==='radar')return radar;throw Error('offline');}});
 let i=h.status().find(b=>b.key==='indices');assert.equal(i.lastSuccessAt,now);assert.equal(i.status,'snapshot');
 t+=60000;await h.refresh({load:async()=>{throw Error('offline');}});
 i=h.status().find(b=>b.key==='indices');assert.equal(i.lastSuccessAt,now);assert.equal(i.status,'fallback');assert.equal(i.observedAt,observed);
 t+=97*3600000;i=h.status().find(b=>b.key==='indices');assert.equal(i.status,'expired');assert.equal(i.usable,false);
});
test('quote coverage counts requested securities not unrelated or duplicate rows',()=>{
 const b=quoteBatch(['600000','000001'],{quotes:[{code:'600000',price:10,time:observed,source:'腾讯财经'},{code:'600000',price:10,time:observed,source:'腾讯财经'},{code:'600001',price:11,time:observed,source:'腾讯财经'}],errors:['部分源失败']},now);
 assert.equal(b.coverage.target,2);assert.equal(b.coverage.accepted,1);assert.equal(b.records.length,1);
});

test('actual Python ISO microseconds accepted without moving source publication time',()=>{
 const capture='2026-12-02T02:00:00.123456+00:00',at=Date.parse(capture);
 assert.equal(utcTime(capture),at);assert.throws(()=>utcTime('2026-02-30T10:00:00Z'));
 const news={schema:1,source:'东方财富7×24',fetchedAt:capture,state:'fresh',articles:[{id:'123',title:'真实格式测试标题',showTime:'2026-12-02 09:59:00'},{id:'124',title:'未来时间测试标题',showTime:'2026-12-02 10:00:01'}]};
 const v=publicSnapshotBatches('news',news,at)[0];assert.equal(v.coverage.accepted,1);assert.equal(v.coverage.received,2);assert.equal(v.records[0].observedAt,Date.parse('2026-12-02T09:59:00+08:00'));assert.equal(v.records[0].availableAt,at);
});
test('a stale response or same-time conflict cannot overwrite the most recent valid batch',async()=>{
 let t=now;const h=createDataHealth({now:()=>t}),load=raw=>async key=>{if(key==='radar')return raw;throw Error('offline');};
 await h.refresh({load:load(radar)});t+=1000;
 const f=radar.feeds.indices;
 await h.refresh({load:load({...radar,feeds:{...radar.feeds,indices:{...f,rows:[{...f.rows[0],price:1}]}}})});
 assert.equal(h.capture('indices')[0].payload.price,3600);assert.equal(h.status().find(b=>b.key==='indices').status,'fallback');
 await h.refresh({load:load({...radar,feeds:{...radar.feeds,indices:{...f,receivedAt:now-10}}})});
 assert.equal(h.capture('indices')[0].payload.price,3600);assert.equal(h.status().find(b=>b.key==='indices').lastSuccessAt,now);
});
test('community coverage discloses blocked boards and does not treat activity time as publication',()=>{
 const raw={schema:1,fetchedAt:new Date(now).toISOString(),state:'fresh',boards:[{source:'东方财富股吧',code:'600000',status:'ok',count:1},{source:'虎扑',code:'hupu',status:'blocked',error:'robots',count:0}],posts:[{source:'东方财富股吧',id:'123456',code:'600000',title:'测试格式标题',publishedAt:new Date(observed).toISOString()},{source:'虎扑',id:'123456',code:'hupu',title:'测试活动时间',publishedAt:new Date(observed).toISOString()}]};
 const v=publicSnapshotBatches('community',raw,now);assert.equal(v.find(x=>x.key==='community:hupu').error.includes('blocked'),true);
 const c=v.find(x=>x.key==='community');assert.equal(c.records.find(x=>x.source==='虎扑').observedAt,null);assert.equal(recordsAsOf(c.records,now).length,1);
});
test('zero valid limit-up pool is a known empty collection, not missing data',async()=>{
 const h=createDataHealth({now:()=>now});
 const raw={...radar,limitUp:{date:'2026-12-02',dates:['2026-12-02'],receivedAt:now,rows:[],previous:null,broken:[],source:'东方财富涨停池'}};
 await h.refresh({load:async key=>{if(key==='radar')return raw;throw Error('offline');}});
 const row=h.status().find(b=>b.key==='limitUp');assert.equal(row.status,'snapshot');assert.equal(row.coverage.accepted,0);assert.equal(row.lastSuccessAt,now);assert.equal(row.usable,false);
});
