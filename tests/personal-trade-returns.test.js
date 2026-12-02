import test from 'node:test';
import assert from 'node:assert/strict';
import {personalTradeMarkers} from '../trade-markers.js';
import {chartSvg} from '../charts.js';
import {periodReturns} from '../account-period-returns.js';
import {accountHistory} from '../account-history.js';
const code='601133',date='2026-11-19';
const buy={code,date,side:'BUY',price:10.01,quantity:100,fee:5,executedAt:'2026-11-19T01:35:23Z'};
const sell={...buy,side:'SELL',price:11,executedAt:'2026-11-19T09:35:40+08:00'};
const minute=[{date:date+' 09:35',price:10,avg:10,volume:100}];
test('minute buy and sell markers use actual execution time and isolate accounts',()=>{
 const a=personalTradeMarkers({code,period:'minute',bars:minute,short:[buy],wave:[sell]});
 assert.equal(a.groups.length,2);assert.equal(a.total,2);
 assert.equal(a.groups[0].date,date+' 09:35');
 assert.equal(personalTradeMarkers({code,period:'minute',bars:minute,short:[buy],wave:[sell],account:'wave'}).groups[0].side,'SELL');
 const svg=chartSvg(minute,'minute',10,[],a.groups);assert.match(svg,/data-side="BUY"/);assert.match(svg,/data-side="SELL"/);assert.match(svg,/10.010/);
 assert.doesNotMatch(chartSvg(minute,'minute',10),/personal-trade-marker/);
});
test('missing execution time or missing minute never uses quote time; day still marks date',()=>{
 const old={...buy,executedAt:undefined,quoteTime:buy.executedAt};
 const wrong={...buy,executedAt:'2026-11-20T01:35:00Z'};
 const a=personalTradeMarkers({code,period:'minute',bars:minute,short:[old,wrong]});
 assert.equal(a.groups.length,0);assert.equal(a.unmatched.length,2);
 const bars=[{date,open:8,close:9,high:9.2,low:7.8,volume:100}];
 const daily=personalTradeMarkers({code,period:'day',bars,short:[old]});
 assert.equal(daily.groups.length,1);assert.match(chartSvg(bars,'day',null,[],daily.groups),/10.010/);
 assert.equal(personalTradeMarkers({code,period:'week',bars,short:[old]}).groups.length,0);
});
test('daily and monthly earnings use actual equity and compound by endpoints',()=>{
 const dates=['2026-11-27','2026-11-30','2026-12-01','2026-12-02'];
 const h={replay:true,inception:dates[0],calendar:dates,rows:dates.map((date,i)=>({date,total:[995,1100,1210,1199][i]}))};
 const p=periodReturns(h,1000);assert.equal(p.daily[0].pnl,-5);assert.equal(p.daily[2].pnl,110);assert.ok(Math.abs(p.daily[2].rate-10)<1e-9);
 assert.equal(p.monthly[0].pnl,100);assert.equal(p.monthly[1].pnl,99);assert.ok(Math.abs(p.monthly[1].rate-9)<1e-9);
 assert.equal(p.monthly[1].partial,true);
});
test('missing adjacent valuation never produces synthetic day return; month uses only exact endpoints',()=>{
 const calendar=['2026-11-27','2026-11-30','2026-12-01','2026-12-02'];
 const h={replay:true,inception:calendar[0],calendar,rows:[{date:calendar[0],total:1000},{date:calendar[2],total:1200},{date:calendar[3],total:1300}]};
 const p=periodReturns(h,1000);assert.equal(p.daily[1].pnl,null);assert.equal(p.daily[2].pnl,null);assert.equal(p.daily[3].pnl,100);assert.equal(p.monthly[0].pnl,null);assert.equal(p.monthly[1].pnl,null);
 assert.equal(periodReturns({...h,replay:false,calendar:[]},1000).daily[0].pnl,null);
});
test('full ledger replay includes execution fees on first day and supplies calendar metadata',()=>{
 const h=accountHistory({initialCash:10000,cash:8995,trades:[{...buy,price:10,gross:1000}],holdings:[{code,quantity:100}],calendar:[date,'2026-11-20'],daily:{[code]:[{date,close:10},{date:'2026-11-20',close:11}]},through:'2026-11-20'});
 assert.equal(h.inception,date);assert.deepEqual(h.calendar,[date,'2026-11-20']);
 const p=periodReturns(h,10000);assert.equal(p.daily[0].pnl,-5);assert.equal(p.daily[1].pnl,100);assert.equal(p.monthly[0].pnl,95);
});
