const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=t=>Number.isFinite(t)?new Date(t).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'--';
const color={strong:'up',risk:'down',warn:'compass-row-note',observe:'muted'};
export function renderIntradaySignals(result,{enabled=true,loading=false,expired=false,marketOpen=false}={}){
 const r=result,events=r?.events||[],current=marketOpen&&r?.fresh&&!expired;
 const state=!r?'等待分时行情':!r.available?'样本不足':current?r.phase:'历史参考 · '+r.phase;
 const recent=events.slice(-12).reverse();
 return '<section class="intraday-panel" data-testid="intraday-signals"><div class="panel-head"><div><h3>分时量价信号 <span class="'+(current?'':'muted')+'">'+esc(state)+'</span></h3><p>'+esc(r?.source||'尚无有效分钟数据')+' · '+esc(r?.date||'--')+' · 完整分钟 '+(r?.bars??0)+' · 确认截止 '+fmt(r?.asOf)+'</p></div><button class="btn mini '+(enabled?'primary':'subtle')+'" data-action="minute-signals-toggle" aria-pressed="'+enabled+'">'+(enabled?'隐藏图上标记':'显示图上标记')+'</button></div>'+
 '<div class="chart-keys"><span class="up">● 转强确认</span><span class="down">● 风险预警</span><span class="compass-row-note">● 分歧</span><span class="muted">● 观察</span></div>'+
 '<p class="hint">'+(loading?'正在刷新；':'')+(r?.limit?'理论涨停参考 ¥'+r.limit.toFixed(2)+'；':'理论涨停价未核验；')+'有效量 '+(r?.validVolume??0)+' / 均价 '+(r?.validAvg??0)+'；分钟收盘代理，不核验封单或主动买卖。'+(current?'':' 当前不作为实时策略证据。')+'</p>'+
 '<div class="intraday-events workspace-feed">'+(recent.length?recent.map(v=>'<article class="intraday-event"><time>'+fmt(v.confirmedAt)+'</time><div><strong class="'+color[v.tone]+'">'+esc(v.label)+'</strong> <small>¥'+v.price.toFixed(2)+' · '+esc(v.models.join(' / '))+'</small><p>'+esc(v.detail)+'</p></div></article>').join(''):'<p class="hint">暂无确认信号；缺少完整量价窗口时不猜测。</p>')+'</div>'+
 '<details><summary>识别规则与适用范围 · '+esc(r?.version||'MINUTE-v1')+'</summary><p>只用已结束分钟，保守按分钟标签后一分钟、且早于实际请求开始时点确认；历史回顾的确认时间是形态最早可判定时点，不是实际收到信号的时间；午休、缺失分钟和重复时间不连接。开板量≥此前5分钟均量3倍；回封价持续需开板至少5分钟、累计量≥基线5倍且连续3分钟收于理论涨停价；缩量回踩需3分钟均量≤上涨段60%，再次放量突破才确认；滞涨比较相邻5分钟量价窗口；反弹高点在后续一分钟确认。信号去重间隔5分钟，列表显示最近12条（共'+events.length+'条），图上标记对应原始分钟，提示时间为确认时间。参数未经历史分钟回测，仅供研究，不自动下单。</p></details></section>';
}
