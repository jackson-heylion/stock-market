import { STORAGE_KEY } from './engine.js';
const response = await fetch('/api/account', { cache: 'no-store' });
if (!response.ok) throw new Error('数据库账本读取失败，请刷新研究台');
const documentState = await response.json();
// 首次进入数据库研究台时，额外保留同源旧账本副本，不自动上传旧数据。
const previous = localStorage.getItem(STORAGE_KEY);
if (previous && !localStorage.getItem('jianwei-cloud-initialized')) localStorage.setItem('jianwei-before-cloud-backup', previous);
localStorage.setItem(STORAGE_KEY, documentState.stateJson);
localStorage.setItem('jianwei-cloud-initialized', '1');
globalThis.__JIANWEI_DATABASE__ = true;
const options = new URLSearchParams(location.search);
if (options.get('theme')) localStorage.setItem('stock-market-theme-v1', options.get('theme'));
if (options.get('embedded') === '1') document.documentElement.dataset.embedded = 'true';
const application = await import('./app.js');
await application.ready;
const page = options.get('page');
if (page) document.querySelector(`[data-page="${CSS.escape(page)}"]`)?.click();
if (page === 'charts' && /^(60|68|00|30)\d{4}$/.test(options.get('code') || '')) {
  const button = document.createElement('button');
  button.dataset.action = 'open-external-chart'; button.dataset.code = options.get('code'); button.hidden = true;
  document.body.append(button); button.click(); button.remove();
}
if (options.get('account') === 'wave') document.querySelector('[data-action="account-switch"][data-value="robot"]')?.click();
document.querySelectorAll('.sidebar-bottom small').forEach(el => { el.textContent = '无券商连接 · 数据库账本'; });
