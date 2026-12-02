import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeIntraday,intradayAdvice,theoreticalLimit} from '../intraday-signals.js';
import {minuteChartSvg} from '../charts.js';
import {parseTrends,parseTencentMinute} from '../market.js';
const day='2026-11-26',base=Date.parse(day+'T09:31:00+08:00');
const fixture=(prices,volumes,average=10)=>prices.map((price,i)=>({date:day+' 09:'+String(31+i).padStart(2,'0'),price,avg:average,volume:volumes[i]}));
const run=(b,opts={})=>analyzeIntraday(b,{code:'002197',name:'证通电子',prevClose:10,now:base+b.length*60000,source:'fixture',...opts});
const pull=fixture([10,10.04,10.09,10.07,10.04,10.03,10.12],[100,100,100,35,30,25,80]);
test('pullback only confirms after subsequent completed breakthrough, prefix stable',()=>{
 const a=run(pull.slice(0,6)),b=run(pull);assert.ok(a.events.some(x=>x.id==='pullback'));assert.ok(!a.events.some(x=>x.id==='recovery'));
 assert.ok(b.events.some(x=>x.id==='recovery'));assert.deepEqual(b.events.filter(x=>x.confirmedAt<=a.asOf),a.events);
 const cutoff=base+6*60000;assert.deepEqual(run(pull,{sampledAt:cutoff}).events,a.events);
 const marker=minuteChartSvg(pull,10,b.events);assert.match(marker,/data-signal="recovery"/);assert.match(marker,/回踩确认/);
});
test('break-volume and reseal price persistence require completed bars and actual volume',()=>{
 const bars=fixture([11,11,11,11,11,10.8,10.6,10.7,10.8,11,11,11],[10,10,10,10,10,50,40,30,20,20,20,20]);
 const v=run(bars);assert.ok(v.events.some(x=>x.id==='breakVolume'));assert.ok(v.events.some(x=>x.id==='reseal'));
 assert.ok(!run(bars.slice(0,-1)).events.some(x=>x.id==='reseal'));
 assert.ok(!run(bars.map(x=>({...x,volumeValid:false}))).events.some(x=>['breakVolume','reseal'].includes(x.id)));
 assert.equal(theoreticalLimit('002197','ST证通',10),null);assert.equal(theoreticalLimit('300502','新易盛',10),12);
});
test('stagnation compares adjacent volume windows and lower high is confirmed after the pivot',()=>{
 const b=fixture([10.3,10.6,10.5,10.4,10.5,10.49,10.48,10.49,10.48,10.49],[10,10,10,10,10,30,30,30,30,30]);
 const v=run(b);assert.ok(v.events.some(x=>x.id==='stagnation'));const lower=v.events.find(x=>x.id==='lowerHigh');assert.equal(lower.date,day+' 09:36');assert.equal(lower.confirmedAt,base+6*60000);
});
test('VWAP reclaim, exhaustion and failed support need causal independent windows',()=>{
 const b=fixture([10.2,10.1,9.9,9.91,9.93,9.95,10.01,10.02,10.03,9.8,9.79,9.78],[100,110,120,60,40,20,30,30,30,200,30,30]);
 const v=run(b);for(const id of ['exhaustion','reclaim','failure'])assert.ok(v.events.some(x=>x.id===id),id);
});
test('missing/duplicate minutes, lunch and unknown volume cannot bridge a pullback',()=>{
 const duplicate=[...pull,pull[4]];assert.ok(!run(duplicate).events.some(x=>x.id==='recovery'));
 const gap=pull.filter((_,i)=>i!==4);assert.ok(!run(gap).events.some(x=>x.id==='recovery'));
 const lunch=pull.map((x,i)=>i>=4?{...x,date:day+' 13:0'+(i-3)}:x);
 assert.ok(!run(lunch,{now:Date.parse(day+'T13:10:00+08:00')}).events.some(x=>x.id==='recovery'));
 const missing=pull.map((x,i)=>i===2?{...x,volumeValid:false}:x);assert.ok(!run(missing).events.some(x=>x.id==='pullback'));
});
test('advice is current, matching security/prev close, bounded by sampled time and fresh quote',()=>{
 const now=base+7*60000,code='002197',name='证通电子',q={code,name,prevClose:10,time:now-1000};
 const data={bars:pull,period:'minute',code,identityVerified:true,sampledAt:now,prevClose:10,source:'fixture'};
 assert.equal(intradayAdvice(data,{code,name,quote:q,now}).id,'recovery');
 assert.equal(intradayAdvice({...data,code:'600000'},{code,name,quote:q,now}),null);
 assert.equal(intradayAdvice({...data,identityVerified:false},{code,name,quote:q,now}),null);
 assert.equal(intradayAdvice(data,{code,name,quote:{...q,time:now-16000},now}),null);
 assert.equal(intradayAdvice(data,{code,name,quote:{...q,time:now+4*60000-1000},now:now+4*60000}),null);
});
test('provider parsers distinguish missing and reset volume from real zero',()=>{
 const em=parseTrends({data:{trends:[day+' 09:31,10,10,10,10,,0,10',day+' 09:32,10,10,10,10,0,0,10']}});
 assert.equal(em[0].volumeValid,false);assert.equal(em[1].volumeValid,true);
 const sym='sz002197',qq=parseTencentMinute({data:{[sym]:{data:{date:'20261126',data:['0931 10 100 100000','0932 10 99 99000','0933 10 110 110000','0934 10','0935 10 120 120000']}}}},sym).bars;
 assert.deepEqual(qq.map(x=>x.volumeValid),[false,false,true,false,false]);
});
