import test from 'node:test';
import assert from 'node:assert/strict';
import {sentimentCompass,sentimentAdvice} from '../sentiment-compass.js';
const now=Date.parse('2026-11-30T15:00:00+08:00'),H=3600000;
const rows=(source,code,n,title,h=1)=>Array.from({length:n},(_,i)=>({source,code,board:code==='600000'?'浦发银行':source,title:title+i,time:now-h*H-i*1000,timeKind:'published'}));
const board=(source,code,status='ok')=>({source,code,status});
const make=(rows,boards,extra={})=>({rows,boards,receivedAt:now-1000,historical:false,...extra});
test('platform direction is equal-weighted, disagreement is explicit, not raw volume-weighted',()=>{
 const x=make([...rows('东方财富股吧','600000',60,'看多银行'),...rows('淘股吧','tgb',20,'看空科技')],[board('东方财富股吧','600000'),board('淘股吧','tgb')]);
 const c=sentimentCompass(x,{now});assert.equal(c.score,0);assert.equal(c.state,'跨平台分歧');assert.equal(c.confidence,'较高');assert.equal(c.total,80);assert.equal(c.available,true);
 assert.equal(sentimentAdvice(c,'600000',-2).kind,'divergence');
});
test('same-board equal windows distinguish volume and directional change',()=>{
 const x=make([...rows('东方财富股吧','600000',30,'看多银行'),...rows('东方财富股吧','600000',15,'看空银行',7)],[board('东方财富股吧','600000')]);
 const c=sentimentCompass(x,{now});assert.equal(c.attentionChange,100);assert.equal(c.directionChange,200);assert.equal(c.confidence,'有限');assert.equal(sentimentAdvice(c,'600000',1).kind,'crowding');
 const truncated=sentimentCompass({...x,truncated:true},{now});assert.equal(truncated.attentionChange,null);assert.equal(truncated.directionChange,null);assert.equal(truncated.stocks[0].attentionChange,null);
});
test('blocked boards, activity-only time and duplicates cannot provide strategy evidence',()=>{
 const x=make([...rows('东方财富股吧','600000',20,'看多银行'),...rows('虎扑','hupu',20,'看多科技').map(x=>({...x,timeKind:'activity'})),...rows('淘股吧','tgb',20,'看多芯片')],[board('东方财富股吧','600000','unavailable'),board('虎扑','hupu'),board('淘股吧','tgb','blocked')]);
 const c=sentimentCompass(x,{now});assert.equal(c.total,0);assert.equal(c.score,null);assert.equal(c.available,false);assert.equal(sentimentAdvice(c,'600000',-2),null);
 const duplicate=rows('东方财富股吧','600000',20,'看多银行').map(r=>({...r,title:'看多银行'}));
 assert.equal(sentimentCompass(make(duplicate,[board('东方财富股吧','600000')]),{now}).available,false);
});
test('stale data, insufficient directional coverage and missing quote never imply current price divergence',()=>{
 const x=make(rows('东方财富股吧','600000',20,'看多银行'),[board('东方财富股吧','600000')]);
 assert.equal(sentimentCompass({...x,historical:true},{now}).available,false);
 assert.equal(sentimentCompass({...x,receivedAt:now-25*H},{now}).score,null);
 const c=sentimentCompass(x,{now});assert.equal(sentimentAdvice(c,'600000',null).kind,'observe');
 const low=make([...rows('东方财富股吧','600000',5,'看多银行'),...rows('东方财富股吧','600000',100,'普通讨论')],[board('东方财富股吧','600000')]);
 assert.equal(sentimentCompass(low,{now}).available,false);
});
