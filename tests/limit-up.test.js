import test from 'node:test';
import assert from 'node:assert/strict';
import {parseLimitPool,ladderStats,getLimitUpLadder,validLadderSnapshot} from '../limit-up.js';
const raw=(pool)=>({data:{tc:pool.length,pool}});
const stock=(c,lbc=1)=>({c,n:c,lbc,zdp:10,fbt:93000,lbt:145959,fund:12000000,zbc:2,hybk:'测试行业'});
test('parses source fields and preserves missing values',()=>{
 const [x]=parseLimitPool(raw([stock('600001',3)]));
 assert.equal(x.streak,3);assert.equal(x.first,'09:30:00');assert.equal(x.last,'14:59:59');assert.equal(x.fund,12000000);assert.equal(x.opens,2);
 assert.deepEqual(parseLimitPool(raw([])),[]);
});
test('rejects partial, duplicate or malformed pools',()=>{
 assert.throws(()=>parseLimitPool({data:{tc:2,pool:[stock('600001')]}}));
 assert.throws(()=>parseLimitPool(raw([stock('600001'),stock('600001')])));
 assert.throws(()=>parseLimitPool(raw([stock('600001',0)])));
});
test('ladder counts, promotion and broken rate use actual pools',()=>{
 const rows=parseLimitPool(raw([stock('600001',3),stock('600002',1),stock('600003',2)]));
 const previous=parseLimitPool(raw([stock('600001',2),stock('600004',2)]));
 const broken=parseLimitPool(raw([stock('600004')]),{broken:true});
 const s=ladderStats(rows,broken,previous);
 assert.deepEqual(s.tiers.map(t=>t.streak),[3,2,1]);assert.equal(s.height,3);assert.equal(s.first,1);assert.equal(s.continuous,2);assert.equal(s.promotionRate,50);assert.equal(s.breakRate,25);assert.equal(s.failed[0].code,'600004');
 assert.equal(ladderStats(rows,null,null).breakRate,null);
});
test('uses verified exchange dates, not weekends, and requested historical dates',async()=>{
 const dates=['2026-11-26','2026-11-27','2026-11-30'];const requested=[];
 const result=await getLimitUpLadder({date:dates[1],now:()=>Date.parse('2026-11-30T09:00:00Z'),dailyLoader:async()=>dates.map(date=>({date})),indexLoader:async()=>[],fetchImpl:async(url)=>{requested.push(new URL(url).searchParams.get('date'));return {ok:true,json:async()=>raw([stock('600001')])};}});
 assert.equal(result.date,dates[1]);assert.equal(result.previousDate,dates[0]);assert.equal(requested.includes('20261127'),true);assert.equal(requested.includes('20261126'),true);assert.equal(validLadderSnapshot(result,result.receivedAt),true);
});
