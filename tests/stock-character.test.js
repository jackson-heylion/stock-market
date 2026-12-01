import test from 'node:test';
import assert from 'node:assert/strict';
import {stockCharacter,holdingStrength} from '../stock-character.js';
import {historicalModels} from '../benchmark-research.js';
const sample=(n,step=.01)=>Array.from({length:n},(_,i)=>{const close=10*Math.pow(1+step,i);return {date:new Date(Date.UTC(2024,0,1+i)).toISOString().slice(0,10),close,open:close*.995,high:close*1.001,low:close*.99,volume:1000};});
test('stock character does not treat insufficient evidence as weak',()=>{
 const b=sample(20);assert.equal(stockCharacter(b,b,{code:'600000',cutoff:b.at(-1).date}).score,null);
 const bars=sample(121,.07),bench=sample(121,.001),cutoff=bars.at(-1).date;
 const c=stockCharacter(bars,bench,{code:'600000',cutoff});assert.equal(c.strongDays,120);assert.equal(c.nextSamples,119);assert.ok(c.nextMean>6.9);assert.ok(c.score>=70);
 const star=stockCharacter(bars,bench,{code:'300000',cutoff});assert.equal(star.strongDays,0);assert.equal(star.score,null);
});
test('strength requires independent available evidence and keeps strong structure',()=>{
 const bars=sample(50),price=bars.at(-1).close*1.01,bm=sample(50,.001);
 const strong=holdingStrength({bars,price,m5:price*.99,m10:price*.97,sectorRelative:2,rankFresh:true,draw:-1,day:2,belowOpen:false},{benchmark:bm},0);
 assert.equal(strong.state,'持续强势');
 const weak=holdingStrength({bars:sample(50,-.015),price:5,m5:6,m10:7,sectorRelative:-4,rankFresh:true,draw:-4,day:-3,belowOpen:true},{benchmark:bm},0);
 assert.equal(weak.state,'明显转弱');
 assert.equal(holdingStrength({bars:[],price:1},{},0).state,'证据不足');
});
test('historical scan uses only complete future windows and distinguishes research proxies',()=>{
 const bars=sample(240,.01);for(let i=70;i<bars.length;i+=10)bars[i].volume=3000;
 const result=historicalModels(bars,{code:'600000',cutoff:bars.at(-1).date});
 assert.ok(result.episodes.length>0);assert.ok(result.episodes.every(x=>x.end<=bars.at(-1).date&&x.start<x.end&&x.gain>=({10:25,20:40,60:60,120:100}[x.window])&&x.models.length>0));
 const duplicate=[...bars,bars[0]];assert.equal(historicalModels(duplicate).episodes.length,0);
 assert.equal(historicalModels(sample(80)).episodes.length,0);
});
