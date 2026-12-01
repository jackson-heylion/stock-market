import test from 'node:test';
import assert from 'node:assert/strict';
import {accountHistory,completedThrough,loadAccountHistory} from '../account-history.js';
const dates=['2026-11-19','2026-11-20','2026-11-23'];
const buy={date:dates[0],code:'600000',side:'BUY',quantity:100,gross:1000,fee:5};
const sell={date:dates[2],code:'600000',side:'SELL',quantity:50,gross:600,fee:5};
const a={initialCash:10000,cash:9590,holdings:[{code:'600000',quantity:50}],trades:[buy,sell],calendar:dates,through:dates[2],daily:{'600000':[{date:dates[0],close:10},{date:dates[1],close:11},{date:dates[2],close:12}]}};
test('replays actual cash flows, fees and shares with daily closing prices',()=>{
 const r=accountHistory(a);assert.equal(r.replay,true);assert.deepEqual(r.rows.map(x=>[x.cash,x.marketValue,x.total]),[[8995,1000,9995],[8995,1100,10095],[9590,600,10190]]);
});
test('missing daily quote leaves a gap; no synthetic valuation',()=>{
 const r=accountHistory({...a,daily:{'600000':[a.daily['600000'][0],a.daily['600000'][2]]}});assert.deepEqual(r.missing,[dates[1]]);assert.equal(r.rows.length,2);
});
test('incomplete archived ledger uses only verified snapshots',()=>{
 const r=accountHistory({...a,trades:[sell],snapshots:[{date:dates[0],cash:9000,marketValue:1000,total:10000,missingQuotes:0},{date:dates[1],cash:9000,marketValue:1000,total:10000,missingQuotes:1}]});assert.equal(r.replay,false);assert.equal(r.rows.length,1);
});
test('excludes unfinished Shanghai session and handles date boundary',()=>{
 assert.equal(completedThrough(new Date('2026-12-01T06:59:00Z')),'2026-11-30');assert.equal(completedThrough(new Date('2026-12-01T07:10:00Z')),'2026-12-01');
});
test('uses exchange calendar, not calendar days; handles unavailable source',async()=>{
 const r=await loadAccountHistory(a,async(code)=>{if(code==='sh000001')return dates.map(date=>({date}));throw Error('unavailable');},{now:new Date('2026-11-24T08:00:00Z')});assert.equal(r.failed,true);assert.deepEqual(r.missing,dates);
});
