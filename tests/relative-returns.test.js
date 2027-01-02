import test from 'node:test';
import assert from 'node:assert/strict';
import {compareReturns} from '../web/src/relative-returns.js';

const points=(values)=>values.map(([day,value])=>({date:'2026-12-0'+day,value}));

test('relative returns match endpoints, retain gaps, and calculate drawdown from the peak',()=>{
 const data=compareReturns([
  {id:'equity',name:'短线账户',points:points([[2,100],[4,110],[5,99],[6,105]]),calendar:['2026-12-03']},
  {id:'index',name:'沪深300',points:points([[1,8],[2,10],[3,9],[4,10.4],[5,10.5]])},
 ],60);
 assert.equal(data.start,'2026-12-02');
 assert.equal(data.end,'2026-12-05');
 assert.equal(data.observations,3);
 assert.equal(data.series[0].points[0].value,0);
 assert.equal(data.series[0].points[1].value,null);
 assert.ok(Math.abs(data.series[0].change+1)<1e-8);
 assert.ok(Math.abs(data.series[0].drawdown+10)<1e-8);
 assert.ok(Math.abs(data.series[1].change-5)<1e-8);
});

test('no overlapping interval fails without generating a return',()=>{
 assert.equal(compareReturns([
  {id:'first',name:'甲',points:points([[1,10],[2,12]])},
  {id:'second',name:'乙',points:points([[3,20],[4,18]])},
 ],20),null);
});
