import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeDisclosure,mergeDisclosures,evaluateFundamentals,compileWaveEvidence,manualNote,createNoteStore} from '../fundamental-evidence.js';
import {evidenceFor} from '../dual-strategy.js';
const at=Date.parse('2026-12-02T02:00:00Z'),day='2026-10-30',base={code:'300502',name:'测试证券',id:'1234567890',url:'https://static.cninfo.com.cn/finalpage/2026-10-30/1234567890.PDF',title:'2026年第三季度报告',disclosedDate:day,fetchedAt:at-1000,kind:'report',origin:'reviewed',periodEnd:'2026-09-30',summary:'测试财报事实',metrics:{quarter:{revenue:100,netProfit:20,deductProfit:18,revenueYoY:40,netProfitYoY:30,deductProfitYoY:20},ytd:{revenue:300,netProfit:60,deductProfit:54,revenueYoY:40,netProfitYoY:30,deductProfitYoY:20}}};
const rec=(p={})=>normalizeDisclosure({...base,...p});
const state={state:'ok',checkedAt:at-1000,coverageFrom:day};
test('T1 source date only is not an invented disclosure time; captured availability protects as-of',()=>{
 const r=rec();assert.equal(r.observedAt,null);assert.equal(r.availableAt,at-1000);assert.equal(r.payload.disclosedDate,day);
 assert.equal(evaluateFundamentals([r],at-1001,state).growth.pass,null);
 assert.throws(()=>rec({url:'https://example.org/fake.pdf'}));assert.throws(()=>rec({disclosedDate:'2026-12-03'}));
});
test('positive reviewed quarter and YTD growth is a narrow fact proxy, not surprise, cycle, leader or valuation',()=>{
 const v=evaluateFundamentals([rec()],at,state);
 assert.equal(v.growth.pass,true);
 for(const k of ['surprise','cycle','leader','valuation'])assert.equal(v[k].pass,null);
 const bad=rec({metrics:{...base.metrics,quarter:{...base.metrics.quarter,deductProfitYoY:-2}}});
 assert.equal(evaluateFundamentals([bad],at,state).growth.pass,null,'not an automatic liquidation signal');
});
test('revision, conflicting same-document metrics and expiry fail closed; no historical hindsight',()=>{
 const a=rec(),fix=rec({id:'1234567891',url:'https://static.cninfo.com.cn/finalpage/2026-11-30/1234567891.PDF',title:'2026年三季度报告更正公告',disclosedDate:'2026-11-30',fetchedAt:at,kind:'revision',origin:'collected',metrics:null,summary:'更正待核'});
 assert.equal(evaluateFundamentals([a,fix],at-1,state).growth.pass,true);
 assert.equal(evaluateFundamentals([a,fix],at,state).growth.pass,null);
 const duplicate=rec({metrics:{...base.metrics,quarter:{...base.metrics.quarter,revenue:99}}});
 assert.equal(evaluateFundamentals(mergeDisclosures([a],[duplicate]),at,state).growth.pass,null);
 assert.equal(evaluateFundamentals([a],at+121*86400000,state).growth.pass,null);
 assert.equal(evaluateFundamentals([a],at,{state:'unavailable',checkedAt:at}).growth.pass,null);
});
test('structured evidence reaches existing wave gate but never grants the other four conditions',()=>{
 const e=compileWaveEvidence({schema:1,records:[rec()],sources:{'300502':state}},{},at);
 const v=evidenceFor(e['300502'],at);assert.equal(v.growth.pass,true);assert.equal(v.valuation.pass,null);assert.equal(v.surprise.pass,null);
 assert.equal(evidenceFor(e['300502'],at+121*86400000).growth.pass,null);
});
test('user notes are local reference only, no automatic gate, no ledger mutation',()=>{
 const data=new Map([['stock-market-paper-mvp-v1','ledger']]),storage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v)};
 const n=manualNote({code:'300502',url:'https://example.com/report',title:'研究观察',summary:'待确认成长',classification:'inference',date:day},at);
 const store=createNoteStore(storage);assert.equal(store.add(n),1);assert.equal(store.add(n),1);
 assert.equal(store.read()[0].payload.classification,'inference');
 assert.equal(evaluateFundamentals([n],at,state).growth.pass,null);
 assert.equal(data.get('stock-market-paper-mvp-v1'),'ledger');
});
