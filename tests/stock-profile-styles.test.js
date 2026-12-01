import test from 'node:test';
import assert from 'node:assert/strict';
import {profileMetrics,parseMembership} from '../stock-profile.js';
import {analyzeStyles,parseStyleBoards} from '../market-styles.js';
const dates=Array.from({length:130},(_,i)=>new Date(Date.UTC(2026,0,1+i)).toISOString().slice(0,10));
const bars=dates.map((date,i)=>({date,close:10+i*.1,open:10+i*.1,high:10+i*.1+.01,low:10+i*.1-.01,volume:100}));
const sample=[{code:'300001',name:'甲',pct:8,fiveDayPct:30,tenDayPct:40,marketCap:60e8},{code:'600001',name:'乙',pct:3,fiveDayPct:20,tenDayPct:25,marketCap:200e8},{code:'600002',name:'丙',pct:-1,fiveDayPct:null,tenDayPct:-3}];
test('profile aligned daily history exposes real intervals and identical strategy factor weights',()=>{
 const p=profileMetrics(bars,bars,null,dates.at(-1),'600001','测试');
 assert.equal(p.aligned,true);assert.equal(p.rs5,0);assert.equal(p.rs60,0);assert.equal(p.short.weights.burst,25);assert.equal(p.wave.weights.trend,45);
 assert.ok(Math.abs(p.returns[5]-(22.9/22.4-1)*100)<1e-8);
 assert.equal(profileMetrics(bars,bars,null,'2026-12-01','600001','测试').aligned,false);
});
test('membership is code keyed and unknown values stay unknown',()=>{
 const p=parseMembership({data:{diff:{0:{f12:'BK1234',f14:'通信',f3:'-',f128:'甲'},1:{f12:'invalid',f14:'错误',f3:1}}}});
 assert.deepEqual(p,[{code:'BK1234',name:'通信',pct:null,leader:'甲'}]);
});
test('style overlap is not exclusive; missing sources never imply zero',()=>{
 const x=analyzeStyles({rankings:{5:sample},hot:[sample[0]],turnover:[sample[0],sample[1]],ladder:{rows:[{code:'300001',streak:2}]},industries:[{name:'通信设备',fiveDayPct:6},{name:'银行',fiveDayPct:-2},{name:'煤炭',fiveDayPct:3}],concepts:[]},{window:5});
 assert.equal(x.sample,2);assert.equal(x.forms.find(s=>s.id==='streak').count,1);assert.equal(x.forms.find(s=>s.id==='cluster').share,50);assert.equal(x.forms.find(s=>s.id==='capacity').count,2);assert.equal(x.themes.find(s=>s.id==='dividend').mean,-2);
 const y=analyzeStyles({rankings:{10:sample}},{window:10});assert.equal(y.forms.find(s=>s.id==='cluster').count,null);assert.equal(y.forms.find(s=>s.id==='streak').count,null);
});
test('board parser retains zero, missing returns and exchange timestamp',()=>{
 const x=parseStyleBoards({data:{diff:[{f12:'BK1234',f14:'煤炭',f3:0,f109:3,f160:'-',f124:1796166000}]}});
 assert.equal(x[0].pct,0);assert.equal(x[0].fiveDayPct,3);assert.equal(x[0].tenDayPct,null);assert.equal(x[0].time,1796166000000);
});
