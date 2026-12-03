# 见微 · 市场研究工作台

Go + SQLite 驱动的 A 股模拟交易工作台。新版首页优先展示资产和持仓，前端采用 React 19、TypeScript、Vite、Tailwind CSS 4、Radix/shadcn/ui 组件模式、TanStack Query 和 Lightweight Charts。

网站地址：[见微](https://jianwei-market-lab.heylion.chatgpt.site)（由 Sites 发布后生效）。新 Site 沿用默认的个人私有访问权限。

## 启动

需要 Node.js 22.12+、Go 1.24+ 和支持 CGO 的本地编译工具链。

```bash
npm ci
npm run build
npm run dev:server
# http://127.0.0.1:8788
```

`GO_BINARY` 可指定 Go 可执行文件。启动脚本优先使用本机已有的 `~/sdk/go1.26.11/bin/go`，否则使用 PATH 上的 Go。数据库默认位于 `backend/.cache/jianwei.db`，可用 `DATABASE_PATH` 指定绝对路径。数据库文件、依赖与构建产物不提交 Git。

修改工作台时先运行后端，再运行 `npm run dev`，访问 Vite 打印的地址。所有工作台页面由 `npm run build` 统一打包。

## 存储与兼容

- 原生服务：Go `net/http` → Service → GORM Repository → SQLite。
- Sites：同一 Go 业务代码编译为 WebAssembly，在 Cloudflare Workers 运行，GORM 通过 D1 驱动访问基于 SQLite 的 Cloudflare D1。Worker JavaScript 负责托管资源和公开快照转发。
- 模拟现金、成交和研究扩展保存在同一账本行，使用版本号条件更新，单条 SQLite 写入保证原子性。重复订单使用幂等编号，失败或过期版本不会覆盖其他页面的账本。
- 持仓投影由成交重建，持仓和成交流水都由数据库分页。兼容原版 JSON 格式，保留策略计划、执行档案与成交来源。
- 行情、雷达、策略、基本面和个股研究都在同一工作台内运行，复用原有研究模块。短线账本统一通过 Go API 保存。波段账户由 GitHub 流程维护，在工作台只读查看。
- Go 服务读取腾讯公开报价和新浪备用榜单。历史资产根据真实模拟成交和未复权日线收盘价重放。缺少行情的日期留空。
- 托管研究页读取原有 GitHub Pages 的公开快照，继续受益于仓库已有采集流程；源端不可达时使用构建时副本，仍按文件内真实时间识别时效。原版 GitHub Pages 保持其浏览器存储模式。

旧浏览器账本需确认后才会写入数据库。同一网址保存过旧账本时，在“账户设置”点击“读取此浏览器的旧账本”。如果旧账本在 GitHub Pages 等其他网址，先在原页面导出 JSON，再到新版“账户设置”选择文件。两种方式都会先显示成交笔数和可用资金，核对后再替换。旧 80 万本金账本沿用原版迁移规则，增加 20 万元现金并保留历史成交。

导入同时兼容旧版 `{kind: "stock-market-paper-v1", state: ...}` 导出文件和新版直接包含账本的 JSON。请使用原来的浏览器和原网站地址导出，跨域名无法直接读取旧站浏览器存储。导入只迁移短线账本；行情中心自选与最近访问、主题、界面偏好、自定义标杆、人工基本面笔记及独立研究缓存仍在各自浏览器存储中，不包含在短线账本导出文件里。

## 研究工具

- 「自选与提醒」可创建自选分组，也可复制当前浏览器的原有自选。打开可见工作台时，每 30 秒核验一次连续交易行情。每条到价规则触发一次，可标为已读或重新启用。
- 「条件单」支持价格触及、穿越和区间，今日或开盘涨跌幅、成交量、成交额、换手率、指数联动、持仓收益率和定时。可要求全部或任一条件满足，也可用止盈止损、反弹买入或回落卖出模板。跟踪价从创建后的有效报价开始记录。
- 工作台页面可见时每 15 秒核验连续交易报价，触发后按有效报价尝试成交，核验资金和 T+1。条件、跟踪进度与结果保存在 SQLite，导入或恢复账本会撤销待触发条件单。
- 「个股对比」同图显示最多四只沪深证券的前复权收益曲线。「账户基准对比」将短线账户收盘权益与沪深 300 或上证指数对齐，显示区间收益、超额收益和可核验回撤。两者在同一个起始交易日归零。
- 「成交流水」每笔模拟成交可添加复盘笔记和标签。自选分组、到价规则和成交复盘存入 SQLite 的 `workspace_profiles`，可在同一站点刷新后继续查看。

## 模拟交易

初始本金 100 万元，初始持仓和参考价沿用 `seed.js` 的 **2026-11-19 历史收盘快照**。英力特标记停牌，不生成初始成交。

模拟下单要求连续交易时段、15 秒内源端报价、证券身份与昨收有效，并复核预览价格偏差、资金、整手、科创板最低数量和 T+1。休市时只能查看参考价。模拟佣金万分之 2.5、最低 5 元；过户费十万分之一双向收取；卖出印花税万分之五。已有持仓不会因当日加仓而全部冻结。

不连接券商和真实资金，不模拟真实撮合、排队及滑点可成交性。公开行情可能延迟或中断，仅用于研究和模拟。

## API

| 接口 | 用途 |
| --- | --- |
| `GET /api/health` | 检查 Go 运行方式及数据库 |
| `GET /api/account` | 读取兼容账本与版本 |
| `PUT /api/account` | 校验并按版本保存或导入账本 |
| `GET /api/holdings?page=1` | 数据库分页持仓，每页 10 只 |
| `GET /api/trades?page=1&pageSize=25&side=BUY` | 数据库分页成交 |
| `POST /api/orders` | 按实时参考报价进行幂等模拟下单 |
| `GET /api/quotes?codes=601133,sh000001` | 公开行情报价 |
| `GET /api/market-rankings/sina?page=1&num=30&sort=changepercent&asc=0&node=hs_a` | 新浪公开行情榜单 |
| `GET /api/history?code=601133` | 最近最多 250 个交易日未复权日线 |

## 检查与发布

```bash
npm test
npm run check
npm run typecheck
npm run test:go
npm run build
npx wrangler d1 migrations apply DB --local
npx wrangler dev --port 8790
```

Go 测试使用真实 SQLite，覆盖现金与成交原子保存、费用、幂等与并发重复请求、过期版本、资金不足、整手、T+1、报价失效、休市、涨跌停过滤及数据库分页。原有 JavaScript 测试继续保留。

Sites 身份在 `.openai/hosting.json`。发布产物为 `dist/client` 的资源、`dist/server/index.js` 和 Go Wasm 模块；D1 表结构由 `db/schema.ts` 及 `drizzle/` 迁移管理，托管发布应用迁移。本地与线上数据库独立，测试账本不会作为数据文件上传。

完整的原版功能说明见 [历史功能记录](docs/legacy-features.md)。产品约束见 [PRODUCT.md](PRODUCT.md)，新版界面规范见 [DESIGN.md](DESIGN.md)。
