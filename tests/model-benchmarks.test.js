import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MODES} from '../dual-strategy.js';
import {benchmarksFor} from '../model-benchmarks.js';
import {MODEL_DEFINITIONS} from '../seed.js';
test('each active mode has sourced historical examples and each case is explicitly unverified',()=>{
 const all=[];
 for(const type of ['short','wave']){
  const rows=benchmarksFor(type);
  assert.deepEqual([...new Set(rows.map(r=>r.id))].sort(),MODES[type].map(([id])=>id).sort());
  for(const row of rows){assert.match(row.code,/^\d{6}$/);assert.ok(row.name&&row.period&&row.fact&&row.verify);assert.ok(['待完整历史复核','经典研究样本 · 非已验证交易信号'].includes(row.status));assert.ok(row.sources.length&&row.sources.every(s=>new URL(s).protocol==='https:'));assert.ok(!MODEL_DEFINITIONS.some(m=>m.name===row.name));all.push(row);}
 }
 assert.ok(all.length>=17,'retain original and added classic cases');
 assert.equal(new Set(all.map(r=>[r.id,r.code,r.period].join(':'))).size,all.length);
 assert.ok(all.some(r=>r.id==='W6'&&r.code==='300750'));
 assert.ok(all.some(r=>r.id==='W4'&&r.code==='300750'));
 assert.deepEqual(benchmarksFor('unknown'),[]);
});
test('account benchmark display uses selected strategy and is separate from legacy and execution',()=>{
 const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
 const engine=readFileSync(new URL('../dual-strategy.js',import.meta.url),'utf8');
 assert.match(app,/renderAccountBenchmarks\(strategyType\(\)\)/);
 assert.match(app,/benchmarksFor\(type\)/);
 assert.match(app,/旧版 M1–M5 研究档案（非当前账户标杆）/);
 assert.doesNotMatch(engine,/model-benchmarks|benchmarksFor/);
});
