import test from 'node:test';
import assert from 'node:assert/strict';
import {buildHoldingMonitor,monitorRows} from '../holding-monitor.js';
const now=Date.parse('2026-11-24T10:00:00+08:00'),date='2026-11-24',code='601133';
const old={code,side:'BUY',quantity:100,gross:1000,fee:5,date:'2026-11-23'};
const buy={code,side:'BUY',quantity:100,gross:900,fee:5,date};
const q={code,price:9,prevClose:10,time:now-1000,source:'fixture'};
const a={holdings:[{code,name:'测试股票',quantity:200,totalCost:1910,quote:10,priceDate:'2026-11-23'}],trades:[old,buy],quotes:{[code]:q},cash:8090,initialCash:10000,now};
test('uses actual active holdings, T+1 available and floating loss',()=>{
 const m=buildHoldingMonitor(a),x=m.rows[0];assert.equal(m.rows.length,1);assert.equal(x.available,100);assert.equal(x.frozen,100);assert.equal(x.value,1800);assert.equal(x.unrealized,-110);assert.equal(x.risk,'stop');assert.equal(x.day,-105);assert.ok(Math.abs(x.change+10)<1e-8);
});
test('stale quote displays reference valuation and no unverified daily percentage or risk',()=>{
 const m=buildHoldingMonitor({...a,quotes:{[code]:{...q,time:now-20000}}});const x=m.rows[0];assert.equal(x.fresh,false);assert.equal(x.change,null);assert.equal(x.day,null);assert.equal(x.risk,'quote');assert.equal(m.riskCount,0);
});
test('manual override remains effective until newer quote',()=>{
 const m=buildHoldingMonitor({...a,holdings:[{...a.holdings[0],quote:9.5,priceDate:date,priceSource:'用户手动维护（未经核验）',markedAt:now}]});assert.equal(m.rows[0].price,9.5);assert.equal(m.rows[0].fresh,false);
});
test('empty and closed positions are not displayed; wave is read-only',()=>{
 const sold={code,side:'SELL',quantity:100,gross:1000,fee:5,date};
 const m=buildHoldingMonitor({...a,holdings:[],trades:[old,sold],cash:9990});assert.equal(m.rows.length,0);assert.equal(m.marketValue,0);assert.equal(m.day,-5);
 const w=buildHoldingMonitor({...a,robot:true});assert.equal(w.rows[0].available,null);assert.equal(w.rows[0].frozen,null);
});
test('sort and filters retain nulls last and do not mutate input',()=>{
 const rows=[{code:'a',value:null,risk:'quote',fresh:false,available:0},{code:'b',value:10,risk:'stop',fresh:true,available:100},{code:'c',value:20,risk:'normal',fresh:true,available:0}];
 assert.deepEqual(monitorRows(rows).map(x=>x.code),['c','b','a']);assert.deepEqual(monitorRows(rows,{sort:'value',descending:false}).map(x=>x.code),['b','c','a']);assert.deepEqual(monitorRows(rows,{filter:'risk'}).map(x=>x.code),['b']);assert.deepEqual(monitorRows(rows,{filter:'sellable'}).map(x=>x.code),['b']);assert.deepEqual(monitorRows(rows,{filter:'quote'}).map(x=>x.code),['a']);assert.equal(rows[0].code,'a');
});
