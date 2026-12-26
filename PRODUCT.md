# 见微

<!-- impeccable:product-schema 1 -->

## Platform
web

## Stack
用户指定 Go + SQLite，前端选型交由本次实现决定，完成后发布 Sites。采用 React 19、TypeScript、Vite、Tailwind CSS 4。Go 原生服务使用 SQLite；Sites 使用 Go WebAssembly 和基于 SQLite 的 Cloudflare D1。

## Users
个人 A 股市场研究者，查看账户资产、跟踪持仓并进行模拟交易。用户确认资产与持仓优先。

## Product Purpose
把资产、持仓、模拟下单和研究证据放到同一工作台。成功流程是查看持仓、完成模拟下单、刷新后仍能读取数据库账本。

## Capabilities and Constraints
保留现有行情、图表、雷达、短线与波段策略、研究和数据健康功能。100 万初始模拟本金、费用、整手与 T+1 约束沿用现有引擎。初始价格是 2026-11-19 历史快照，不冒充实时行情。波段只读账本仍由原有 GitHub 流程维护。公开行情故障明确显示，不生成虚构价格。无真实券商及资金连接。

## Brand Commitments
保留“见微”名称、中文界面和 A 股红涨绿跌。用户确认深色工作台和资产持仓优先的布局。

## Evidence on Hand
原仓库 seed.js、engine.js、data/ 及各研究模块是功能和数据来源。改造前现有 215 个测试通过。浏览器旧账本需要显式导入，不自动覆盖数据库。
