---
name: 见微市场研究工作台
description: 以资产与持仓为中心的深色研究工作台
colors:
  primary: "#92c9b3"
  background: "#10171d"
  rail: "#121d24"
  surface: "#172128"
  surface-hover: "#1e2b32"
  text: "#ecf0f2"
  muted: "#a2afb8"
  line: "#2a363d"
  positive: "#f1888b"
  negative: "#78c5a5"
typography:
  headline:
    fontFamily: "-apple-system, BlinkMacSystemFont, PingFang SC, Microsoft YaHei, sans-serif"
    fontSize: "1.65rem"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "-0.025em"
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, PingFang SC, Microsoft YaHei, sans-serif"
    fontSize: "1rem"
    lineHeight: 1.5
  label:
    fontSize: "0.875rem"
    fontWeight: 500
rounded:
  control: "6px"
  panel: "12px"
spacing:
  small: "8px"
  medium: "16px"
  panel: "24px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "#102c21"
    rounded: "{rounded.control}"
    height: "36px"
    padding: "0 13px"
  button-outline:
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    height: "36px"
    padding: "0 13px"
---

# Design System: 见微

## Overview

**Creative North Star: "研究手册索引"**

青黑背景承载长时间查看的数据，鼠尾草绿表示可执行动作和当前选择。布局优先说明账户状态，再提供持仓与研究入口。

**Key Characteristics:**
- 资产与持仓优先。
- 数据对齐，来源可查。
- 深浅主题共享同一层级。

## Colors

**The State Color Rule.** 红色只表达上涨、盈利或风险拒绝，绿色表达下跌；动作与选择使用独立的主色语义。图表现金序列使用灰蓝。

亮色主题以白色表面和冷灰背景承载内容，主色加深，红涨绿跌保持不变。所有实际颜色由 `web/src/style.css` 的语义变量控制。

## Typography

中文使用系统无衬线字体，金额采用等宽数字特性，主要证券名称与表头至少 14px。账户资产数字随容器宽度变化，辅助元数据保持 12px 以上。

## Layout

桌面使用固定侧栏、顶部搜索和可滚动工作区。760px 以下使用抽屉导航，关闭时隐藏并移出键盘焦点。长表格在自身容器横向滚动，证券名称列固定。

**The Data Boundary Rule.** 表格样式限定在数据表容器，图表库内部元素不继承表格布局。

## Elevation & Depth

主要分区由背景色和分隔线区分。阴影只用于受保护的下单弹窗与通知；常规数据区域不使用发光边缘。

## Shapes

控件采用小圆角，数据分区使用更大的圆角。状态标记和交易方向标签保持紧凑，不能压过数字。

## Components

按钮、弹窗采用 shadcn/ui 的本地组件组织方式，Radix 提供焦点与对话框行为。图表使用 Lightweight Charts，按真实历史数据绘制。模拟下单显示源端时间，休市或报价无效时禁用确认。

## Do's and Don'ts

- Do 把实际使用的价格来源显示清楚。
- Do 保持金额右对齐、证券身份左对齐。
- Don't 把数据缺失画成零值或合成价格。
- Don't 用亮色装饰代替涨跌、风险和选择的语义。
