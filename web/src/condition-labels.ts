import type { ConditionComparison, ConditionMetric, ConditionOrder, ConditionRule, OrderSide } from "./conditional-orders";

export const conditionMetrics = {
  price: { label: "最新价", unit: "元", min: 0.01, max: 1000000 },
  dayChange: { label: "今日涨跌幅", unit: "%", min: -100, max: 10000 },
  openChange: { label: "相对开盘涨跌幅", unit: "%", min: -100, max: 10000 },
  volume: { label: "今日成交量", unit: "手", min: 0, max: 1e12 },
  turnover: { label: "今日成交额", unit: "万元", min: 0, max: 1e12 },
  turnoverRate: { label: "今日换手率", unit: "%", min: 0, max: 10000 },
  indexChange: { label: "指数涨跌幅", unit: "%", min: -100, max: 10000 },
  holdingReturn: { label: "持仓收益率", unit: "%", min: -100, max: 10000 },
  time: { label: "定时", unit: "", min: 0, max: 0 },
  trailPercent: { label: "跟踪幅度", unit: "%", min: 0.01, max: 99.99 },
  trailAmount: { label: "跟踪金额", unit: "元", min: 0.01, max: 1000000 },
} satisfies Record<ConditionMetric, { label: string; unit: string; min: number; max: number }>;

export const conditionComparisons = {
  above: { label: "达到或高于（≥）", short: "≥" },
  below: { label: "达到或低于（≤）", short: "≤" },
  crossUp: { label: "向上穿越", short: "向上穿越" },
  crossDown: { label: "向下穿越", short: "向下穿越" },
  inside: { label: "处于区间内", short: "在区间内" },
  outside: { label: "处于区间外", short: "在区间外" },
} satisfies Record<ConditionComparison, { label: string; short: string }>;

export const conditionIndexes = {
  sh000300: "沪深300",
  sh000001: "上证指数",
  sz399001: "深证成指",
  sz399006: "创业板指",
  sh000688: "科创50",
};

export const conditionPrice = (value: number) => `¥${value.toFixed(2)}`;
const displayValue = (value: number, unit: string) => unit === "元" ? conditionPrice(value)
  : `${value.toLocaleString("zh-CN", { maximumFractionDigits: 2 })}${unit === "%" ? "%" : ` ${unit}`}`;

export function conditionRuleLabel(rule: ConditionRule, side: OrderSide) {
  if (rule.metric === "time") return `${rule.at?.replace("T", " ")} 起（北京）`;
  const metric = conditionMetrics[rule.metric];
  const value = displayValue(rule.value ?? 0, metric.unit);
  if (rule.metric === "trailAmount" || rule.metric === "trailPercent") {
    return `${side === "BUY" ? "自低点反弹" : "自高点回落"} ≥ ${value}`;
  }
  const name = rule.metric === "indexChange" && rule.index ? `${conditionIndexes[rule.index as keyof typeof conditionIndexes]}涨跌幅` : metric.label;
  const comparison = conditionComparisons[rule.comparison || "above"].short;
  if ((rule.comparison === "inside" || rule.comparison === "outside") && rule.upper !== undefined) {
    return `${name} ${value}～${displayValue(rule.upper, metric.unit)}${rule.comparison === "inside" ? "内" : "外"}`;
  }
  return `${name} ${comparison} ${value}`;
}

export function conditionGroupLabel(order: ConditionOrder) {
  const trigger = order.trigger;
  if (!trigger || trigger.rules.length < 2) return "";
  const [first, second] = trigger.rules;
  if (order.side === "SELL" && trigger.match === "any" && trigger.rules.length === 2 && first.metric === second.metric &&
    (first.metric === "price" || first.metric === "holdingReturn") && first.comparison === "above" && second.comparison === "below" &&
    (first.value ?? 0) > (second.value ?? 0)) return "止盈止损";
  return trigger.match === "all" ? "全部满足" : "任一满足";
}
