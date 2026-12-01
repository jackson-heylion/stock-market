import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHotRank,getHotRank,validHotSnapshot} from '../hot-rank.js';
test('popularity rank uses provider rank, not quote change',()=>{
 const rows=parseHotRank({data:[{sc:'SZ000001',rk:2,rc:4},{sc:'SH600000',rk:1,rc:-1},{sc:'SH600000',rk:3},{sc:'garbage',rk:4}]});
 assert.deepEqual(rows.map(x=>[x.code,x.hotRank,x.rankChange]),[['600000',1,-1],['000001',2,4]]);
 assert.throws(()=>parseHotRank({data:[]}));
});
test('quote enrichment joins by code even if quote response order differs',async()=>{
 const r=await getHotRank({now:()=>1000,fetchImpl:async(url,opts)=>{assert.equal(opts.method,'POST');assert.equal(JSON.parse(opts.body).pageSize,100);return {ok:true,json:async()=>({data:[{sc:'SH600000',rk:1},{sc:'SZ000001',rk:2}]})};},quoteLoader:async()=>[{code:'000001',name:'平安银行',price:10,pct:5},{code:'600000',name:'浦发银行',price:11,pct:-3}]});
 assert.deepEqual(r.rows.map(x=>[x.hotRank,x.name,x.pct]),[[1,'浦发银行',-3],[2,'平安银行',5]]);
 assert.equal(validHotSnapshot(r,1000),true);
 assert.equal(validHotSnapshot(r,1000+97*3600000),false);
});
