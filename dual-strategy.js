import {intradayAdvice} from './intraday-signals.js';
import {evaluateFundamentals} from './fundamental-evidence.js';
import {SECURITIES} from './seed.js';
import {positions,registeredStock,registerSecurity,cloneState,validateState,executeTrade,budgetQuantity,fees,feeTotal,validSymbol} from './engine.js';
import {session,getQuotes,getDailyBars,getHistory} from './market.js';
import {getMarketIndices,getSectorLeaders,getWatchQuotes,getRankings,getMarketBreadth} from './market-center.js';
import {getHotRank} from './hot-rank.js';
import {getCommunity} from './community.js';
import {sentimentCompass,sentimentAdvice} from './sentiment-compass.js';
import {stockCharacter,holdingStrength} from './stock-character.js';
import {clock,fresh,round} from './afternoon-rules.js';
export const STRATEGIES=Object.freeze({short:{label:'短线',version:'SHORT-v6',entry:.05,add:.05,maxStock:.15,maxTotal:.70,maxPositions:6,stop:.04,trail:.05,days:null,buys:4},wave:{label:'波段',version:'WAVE-v6',entry:.10,add:.05,maxStock:.25,maxTotal:.80,maxPositions:5,stop:.08,trail:.10,days:40,buys:2}});
export const MODES={short:[['S1','强势行业平台突破'],['S2','强势缩量回踩'],['S3','低位热点启动'],['S4','强势股分歧修复'],['S5','龙头换手接力']],wave:[['W1','业绩超预期'],['W2','供需周期复苏'],['W3','产业景气共振'],['W4','成长回调修复'],['W5','行业龙头趋势'],['W6','趋势缩量回踩再启动']]};
const valid=n=>Number.isFinite(n)&&n>0,avg=a=>a.reduce((s,x)=>s+x,0)/a.length,ma=(b,n)=>b.length>=n?avg(b.slice(-n).map(x=>x.close)):null;
const pct=(a,b)=>valid(a)&&valid(b)?(a/b-1)*100:null;
const cap=(code,name)=>/ST/i.test(name)?0.05:/^(30|68)/.test(code)?0.20:.10;
const tradableName=s=>s&&validSymbol(s.code)&&typeof s.name==='string'&&s.name.length>0&&s.name.length<=40&&!/[<>\x00-\x1f]|ST|退市|退$|^N|^C/i.test(s.name);
const dt=t=>clock(t).date;
const holdRows=(account,type)=>type==='short'?positions(account).map(h=>({...h,name:registeredStock(account,h.code)?.name||h.code,avgCost:h.totalCost/h.quantity,buyDate:h.lastBuyDate})):Object.values(account.holdings||{});
const phase=now=>session(now)==='auction'?'集合竞价':session(now)==='open'?'连续交易':'休市';
const coreKeys=['sh000001','sz399001','sz399006'];
export function limitStreak(bars,code,name){
 if(!tradableName({code,name})||bars.length<21)return null;
 let count=0;
 for(let i=bars.length-1;i>=1;i--){const a=bars[i],p=bars[i-1];if(!valid(a.volume)||!valid(p.close)||!valid(a.close)||Math.abs(a.close-round(p.close*(1+cap(code,name))))>.011)break;count++;}
 return count;
}
export function evidenceFor(e,now){
 if(e?.structuredEvidence){try{return evaluateFundamentals(e.structuredEvidence.records,now,e.structuredEvidence.scan);}catch{return evidenceFor(null,now);}}
 const out={};
 for(const key of ['ai','surprise','growth','cycle','valuation','leader']){const x=e?.[key],date=Date.parse(x?.asOf||'');out[key]=x&&typeof x.pass==='boolean'&&/^https:\/\/[^\s]+$/.test(x.source||'')&&typeof x.note==='string'&&x.note.trim()&&Number.isFinite(date)&&date<=now&&now-date<=120*86400000?{pass:x.pass,detail:x.note,source:x.source,asOf:x.asOf}:{pass:null,detail:'缺少120日内带来源的可核验证据'};}
 return out;
}
const test=(name,pass,detail)=>({name,pass:pass===true?true:pass===false?false:null,detail:String(detail??'待核')});
const mode=(id,checks)=>({id,checks,pass:checks.every(c=>c.pass===true),coverage:checks.filter(c=>c.pass!==null).length,confirmed:checks.filter(c=>c.pass===true).length});
// Prior completed-session shock, independent of the current intraday quote.
// A conservative Shanghai-index proxy, not a backtested probability or full breadth.
export function priorShock(snapshot){
 const bars=(snapshot.benchmark||[]).filter(b=>b.date<=snapshot.completedDate&&valid(b.close)).sort((a,b)=>a.date.localeCompare(b.date));
 const last=bars.at(-1),prev=bars.at(-2);
 if(!last||!prev||last.date!==snapshot.completedDate||last.date===prev.date)return {active:false,verified:false,pct:null};
 const change=pct(last.close,prev.close);
 return {active:change>=3,verified:true,pct:change,date:last.date};
}
// Deliberately a limited index proxy, not market breadth or a calibrated prediction.
export function marketRegime(snapshot,type,now){
 const idx=coreKeys.map(key=>(snapshot.indices||[]).find(q=>q.key===key));
 if(!idx.every(q=>fresh(q,now,60000)&&Number.isFinite(q.pct)))return {state:'待核验',cap:0,verified:false,source:'三大指数代理'};
 const p=idx.map(q=>q.pct),positive=p.filter(x=>x>=0).length,shock=priorShock(snapshot);
 const adjust=result=>{
  if(!shock.active)return {...result,shock};
  const cap=positive<2?0:type==='short'?(positive===3?.60:.40):(positive===3?.20:.10);
  return {...result,cap:Math.min(result.cap,cap),state:'极端上涨后 · '+(positive===3?'指数共振':positive===2?'指数分化':'防御')+' · '+result.state,shock,source:result.source+' + 前完整交易日沪指涨幅≥3%（启发式）'};
 };
 if(p.filter(x=>x<=-2).length>=2)return adjust({state:'指数显著走弱',cap:0,verified:true,source:'三大指数代理'});
 if(type==='short'){
  const b=snapshot.breadth,validBreadth=b&&Number.isFinite(b.checkedAt)&&b.checkedAt<=now&&now-b.checkedAt<=60000&&[b.up,b.down,b.flat].every(x=>Number.isInteger(x)&&x>=0)&&b.up+b.down+b.flat>=500;
  const participation=validBreadth?(b.up+.5*b.flat)/(b.up+b.down+b.flat):null;
  const base=positive===3?.70:positive===2?.40:0;
  const ceiling=participation===null?base:participation<.25?0:participation<.40?Math.min(base,.20):participation<.50?Math.min(base,.40):base;
  return adjust({state:(positive===3?'指数共振':positive===2?'指数分化':'指数偏弱')+(participation===null?'':' · 上涨参与 '+(participation*100).toFixed(1)+'%'),cap:ceiling,verified:true,source:'三大指数代理'+(validBreadth?' + 涨跌家数（参与度代理）':'（非情绪周期）'),participation});
 }
 const bars=(snapshot.benchmark||[]).filter(b=>b.date<=snapshot.completedDate&&valid(b.close)).sort((a,b)=>a.date.localeCompare(b.date));
 if(bars.length<60||bars.at(-1)?.date!==snapshot.completedDate||new Set(bars.map(b=>b.date)).size!==bars.length)return {state:'中期趋势待核验',cap:0,verified:false,source:'沪指完整日K + 三大指数'};
 const m20=ma(bars,20),m60=ma(bars,60),close=bars.at(-1).close,strong=close>=m20&&m20>=m60;
 return adjust({state:strong?'中期趋势偏强':close>=m60?'中期震荡':'中期趋势偏弱',cap:strong?(positive>=2?.80:.40):close>=m60?.40:.20,verified:true,source:'沪指完整日K + 三大指数'});
}
export function analyzeSymbol(s,snapshot,type,now,shock=priorShock(snapshot)){
 const today=dt(now),open=session(now)==='open',auction=session(now)==='auction',q=snapshot.quotes?.[s.code],rank=snapshot.ranks?.[s.code],cut=snapshot.completedDate;
 const bars=(snapshot.daily?.[s.code]||[]).filter(b=>b.date<=cut&&valid(b.close)&&valid(b.volume)&&valid(b.high)&&valid(b.low)).sort((a,b)=>a.date.localeCompare(b.date));
 const aligned=bars.length>=21&&bars.at(-1)?.date===cut&&new Set(bars.map(b=>b.date)).size===bars.length;
 const qfresh=fresh(q,now,auction?20000:15000)&&q.code===s.code&&valid(q.prevClose);
 const last=aligned?bars.at(-1):null,prev=aligned?bars.at(-2):null,price=qfresh&&(open||auction)?q.price:last?.close??null;
 const base=qfresh&&(open||auction)?q.prevClose:prev?.close,day=pct(price,base),m5=aligned?ma(bars,5):null,m10=aligned?ma(bars,10):null,m20=aligned?ma(bars,20):null,m60=aligned?ma(bars,60):null,m120=aligned?ma(bars,120):null;
 const rankFresh=qfresh&&rank?.code===s.code&&fresh({...rank,time:rank.quoteTime},now,60000)&&Math.abs(rank.price/q.price-1)<=.005&&valid(rank.volume)&&valid(rank.high)&&valid(rank.open);
 const baseline=(open||auction?bars:bars.slice(0,-1)).slice(-5);
 const ratio=aligned&&baseline.length===5?(open||auction?(rankFresh?rank.volume/avg(baseline.map(b=>b.volume)):null):last.volume/avg(baseline.map(b=>b.volume))):null;
 const prior=aligned?(open||auction?bars:bars.slice(0,-1)):[],high20=prior.length>=20?Math.max(...prior.slice(-20).map(b=>b.high)):null;
 const draw=rankFresh?pct(q.price,rank.high):!open&&!auction&&last?pct(last.close,last.high):null,streak=aligned?limitStreak(bars,s.code,s.name):null;
 const sectorFresh=Number.isFinite(s.sectorTime)&&s.sectorTime<=now&&dt(s.sectorTime)===(open||auction?today:cut)&&(open||auction?now-s.sectorTime<=120000:true);
 const sectorOk=sectorFresh&&Number.isFinite(s.sectorPct)?s.sectorPct>=1:null,peer=Number.isInteger(s.peerRank)&&s.peerCount>=4?s.peerRank<=3:null,limitPct=cap(s.code,s.name)*100,up=Number.isFinite(day)?day>=limitPct*.08&&day<=limitPct*.8:null;
 const relative=sectorFresh&&Number.isFinite(day)&&Number.isFinite(s.sectorPct)?day>=s.sectorPct:null;
 const hhmm=clock(now).clock.split(':').map(Number),minutes=hhmm[0]*60+hhmm[1],elapsed=minutes<690?Math.max(1,minutes-570):Math.max(1,120+minutes-780),volumeFloor=open?Math.max(.06,1.3*Math.min(240,elapsed)/240):1.3;
 const vol=Number.isFinite(ratio)&&!auction?ratio>=volumeFloor:null;
 const elapsedFraction=open?Math.min(240,elapsed)/240:1,paceRatio=Number.isFinite(ratio)&&!auction?ratio/elapsedFraction:null;
 const shrink=paceRatio!==null&&(!open||elapsed>=30)?paceRatio<=.8:null;
 const support=rankFresh?q.price>=rank.open&&draw>=-3:!open&&!auction&&last?last.close>=last.open&&draw>=-3:null;
 const openGap=rankFresh?pct(rank.open,q.prevClose):null,belowOpen=rankFresh?q.price<rank.open:null;
 const recovered=rankFresh&&valid(rank.low)&&rank.low<=rank.open*.99&&q.price>=rank.open&&pct(q.price,rank.low)>=1.5&&draw>=-1&&day>0;
 const priceUp=valid(price)&&valid(high20)?price>high20:null,priorStrong=aligned&&prior.length>=6?pct(prior.at(-1).close,prior.at(-6).close)>=limitPct*.8:null;
 const pull=valid(price)&&valid(m5)&&valid(m10)?price>=m10&&price<=m5*1.04:null;
 const evidence=evidenceFor(snapshot.evidence?.[s.code],now);
 const strength=test('行业强势',sectorOk,Number.isFinite(s.sectorPct)?s.sectorPct.toFixed(2)+'%（'+(sectorFresh?'时点匹配':'时点待核')+'）':'行业待核');
 const leader=test('行业成交额前3（样本）',peer,s.peerRank?'第'+s.peerRank+'/'+s.peerCount:'行业成分样本不足');
 const liquidity=test('量能',vol,ratio===null?'待核':ratio.toFixed(2)+'倍（累计量/完整日均量，门槛 '+volumeFloor.toFixed(2)+'；盘中按交易时间比例代理）');
 const accept=test('承接',support,draw===null?'待核':'高点回撤 '+draw.toFixed(2)+'%');
 const relativeCheck=test('个股不弱于所属行业',relative,sectorFresh&&Number.isFinite(day)?'个股 '+day.toFixed(2)+'% / 行业 '+s.sectorPct+'%':'待核');
 const lowPosition=test('未远离20日平台',valid(price)&&valid(high20)?price<=high20*1.05:null,high20??'待核');
 const priorTrend=test('前期强势',priorStrong,'前5日涨幅≥当日涨停幅度的80%');
 const dailyEvidence=test('日K连续证据',aligned,aligned?bars.length+'根，截至 '+cut:'未与基准交易日对齐');
 let modes;
 if(type==='short'){
  modes=[
   mode('S1',[dailyEvidence,strength,relativeCheck,liquidity,test('突破前20日高点',priceUp,high20??'待核'),accept]),
   mode('S2',[dailyEvidence,strength,priorTrend,test('回踩MA5/10且短均线不走弱',pull===null?null:pull&&m5>=m10,m5??'待核'),test('缩量（线性时段代理≤0.8，盘中至少30分钟）',shrink,paceRatio===null?'待核':paceRatio.toFixed(2)),accept]),
   mode('S3',[dailyEvidence,strength,relativeCheck,lowPosition,test('涨幅为涨停幅度的8%–80%',up,day??'待核'),test('前一完整日非涨停',streak===null?null:streak===0,streak??'待核'),liquidity,leader,accept]),
   mode('S4',[dailyEvidence,strength,relativeCheck,priorTrend,test('前日分歧后重新走强',aligned&&prev?(last.close<prev.close&&valid(price)&&price>last.high)||Boolean(open&&recovered):null,recovered?'日内低点修复且收复开盘价':last?.high??'待核'),liquidity,accept]),
   mode('S5',[dailyEvidence,strength,relativeCheck,leader,liquidity,test('已完成交易日连续封板2–5（价格估算；高位禁追）',streak===null?null:streak>=2&&streak<=5,streak??'待核'),test('非封板追价，涨幅为涨停幅度的8%–80%',up,day??'待核'),test('换手接力承接，高点回撤不超过1.5%',rankFresh&&Number.isFinite(draw)?draw>=-1.5:null,draw??'待核'),test('有效换手率',rankFresh&&Number.isFinite(rank.turnoverRate)?rank.turnoverRate>=2&&rank.turnoverRate<=30:null,rank?.turnoverRate??'待核'),accept])
  ];
 }else{
  const fundamental=k=>test(k,evidence[k].pass,evidence[k].detail+(evidence[k].source?' · '+evidence[k].source:''));
  const mid=test('价格高于MA20且MA20不低于MA60',valid(price)&&valid(m20)&&valid(m60)?price>m20&&m20>=m60:null,'MA20 '+(m20??'待核')+' / MA60 '+(m60??'待核'));
  const long=test('MA60≥MA120，价格高于MA60',valid(price)&&valid(m60)&&valid(m120)?price>m60&&m60>=m120:null,'MA60 '+(m60??'待核')+' / MA120 '+(m120??'待核'));
  const bench=(snapshot.benchmark||[]).filter(b=>b.date<=cut),ref=bars.length>=61?bars.at(-61):null,bi=ref?bench.find(b=>b.date===ref.date):null,bj=bench.find(b=>b.date===cut);
  const rs=ref&&bi&&bj&&last&&valid(bi.close)&&valid(bj.close)?pct(last.close,ref.close)-pct(bj.close,bi.close):null;
  const pullback=aligned&&bars.length>=61&&valid(m20)&&valid(m60)&&valid(price)?last.close<=m20*1.03&&last.close>=m60*.98&&price>=m20&&price<=m20*1.06&&m20>=m60:null;
  const priorVolume=aligned&&bars.length>=6?last.volume/avg(bars.slice(-6,-1).map(b=>b.volume)):null;
  const resumed=rankFresh&&valid(m20)&&Number.isFinite(paceRatio)?price>=m20&&price>=rank.open&&draw>=-2&&paceRatio>=1.2&&day>0:null;
  modes=[
   mode('W1',[dailyEvidence,fundamental('surprise'),fundamental('growth'),fundamental('valuation'),mid]),
   mode('W2',[dailyEvidence,fundamental('cycle'),fundamental('valuation'),mid]),
   mode('W3',[dailyEvidence,fundamental('growth'),fundamental('cycle'),fundamental('valuation'),long,test('60日相对沪指强度为正',rs===null?null:rs>0,rs===null?'待核':rs.toFixed(2)+'pp')]),
   mode('W4',[dailyEvidence,fundamental('growth'),fundamental('valuation'),test('此前收于MA20下方，当前收复且MA60趋势不弱',valid(price)&&valid(m20)&&valid(m60)&&valid(m120)&&last?((open||auction)?last.close<=m20:prev.close<=ma(prior,20))&&price>m20&&price<=m60*1.10&&m60>=m120:null,m20??'待核')]),
   mode('W5',[dailyEvidence,fundamental('leader'),fundamental('cycle'),fundamental('growth'),fundamental('valuation'),long,test('60日相对沪指强度≥10个百分点',rs===null?null:rs>=10,rs===null?'待核':rs.toFixed(2)+'pp')]),
   mode('W6',[dailyEvidence,fundamental('valuation'),test('成长或周期证据',evidence.growth.pass===true||evidence.cycle.pass===true?true:evidence.growth.pass===false&&evidence.cycle.pass===false?false:null,'须具备已核验基本面证据'),strength,mid,test('回踩MA20附近且MA60支撑',pullback,m20??'待核'),test('前一完整日缩量',priorVolume===null?null:priorVolume<=.8,priorVolume??'待核'),test('盘中量价恢复（时段代理）',resumed,paceRatio??'待核'),test('60日相对强度为正',rs===null?null:rs>0,rs??'待核')])
  ];
 }
 const passed=modes.filter(m=>m.pass).map(m=>m.id);
 const character=aligned?stockCharacter(bars,snapshot.benchmark,{code:s.code,cutoff:cut,type}):{score:null,label:'日K未对齐'};
 return {code:s.code,name:s.name,character,sectorRelative:sectorFresh&&Number.isFinite(day)&&Number.isFinite(s.sectorPct)?day-s.sectorPct:null,sector:s.sector||'待核',hotRank:s.hotRank??null,price,day,quoteTime:qfresh?q.time:null,priceKind:qfresh&&(open||auction)?phase(now)+'参考':'最近完整交易日收盘参考',referenceDate:qfresh&&(open||auction)?today:cut,m5,m10,m20,m60,m120,ratio,streak,modes,passed,rankFresh,aligned,openGap,belowOpen,draw,quote:qfresh?q:null,bars,evidence};
}
function holdingAction(h,a,type,now,account,regime){
 const p=STRATEGIES[type],price=a.price,pnl=pct(price,h.avgCost);
 if(!valid(price)||!Number.isFinite(pnl))return ['HOLD','无有效价格或成本',0];
 const list=(account.trades||[]).filter(t=>t.code===h.code);let balance=0,first=h.buyDate,complete=true;
 for(const t of list){if(t.side==='BUY'){if(balance===0)first=t.date;balance+=t.quantity;}else{balance-=t.quantity;if(balance<0)complete=false;}}
 if(!complete||balance!==h.quantity)first=h.buyDate;
 const heldBars=a.bars.filter(b=>b.date>=first),days=heldBars.length,peak=Math.max(price,...heldBars.map(b=>b.high)),fall=pct(price,peak);
 if(pnl<=-p.stop*100)return ['CLEAR','亏损达到'+p.stop*100+'%止损',1];
 if(type==='short'){
  const strength=a.holdingStrength||{state:'证据不足',weak:0,strong:0};
  if(a.streak>=2&&Number.isFinite(a.day)&&a.day<=-3)return ['CLEAR','连板龙头断板转弱',1];
  if(a.streak>=1&&Number.isFinite(a.day)&&a.day<0&&valid(a.m5)&&price<a.m5)return ['REDUCE','断板跌破MA5',.5];
  if(fall<=-10&&pnl>0)return ['CLEAR','浮盈高点回撤≥10%，硬保护',1];
  if(fall<=-p.trail*100&&pnl>0&&strength.weak>=2)return ['CLEAR','浮盈回撤≥5%且多维转弱',1];
  if(fall<=-p.trail*100&&pnl>0&&strength.state!=='持续强势')return ['REDUCE','浮盈回撤≥5%，保护利润',.5];
  if(a.rankFresh&&a.belowOpen&&a.draw<=-3&&a.day<0&&valid(a.m5)&&price<a.m5)return ['REDUCE','日内承接失败且跌破MA5',.5];
  if(strength.state==='明显转弱')return ['CLEAR','去弱留强：至少3项独立证据转弱',1];
  if(strength.state==='分歧偏弱')return ['REDUCE','去弱留强：至少2项独立证据转弱',.5];
  if(strength.state==='持续强势')return ['HOLD','去弱留强：趋势、相对强度或承接持续，继续持有',0];
  if(regime.shock?.active&&a.rankFresh&&pnl>=8&&a.openGap>=3&&a.belowOpen&&a.draw<=-(/^(30|68)/.test(a.code)?2.5:1.5))return ['REDUCE','极端上涨后高开回落，保护浮盈',.5];
  for(const threshold of [15,8])if(pnl>=threshold&&!list.some(t=>t.side==='SELL'&&t.date>=first&&t.reason?.includes('止盈'+threshold+'%')))return ['REDUCE','分批止盈'+threshold+'%',1/3];
 }else{
  if(['cycle','growth','leader'].some(k=>a.evidence[k]?.pass===false))return ['CLEAR','产业景气／成长／龙头证据转坏',1];
  if(fall<=-10&&pnl>0)return ['CLEAR','持仓区间高点回撤10%',1];
  if(valid(a.m60)&&price<a.m60)return ['REDUCE','跌破MA60，波段趋势减仓',.5];
  if(valid(a.m20)&&price<a.m20&&a.bars.slice(-2).length===2&&a.bars.slice(-2).every(b=>b.close<a.m20)&&a.day<0)return ['REDUCE','连续两日弱于MA20且当日转弱，趋势减仓',.25];
  if(regime.shock?.active&&a.rankFresh&&pnl>=20&&a.openGap>=3&&a.belowOpen&&a.draw<=-3)return ['REDUCE','极端上涨后冲高回落，波段保护浮盈',.25];
  if(days>=40)return ['REDUCE','40个完整交易日后重新评估，分批退出',.25];
  for(const threshold of [40,20])if(pnl>=threshold&&!list.some(t=>t.side==='SELL'&&t.date>=first&&t.reason?.includes('止盈'+threshold+'%')))return ['REDUCE','分批止盈'+threshold+'%',.25];
 }
 if(a.passed.length&&pnl>0&&pnl<(type==='short'?8:20))return ['ADD','盈利仓且'+a.passed.join('/')+'再次满足',p.add];
 return ['HOLD','无新增持仓处理信号',0];
}
export function planStrategy(account,snapshot,type='short',now=Date.now()){
 const p=STRATEGIES[type],holds=holdRows(account,type),by=new Map(holds.map(h=>[h.code,h])),stocks=new Map((snapshot.stocks||[]).map(s=>[s.code,s]));
 for(const h of holds)if(!stocks.has(h.code))stocks.set(h.code,{code:h.code,name:h.name});
 const compass=sentimentCompass(snapshot.community,{now,hours:6});
 const regime=marketRegime(snapshot,type,now),shock=regime.shock||priorShock(snapshot),indexOk=coreKeys.every(k=>(snapshot.indices||[]).some(q=>q.key===k&&fresh(q,now,60000)&&Number.isFinite(q.pct))),marketOk=regime.verified&&regime.cap>0;
 const values=holds.map(h=>{const q=snapshot.quotes?.[h.code];return fresh(q,now)&&q.code===h.code?h.quantity*q.price:null;}),total=values.every(x=>x!==null)?values.reduce((a,b)=>a+b,0):null;
 const dailyBuys=(account.trades||[]).filter(t=>t.date===dt(now)&&t.side==='BUY'&&String(t.strategyVersion||t.modelId).startsWith(type==='short'?'SHORT-v':'WAVE-v')).length,rows=[];
 for(const s of stocks.values()){
  const h=by.get(s.code);if(!h&&!tradableName(s))continue;
  const a=analyzeSymbol(s,snapshot,type,now,shock);a.holdingStrength=holdingStrength(a.aligned?a:{...a,bars:[],m5:null,m10:null},snapshot,now);
  const [action,reason,fraction]=h?holdingAction(h,a,type,now,account,regime):a.passed.length?['OPEN',a.passed.join('/')+'条件满足',p.entry*(a.character?.score!==null&&a.character?.score<40?.5:1)]:['HOLD','等待开仓条件',0];
  const gates=[],buy=action==='OPEN'||action==='ADD',selling=action==='CLEAR'||action==='REDUCE',q=a.quote;
  if(action==='HOLD')gates.push('未触发交易');
  if(session(now)!=='open')gates.push('非连续交易时段，仅建议／待核验');
  if(!indexOk)gates.push('交易日指数未核验');
  if(!q||!a.rankFresh||!valid(q.prevClose))gates.push('缺少有效盘中报价及成交量');
  if(buy&&(!snapshot.completedDate||snapshot.completedDate>=dt(now)))gates.push('前一完整交易日未核验');
  if(buy&&(!marketOk||!a.aligned||!tradableName(s)||!q||!q.name||q.name!==s.name||!valid(a.bars.at(-1)?.close)||Math.abs(a.bars.at(-1).close/q.prevClose-1)>.005))gates.push('买入身份、昨收或市场风控未通过');
  if(buy&&action==='OPEN'&&holds.length>=p.maxPositions)gates.push('持仓数量上限');
  if(buy&&(!regime.verified||regime.cap<=0))gates.push('市场环境限制新增买入');
  if(buy&&dailyBuys>=p.buys)gates.push('每日策略买入上限');
  if(buy&&Number.isFinite(a.day)&&a.day>cap(s.code,s.name)*80)gates.push('涨幅超过当日涨停幅度80%，不追价');
  if(buy&&shock.active){
   if(type==='short'){
    if(!Number.isFinite(a.day)||a.day>5)gates.push('极端上涨后涨幅超过5%或待核，不追涨');
    if(clock(now).clock<'10:00'&&!a.passed.some(id=>id==='S2'||id==='S4'))gates.push('极端上涨后早盘优先回踩／分歧修复，10:00前不接力追价');
    if(!a.rankFresh||a.belowOpen||a.draw===null||a.draw<-2)gates.push('极端上涨后承接不足或待核');
   }else if(!valid(a.m60)||!valid(a.m20)||!valid(a.price)||a.price>a.m60*1.10||a.price>a.m20*1.15)gates.push('极端上涨后波段均线偏离过大或待核，等待回踩');
  }
  if(selling&&h.buyDate>=dt(now))gates.push('T+1限制');
  if((account.trades||[]).some(t=>t.code===s.code&&t.date===dt(now)))gates.push('同股当日已有成交');
  const px=q?round(q.price*(buy?1.001:.999)):null,limit=q?cap(s.code,s.name):null;
  if(!px||px>=round(q.prevClose*(1+limit))-.01||px<=round(q.prevClose*(1-limit))+.01)gates.push('价格或涨跌停可成交性未核验');
  let qty=0;
  if(buy){if(total===null)gates.push('组合市值未核验');else if(px)qty=budgetQuantity(Math.max(0,Math.min(account.cash,account.initialCash*fraction,account.initialCash*p.maxStock-(h?h.quantity*q.price:0),account.initialCash*Math.min(p.maxTotal,regime.cap)-total)),px);}
  if(selling)qty=action==='CLEAR'?h.quantity:Math.floor(h.quantity*fraction/100)*100;
  if(action!=='HOLD'&&(qty<100||buy&&/^(688|689)/.test(s.code)&&qty<200))gates.push('预算或最小交易单位不足');
  const {bars,quote,evidence,...display}=a;
  const best=a.modes.map(m=>({id:m.id,score:Math.round(m.checks.filter(c=>c.pass===true).length/m.checks.length*100),coverage:Math.round(m.checks.filter(c=>c.pass!==null).length/m.checks.length*100)})).sort((a,b)=>b.score-a.score||b.coverage-a.coverage||a.id.localeCompare(b.id))[0];
  rows.push({...display,intraday:type==='short'&&session(now)==='open'?intradayAdvice(snapshot.intraday?.[s.code],{code:s.code,name:s.name,now,quote:q}):null,sentiment:sentimentAdvice(compass,s.code,session(now)==='open'&&a.quoteTime?a.day:null),checkScore:best,held:h?.quantity||0,pnl:h?pct(a.price,h.avgCost):null,action,reason,gates,quantity:qty,fillPrice:px,executable:action!=='HOLD'&&gates.length===0});
 }
 return {version:p.version,type,regime,community:{state:compass.state,score:compass.score,confidence:compass.confidence,total:compass.total,attentionChange:compass.attentionChange,directionChange:compass.directionChange,available:compass.available,asOf:compass.asOf,reason:compass.reason},date:dt(now),phase:phase(now),checkedAt:new Date(now).toISOString(),completedDate:snapshot.completedDate,warning:snapshot.warning||'',rows:rows.sort((a,b)=>Number(b.held>0)-Number(a.held>0)||Number(b.executable)-Number(a.executable)||b.passed.length-a.passed.length||b.checkScore.score-a.checkScore.score||b.checkScore.coverage-a.checkScore.coverage||(b.character?.score??-1)-(a.character?.score??-1)||a.code.localeCompare(b.code))};
}
// Completed, validated daily bars only; live quotes/ranks/indices are never cached.
// Cache is process-local, bounded, and keyed by provider, symbol, lookback and verified cutoff.
const dailyCaches=new WeakMap();
const DAILY_CACHE_TTL=10*60*1000,DAILY_CACHE_MAX=256;
async function cachedDaily(loader,code,size,cutoff,now,stats){
 if(!cutoff)return loader(code,{limit:size});
 let cache=dailyCaches.get(loader);if(!cache){cache=new Map();dailyCaches.set(loader,cache);}
 const key=code+':'+size+':'+cutoff,at=now(),hit=cache.get(key);
 if(hit&&at>=hit.at&&at-hit.at<DAILY_CACHE_TTL){stats.hits++;return hit.bars;}
 if(hit)cache.delete(key);
 stats.requests++;
 const raw=await loader(code,{limit:size});
 const bars=raw.filter(b=>b.date<=cutoff).sort((a,b)=>a.date.localeCompare(b.date));
 if(bars.length>=21&&bars.at(-1)?.date===cutoff&&new Set(bars.map(b=>b.date)).size===bars.length&&bars.every(b=>valid(b.close)&&valid(b.high)&&valid(b.low)&&valid(b.volume))){
  cache.set(key,{at:now(),bars});
  while(cache.size>DAILY_CACHE_MAX)cache.delete(cache.keys().next().value);
 }
 return bars;
}
async function workerPool(items,limit,fn){
 let next=0;
 await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{while(next<items.length){const item=items[next++];try{await fn(item);}catch{/* missing data remains missing; do not fabricate bars */}}}));
}
export async function collectStrategy(account,type,{proxy='',workspace=false,evidence={},extraCodes=[],now=()=>Date.now(),dailyLoader=getDailyBars,sectorLoader=getSectorLeaders,rankingLoader=getRankings,quoteLoader=getQuotes,rankLoader=getWatchQuotes,indexLoader=getMarketIndices,hotLoader=rankingLoader===getRankings?getHotRank:async()=>({rows:[]}),breadthLoader=indexLoader===getMarketIndices?getMarketBreadth:async()=>null,communityLoader=rankingLoader===getRankings?getCommunity:async()=>null,minuteLoader=dailyLoader===getDailyBars?code=>getHistory(code,'minute'):null}={}){
 const holds=holdRows(account,type),size=150;
 const [benchmarkResult,groupsResult,rankingResult,gainersResult,hotResult,communityResult]=await Promise.allSettled([dailyLoader('sh000001',{limit:size}),sectorLoader({filter:s=>s.pct>0&&s.turnover>0,limit:3,size:30,sinaRelay:workspace}),rankingLoader('turnover','all',{size:30,sinaRelay:workspace}),type==='short'?rankingLoader('gainers','all',{size:30,sinaRelay:workspace}):Promise.resolve({rows:[]}),type==='short'?hotLoader():Promise.resolve({rows:[]}),communityLoader()]);
 const benchmark=benchmarkResult.status==='fulfilled'?benchmarkResult.value:[],groups=groupsResult.status==='fulfilled'?groupsResult.value:[],ranking=rankingResult.status==='fulfilled'?rankingResult.value.rows:[];
 const community=communityResult.status==='fulfilled'?communityResult.value:null,compass=sentimentCompass(community,{now:now(),hours:6});
 const stocks=new Map();
 for(const {sector,rows} of groups){const sorted=[...rows].filter(tradableName).sort((a,b)=>(b.turnover||0)-(a.turnover||0));for(const [i,s] of sorted.slice(0,4).entries())stocks.set(s.code,{code:s.code,name:s.name,sector:sector.name,sectorPct:sector.pct,sectorTime:sector.quoteTime,peerRank:i+1,peerCount:sorted.length});for(const h of holds){const i=sorted.findIndex(s=>s.code===h.code);if(i>=0&&!stocks.has(h.code))stocks.set(h.code,{code:h.code,name:h.name,sector:sector.name,sectorPct:sector.pct,sectorTime:sector.quoteTime,peerRank:i+1,peerCount:sorted.length});}}
 for(const s of (gainersResult.status==='fulfilled'?gainersResult.value.rows:[]).filter(tradableName).slice(0,8))if(!stocks.has(s.code))stocks.set(s.code,{code:s.code,name:s.name});
 for(const x of (hotResult.status==='fulfilled'?hotResult.value.rows:[]).slice(0,15)){if(stocks.has(x.code))stocks.get(x.code).hotRank=x.hotRank;else if(tradableName(x)&&x.name!==x.code)stocks.set(x.code,{code:x.code,name:x.name,hotRank:x.hotRank});}
 if(type==='short'&&compass.available)for(const x of compass.stocks.slice(0,6)){if(!stocks.has(x.code)&&x.name!==x.code&&tradableName(x))stocks.set(x.code,{code:x.code,name:x.name});}
 for(const s of ranking.filter(tradableName).slice(0,8))if(!stocks.has(s.code))stocks.set(s.code,{code:s.code,name:s.name});
 for(const s of [...SECURITIES.filter(s=>!s.halted),...holds,...extraCodes.map(c=>({code:c,name:registeredStock(account,c)?.name||c}))])if(validSymbol(s.code)&&!stocks.has(s.code))stocks.set(s.code,{code:s.code,name:s.name});
 if(type==='wave')for(const [code,e] of Object.entries(evidence).slice(0,20))if(validSymbol(code)&&typeof e?.name==='string'&&!stocks.has(code))stocks.set(code,{code,name:e.name});
 const daily={},codes=[...stocks.keys()],stats={hits:0,requests:0};
 const start=now(),today=dt(start),closed=session(start)==='closed'&&clock(start).clock>='15:05';
 const completedDate=benchmark.filter(b=>b.date<today||closed&&b.date===today).sort((a,b)=>a.date.localeCompare(b.date)).at(-1)?.date||null;
 const priority=[...new Set([...holds.map(h=>h.code),...extraCodes,...codes])].filter(c=>stocks.has(c));
 const intraday={},minuteCodes=type==='short'&&minuteLoader&&session(start)==='open'?[...new Set([...holds.map(h=>h.code),...extraCodes,...(hotResult.status==='fulfilled'?hotResult.value.rows:[]).slice(0,3).map(s=>s.code),...priority])].filter(c=>stocks.has(c)).slice(0,6):[];
 await Promise.all([workerPool(priority,8,async c=>{daily[c]=await cachedDaily(dailyLoader,c,size,completedDate,now,stats);}),workerPool(minuteCodes,3,async c=>{intraday[c]=await minuteLoader(c);})]);
 // Keep live market requests last, in parallel, so waiting for daily history cannot age quotes.
 let [qr,rr,ir,br]=await Promise.allSettled([quoteLoader(codes,{proxy}),rankLoader(codes,undefined,{workspace}),indexLoader(),type==='short'?breadthLoader().then(x=>x?{...x,checkedAt:now()}:null):Promise.resolve(null)]);
 const t=now();
 if(session(t)==='open'&&qr.status==='fulfilled'&&qr.value.quotes.some(q=>!fresh(q,t,12000))){
  [qr]=await Promise.allSettled([quoteLoader(codes,{proxy})]);
 }
 // A refresh crossing the trading-day/cutoff boundary must not authorize a buy.
 const end=now(),endClosed=session(end)==='closed'&&clock(end).clock>='15:05';
 const cutoffChanged=dt(end)!==today||closed!==endClosed;
 const quotes=Object.fromEntries((qr.status==='fulfilled'?qr.value.quotes:[]).map(q=>[q.code,q])),ranks=Object.fromEntries((rr.status==='fulfilled'?rr.value:[]).map(q=>[q.code,q]));
 for(const s of stocks.values())if(quotes[s.code]?.name&&s.name===s.code)s.name=quotes[s.code].name;
 return {stocks:[...stocks.values()],daily,benchmark,completedDate:cutoffChanged?null:completedDate,quotes,ranks,indices:ir.status==='fulfilled'?ir.value:[],breadth:br.status==='fulfilled'?br.value:null,community,evidence,intraday,warning:'分时辅助覆盖 '+Object.keys(intraday).length+'/'+minuteCodes.length+'只（优先持仓、选中标的、人气股，最多6只；不授权成交）；日K缓存命中 '+stats.hits+'／'+codes.length+'；'+(cutoffChanged?'跨交易日或收盘边界，请重新刷新；':'')+(!groups.length?'行业成分源缺失；':'')+(!ranking.length?'成交额榜缺失；':'')+(!completedDate?'基准日K缺失；':'')+'候选为有限行业、涨幅、成交额及人气样本，不是全市场遍历；人气仅用于发现，不授权买入'};
}
export function selectedActions(plan,selected){const keys=new Set(selected);return plan.rows.filter(r=>keys.has(r.code+':'+r.action)&&r.action!=='HOLD');}
export function applyShort(account,snapshot,selected,now=Date.now()){
 if(!validateState(account))return {ok:false,error:'短线账本校验失败'};
 const next=cloneState(account),initial=planStrategy(next,snapshot,'short',now),chosen=selectedActions(initial,selected),results=[];
 for(const r of chosen.sort((a,b)=>Number(b.action==='CLEAR'||b.action==='REDUCE')-Number(a.action==='CLEAR'||a.action==='REDUCE'))){
  const row=planStrategy(next,snapshot,'short',now).rows.find(x=>x.code===r.code&&x.action===r.action);
  if(!row?.executable){results.push({code:r.code,action:r.action,status:'未成交',reason:row?.gates.join('；')||'信号变化'});continue;}
  if(row.action==='OPEN'&&!registeredStock(next,row.code)){const reg=registerSecurity(next,{code:row.code,name:row.name,quoteTime:row.quoteTime});if(!reg.ok){results.push({code:r.code,status:'未成交',reason:reg.error});continue;}}
  const side=['OPEN','ADD'].includes(row.action)?'BUY':'SELL',out=executeTrade(next,{code:row.code,side,quantity:row.quantity,price:row.fillPrice,date:dt(now)});
  if(!out.ok){results.push({code:r.code,status:'未成交',reason:out.error});continue;}
  Object.assign(out.trade,{name:row.name,strategyVersion:STRATEGIES.short.version,reason:row.reason,quoteTime:new Date(row.quoteTime).toISOString(),executedAt:new Date(now).toISOString(),source:snapshot.quotes[row.code].source+' + 0.1%滑点（模拟）'});
  next.prices[row.code]={price:row.price,date:dt(now),source:snapshot.quotes[row.code].source,markedAt:row.quoteTime};
  results.push({code:r.code,action:r.action,status:'模拟已成交',reason:row.reason,tradeId:out.trade.id});
 }
 for(const k of selected.filter(k=>!chosen.some(r=>r.code+':'+r.action===k)))results.push({code:k.split(':')[0],status:'未成交',reason:'所选信号已变化'});
 next.shortPlan={...initial,results};if(results.some(r=>r.status==='模拟已成交'))delete next.shortIntent;
 if(!validateState(next))return {ok:false,error:'结果账本校验失败'};
 return {ok:true,state:next,plan:next.shortPlan,message:'模拟成交 '+results.filter(x=>x.status==='模拟已成交').length+' 笔'};
}
export function applyWave(account,snapshot,selected,now=Date.now()){
 const next=structuredClone(account),initial=planStrategy(next,snapshot,'wave',now),chosen=selectedActions(initial,selected),results=[];
 for(const r of chosen.sort((a,b)=>Number(b.action==='CLEAR'||b.action==='REDUCE')-Number(a.action==='CLEAR'||a.action==='REDUCE'))){
  const row=planStrategy(next,snapshot,'wave',now).rows.find(x=>x.code===r.code&&x.action===r.action);
  if(!row?.executable){results.push({code:r.code,action:r.action,status:'未成交',reason:row?.gates.join('；')||'信号变化'});continue;}
  const buy=['OPEN','ADD'].includes(row.action),side=buy?'BUY':'SELL',h=next.holdings[row.code],gross=round(row.fillPrice*row.quantity),fee=feeTotal(fees(side,gross));
  if(buy&&gross+fee>next.cash||!buy&&(!h||h.quantity<row.quantity||h.buyDate>=dt(now))){results.push({code:r.code,status:'未成交',reason:'资金或T+1约束'});continue;}
  const trade={id:'W'+(next.trades.length+1)+'-'+now,code:row.code,name:row.name,side,date:dt(now),quantity:row.quantity,price:row.fillPrice,gross,fee,modelId:STRATEGIES.wave.version,reason:row.reason,quoteTime:new Date(row.quoteTime).toISOString(),executedAt:new Date(now).toISOString(),source:snapshot.quotes[row.code].source+' + 0.1%滑点（模拟）'};
  if(buy){const cost=round((h?.cost||0)+gross+fee),quantity=(h?.quantity||0)+row.quantity;next.cash=round(next.cash-gross-fee);next.holdings[row.code]={...h,code:row.code,name:row.name,cost,quantity,avgCost:cost/quantity,buyDate:dt(now),lastPrice:row.price,lastPriceDate:dt(now),modelId:STRATEGIES.wave.version};}
  else{const basis=round(h.cost*row.quantity/h.quantity);trade.pnl=round(gross-fee-basis);next.cash=round(next.cash+gross-fee);if(row.quantity===h.quantity)delete next.holdings[row.code];else{h.quantity-=row.quantity;h.cost=round(h.cost-basis);h.avgCost=h.cost/h.quantity;h.lastPrice=row.price;h.lastPriceDate=dt(now);}}
  next.trades.push(trade);results.push({code:r.code,action:r.action,status:'模拟已成交',tradeId:trade.id,reason:row.reason});
 }
 for(const k of selected.filter(k=>!chosen.some(r=>r.code+':'+r.action===k)))results.push({code:k.split(':')[0],status:'未成交',reason:'所选信号已变化'});
 next.wavePlan={...initial,results};next.updatedAt=new Date(now).toISOString();return {state:next,plan:next.wavePlan,results};
}
