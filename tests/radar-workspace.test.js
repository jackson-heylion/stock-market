import test from 'node:test';
import assert from 'node:assert/strict';
import {renderRadar,handleRadarClick,radarState} from '../radar-view.js';
test('radar overview and focused views do not stack complete panels',()=>{
 const switchTo=value=>{assert.equal(handleRadarClick({dataset:{action:'radar-tab',value}}),true);return renderRadar();};
 const overview=switchTo('overview');
 assert.match(overview,/行业热度[\s\S]*最新快讯[\s\S]*<summary>风险偏好指数口径<\/summary>/);
 assert.doesNotMatch(overview,/行业板块热度图/);
 assert.match(switchTo('sectors'),/行业板块热度图/);
 const community=switchTo('community');assert.match(community,/社区舆情风向/);assert.doesNotMatch(community,/行业板块热度图/);
 assert.match(switchTo('news'),/财经舆情与词云/);assert.match(switchTo('changes'),/实时盘口异动/);
 assert.match(switchTo('ladder'),/连板梯队/);
 switchTo('overview');
});
test('community evidence paginates and filters by individual stock',()=>{
 const t=Date.now()-60000;
 radarState.community.rows=Array.from({length:35},(_,i)=>({source:'东方财富股吧',code:'600000',board:'浦发银行',title:'看多银行'+i,time:t-i,url:'https://guba.eastmoney.com/news,600000,123456.html',timeKind:'published',comments:0,reads:10}));
 radarState.community.updatedAt=t;radarState.community.boards=[{source:'东方财富股吧',code:'600000',status:'ok',board:'浦发银行'}];
 handleRadarClick({dataset:{action:'radar-tab',value:'community'}});
 handleRadarClick({dataset:{action:'radar-compass-stock',value:'600000'}});
 assert.match(renderRadar(),/35 条 · 1 \/ 2 页/);
 handleRadarClick({dataset:{action:'radar-community-page',value:'next'}});
 assert.match(renderRadar(),/35 条 · 2 \/ 2 页/);
 radarState.community.rows=[];radarState.community.boards=[];radarState.community.updatedAt=0;
 handleRadarClick({dataset:{action:'radar-community-board',value:'all'}});
 handleRadarClick({dataset:{action:'radar-community-tab',value:'compass'}});
 handleRadarClick({dataset:{action:'radar-tab',value:'overview'}});
});
