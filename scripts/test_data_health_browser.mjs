import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {chromium} from 'playwright';
const publicUrl=process.env.PUBLIC_PAGE_URL;
const root=process.cwd(),types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json'};
let server,browser;
try{
 if(!publicUrl){
  server=createServer(async(req,res)=>{
   try{const p=resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));if(!p.startsWith(root+sep))throw Error('outside root');const body=await readFile(p);res.writeHead(200,{'Content-Type':types[extname(p)]||'application/octet-stream'});res.end(body);}catch{res.writeHead(404);res.end();}
  });
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 }
 const base=publicUrl||'http://127.0.0.1:'+server.address().port+'/',origin=new URL(base).origin;
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];
 page.on('pageerror',err=>errors.push(err.message));
 await page.addInitScript(()=>{if(!localStorage.getItem('stock-market-ui-settings-v1'))localStorage.setItem('stock-market-ui-settings-v1',JSON.stringify({autoQuotes:false,autoBotRefresh:false}));});
 // All third-party network requests are deliberately blocked in the browser acceptance test.
 // The public URL mode does not replace the site's own production snapshot data.
 await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
 let failure=false;
 if(!publicUrl){
  const t=Date.now()-1000,d=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(t));
  const raw={schema:1,checkedAt:t,feeds:{indices:{source:'腾讯财经 fixture',receivedAt:t,marketDate:d,rows:[{key:'sh000001',price:3600,pct:1,time:t-1000}]},breadth:{source:'腾讯财经 fixture',receivedAt:t,marketDate:d,rows:[{up:1000,down:3000,flat:100}]}}};
  await page.route('**/data/radar-market.json*',route=>failure?route.abort():route.fulfill({json:raw}));
 }
 await page.goto(base,{waitUntil:'domcontentloaded'});
 await page.locator('#main h1').waitFor();
 const ledgerKey='stock-market-paper-mvp-v1';
 const before=await page.evaluate(k=>localStorage.getItem(k),ledgerKey);
 assert.ok(before,'initial ledger must be persisted');
 await page.locator('[data-page="settings"]').first().click();
 await page.locator('[data-action="workspace-tab"][data-value="data"]').click();
 const panel=page.getByTestId('data-health');
 await panel.waitFor();
 await panel.locator('[data-action="health-refresh"]:not([disabled])').waitFor({timeout:60000});
 const row=panel.locator('tr').filter({hasText:'主要指数'});
 assert.equal(await row.count(),1);
 assert.ok(await row.isVisible());
 assert.match(await panel.innerText(),/最近成功采集/);
 if(!publicUrl){
  assert.match(await row.innerText(),/公开快照/);
  assert.match(await row.innerText(),/1 \/ 1/);
  await panel.locator('[data-action="health-save-indices"]').click();
  await panel.getByRole('status').filter({hasText:'新增 1 条'}).waitFor();
  await panel.locator('[data-action="health-save-indices"]').click();
  await panel.getByRole('status').filter({hasText:'新增 0 条'}).waitFor();
  const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('stock-market-research-records-v1')));
  assert.equal(stored.records.length,1);
  failure=true;await panel.locator('[data-action="health-refresh"]').click();
  await panel.locator('[data-action="health-refresh"]:not([disabled])').waitFor({timeout:60000});
  assert.match(await row.innerText(),/回退旧快照/);
 }else{
  // Confirm the real same-origin fetch happened and at least one valid public dataset is visible.
  assert.match(await panel.innerText(),/财经快讯/);
  assert.match(await panel.innerText(),/社区快照/);
  assert.ok(await panel.locator('tbody tr').count()>=10);
  assert.ok((await panel.innerText()).includes('公开快照')||(await panel.innerText()).includes('部分可用')||(await panel.innerText()).includes('已过期'));
 }
 assert.equal(await page.evaluate(k=>localStorage.getItem(k),ledgerKey),before,'health view may not mutate trading ledger');
 await page.locator('[data-page="overview"]').first().click();
 await page.locator('#main h1').filter({hasText:'资产总览'}).waitFor();
 assert.equal(await page.evaluate(k=>localStorage.getItem(k),ledgerKey),before);
 // T1 production data path: both local and published tests consume the actual reviewed disclosure files.
 await page.locator('[data-page="models"]').first().click();
 await page.locator('[data-action="workspace-tab"][data-group="models"][data-value="fundamentals"]').click();
 const evidence=page.getByTestId('fundamental-panel');
 await evidence.waitFor();
 await evidence.locator('[data-action="fundamental-refresh"]:not([disabled])').waitFor({timeout:60000});
 assert.match(await evidence.innerText(),/中际旭创/);
 assert.match(await evidence.innerText(),/业绩超预期/);
 assert.match(await evidence.innerText(),/缺少公告前可取得的预期/);
 assert.ok(await page.locator('a[href="https://static.cninfo.com.cn/finalpage/2026-10-30/1225643953.PDF"]').count()>0);
 assert.match(await page.locator('#main').innerText(),/171.83%/);
 await evidence.locator('[data-action="fundamental-select"][data-code="300502"]').click();
 assert.match(await evidence.innerText(),/新易盛/);
 assert.match(await page.locator('#main').innerText(),/80.30%/);
 await page.getByLabel('来源类型',{exact:true}).selectOption('inference');
 await page.getByLabel('来源日期',{exact:true}).fill('2026-11-30');
 await page.getByLabel('证据标题',{exact:true}).fill('浏览器测试研究笔记');
 await page.getByLabel('公开原文链接',{exact:true}).fill('https://example.com/research');
 await page.getByLabel('证据摘要',{exact:true}).fill('人工推断，不能自动放行');
 await page.locator('[data-action="fundamental-save"]').click();
 await page.getByRole('status').filter({hasText:'已保存本地研究证据'}).waitFor();
 assert.match(await page.locator('#main').innerText(),/浏览器测试研究笔记/);
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('stock-market-fundamental-notes-v1')).records.length),1);
 assert.equal(await page.evaluate(k=>localStorage.getItem(k),ledgerKey),before);
 await evidence.locator('[data-action="fundamental-stock"]').click();
 await page.getByTestId('fundamental-panel').locator('[data-action="fundamental-refresh"]:not([disabled])').waitFor({timeout:60000});
 assert.match(await page.getByTestId('fundamental-panel').innerText(),/新易盛/);
 assert.match(await page.locator('#main').innerText(),/浏览器测试研究笔记/);
 assert.equal(await page.evaluate(k=>localStorage.getItem(k),ledgerKey),before);
 console.log('PASS: actual fundamental disclosure, local note, gate explanation and stock navigation');
 // Exercise the actual loaded chart code against deterministic minute input, on both local and deployed site.
 await page.route(/\/api\/qt\/stock\/trends2\/get\?/,route=>{
  const prices=[10,10.04,10.09,10.07,10.04,10.03,10.12],volumes=[100,100,100,35,30,25,80];
  const trends=prices.map((p,i)=>'2026-11-26 09:'+String(31+i)+','+[p,p,p,p,volumes[i],volumes[i]*p*100,10].join(','));
  return route.fulfill({headers:{'access-control-allow-origin':'*'},json:{data:{code:'300502',name:'新易盛',prePrice:10,trends}}});
 });
 await page.locator('[data-action="workspace-tab"][data-group="charts"][data-value="chart"]').click();
 await page.locator('[data-action="chart-period"][data-period="minute"]').click();
 await page.locator('[data-action="chart-refresh"]').click();
 const signalPanel=page.getByTestId('intraday-signals');
 await signalPanel.locator('.intraday-event').filter({hasText:'回踩确认'}).waitFor({timeout:60000});
 assert.match(await signalPanel.innerText(),/历史参考/);
 assert.ok(await page.locator('.minute-signal-marker').count()>0);
 await signalPanel.locator('[data-action="minute-signals-toggle"]').click();
 assert.equal(await page.locator('.minute-signal-marker').count(),0);
 await signalPanel.locator('[data-action="minute-signals-toggle"]').click();
 assert.ok(await page.locator('.minute-signal-marker').count()>0);
 assert.equal(await page.evaluate(k=>localStorage.getItem(k),ledgerKey),before);
 console.log('PASS: minute chart causal signal markers, panel and toggle (deterministic minute fixture)');
 // Use the real seeded local ledger; deterministic daily quotes are fixtures, not claimed live prices.
 const seed=JSON.parse(before).trades.find(t=>t.side==='BUY');
 assert.ok(seed);
 const dates=[...new Set([seed.date,'2026-11-20','2026-11-23','2026-11-30','2026-12-01'])].sort();
 await page.route(/\/api\/qt\/stock\/kline\/get\?/,route=>{
  const code=new URL(route.request().url()).searchParams.get('secid')?.split('.').at(-1);
  const klines=dates.map((d,i)=>[d,10+i,10+i,10.5+i,9.5+i,1000,100000].join(','));
  return route.fulfill({headers:{'access-control-allow-origin':'*'},json:{data:{code,klines}}});
 });
 await page.locator('[data-action="chart-select"]').selectOption(seed.code);
 await page.locator('[data-action="chart-period"][data-period="day"]').click();
 await page.locator('.personal-trade-marker[data-side="BUY"]').first().waitFor({timeout:60000});
 const points=page.getByTestId('personal-trade-points');
 assert.match(await points.innerText(),/个人买卖点/);
 await points.locator('[data-action="trade-mark-toggle"]').click();
 assert.equal(await page.locator('.personal-trade-marker').count(),0);
 await points.locator('[data-action="trade-mark-toggle"]').click();
 assert.ok(await page.locator('.personal-trade-marker').count()>0);
 await points.locator('[data-action="trade-mark-account"][data-value="wave"]').click();
 assert.equal(await page.locator('.personal-trade-marker').count(),0);
 await points.locator('[data-action="trade-mark-account"][data-value="short"]').click();
 assert.ok(await page.locator('.personal-trade-marker').count()>0);
 await page.locator('[data-page="overview"]').first().click();
 await page.locator('[data-action="workspace-tab"][data-group="overview"][data-value="daily-pnl"]').click();
 const pnl=page.getByTestId('account-period-pnl');
 await pnl.locator('[data-action="equity-refresh"]:not([disabled])').waitFor({timeout:60000});
 await pnl.locator('[data-action="equity-refresh"]').click();
 await pnl.locator('tbody tr').filter({hasText:'2026-11-19'}).waitFor({timeout:60000});
 assert.match(await pnl.innerText(),/涨跌幅/);
 await page.locator('[data-action="workspace-tab"][data-group="overview"][data-value="monthly-pnl"]').click();
 assert.match(await pnl.innerText(),/2026-11/);
 assert.match(await pnl.innerText(),/2026-12/);
 assert.equal(await page.evaluate(k=>localStorage.getItem(k),ledgerKey),before);
 console.log('PASS: personal trade markers, account filter and daily/monthly P&L on deterministic chart/valuation fixtures');
 assert.deepEqual(errors,[]);
 console.log('PASS: data health browser path, original ledger unchanged'+(publicUrl?' (published site)':' (fixture, fallback and research storage)'));
}finally{await browser?.close();if(server)await new Promise(ok=>server.close(ok));}
