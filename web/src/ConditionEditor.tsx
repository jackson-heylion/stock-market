import { useRef, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { createCondition, type ConditionComparison, type ConditionMetric, type ConditionRule, type ConditionTrigger, type OrderSide } from "./conditional-orders";
import { conditionComparisons, conditionIndexes, conditionMetrics } from "./condition-labels";
import { SymbolSearch, findSymbols } from "./components/SymbolSearch";
import { Button, Dialog, cn } from "./components/ui";
import type { ResearchSymbol } from "./workspace";

type Template = "rules" | "bracket" | "trail";
interface DraftRule {
  /** 区分表单中的各条条件。 */ id: number;
  /** 当前选择的指标。 */ metric: ConditionMetric;
  /** 数值比较方式。 */ comparison: ConditionComparison;
  /** 阈值或区间下限的输入文本。 */ target: string;
  /** 区间上限的输入文本。 */ upper: string;
  /** 定时的北京时间。 */ at: string;
  /** 指数涨跌幅监控的指数。 */ index: keyof typeof conditionIndexes;
}

const templates: { id: Template; title: string }[] = [
  { id: "rules", title: "单条或组合" }, { id: "bracket", title: "止盈止损" }, { id: "trail", title: "跟踪触发" },
];
const numericComparisons: ConditionComparison[] = ["above", "below"];
const isRange = (comparison: ConditionComparison) => comparison === "inside" || comparison === "outside";
const isTrailing = (metric: ConditionMetric) => metric === "trailPercent" || metric === "trailAmount";

function earliestExpiry() {
  const beijing = new Date(Date.now() + 8 * 3600000);
  if (beijing.getUTCHours() >= 15) beijing.setUTCDate(beijing.getUTCDate() + 1);
  while (beijing.getUTCDay() === 0 || beijing.getUTCDay() === 6) beijing.setUTCDate(beijing.getUTCDate() + 1);
  return beijing.toISOString().slice(0, 10);
}

const draftRule = (id: number, comparison: ConditionComparison): DraftRule => ({
  id, metric: "price", comparison, target: "", upper: "", at: "", index: "sh000300",
});

function serializeRule(draft: DraftRule): ConditionRule {
  const { metric, comparison } = draft;
  if (metric === "time") return { metric, at: draft.at };
  const value = Number(draft.target);
  if (isTrailing(metric)) return { metric, value };
  const rule: ConditionRule = { metric, comparison, value };
  if (metric === "indexChange") rule.index = draft.index;
  if (isRange(comparison)) rule.upper = Number(draft.upper);
  return rule;
}

export default function ConditionEditor({ initialCode, initialSymbol, initialSide, close, onCreated }: {
  initialCode?: string;
  initialSymbol?: ResearchSymbol;
  initialSide?: OrderSide;
  close: () => void;
  onCreated: () => void;
}) {
  const [selected, setSelected] = useState(initialSymbol);
  const [searching, setSearching] = useState(!initialSymbol && !initialCode);
  const [side, setSide] = useState<OrderSide>(initialSide || "BUY");
  const [template, setTemplate] = useState<Template>("rules");
  const [match, setMatch] = useState<ConditionTrigger["match"]>("all");
  const [rules, setRules] = useState(() => [draftRule(1, initialSide === "SELL" ? "above" : "below")]);
  const nextID = useRef(2);
  const [bracket, setBracket] = useState<{ metric: "price" | "holdingReturn"; profit: string; loss: string }>({ metric: "holdingReturn", profit: "", loss: "" });
  const [trail, setTrail] = useState<{ metric: "trailPercent" | "trailAmount"; distance: string }>({ metric: "trailPercent", distance: "" });
  const [quantity, setQuantity] = useState("");
  const [validUntil, setValidUntil] = useState(earliestExpiry);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lastRequest = useRef<{ body: string; id: string } | null>(null);
  const lookup = useQuery({
    queryKey: ["research-symbols", initialCode], queryFn: () => findSymbols(initialCode || ""),
    enabled: !!initialCode && !initialSymbol, staleTime: 300000, retry: false,
  });
  const symbol = selected || initialSymbol || lookup.data?.find(item => item.code === initialCode);
  const orderSide = template === "bracket" ? "SELL" : side;
  const minimum = orderSide === "BUY" && symbol?.code.startsWith("688") ? 200 : 100;
  const trailingHint = side === "BUY" ? "从建单后观察到的最低价反弹时买入。" : "从建单后观察到的最高价回落时卖出。";

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!symbol || busy) return;
    setError("");
    let trigger: ConditionTrigger;
    if (template === "bracket") {
      const profit = Number(bracket.profit);
      const loss = bracket.metric === "price" ? Number(bracket.loss) : -Number(bracket.loss);
      if (profit <= loss) {
        setError("止盈价须高于止损价。");
        return;
      }
      trigger = { match: "any", rules: [
        { metric: bracket.metric, comparison: "above", value: profit },
        { metric: bracket.metric, comparison: "below", value: loss },
      ] };
    } else if (template === "trail") {
      trigger = { match: "all", rules: [{ metric: trail.metric, value: Number(trail.distance) }] };
    } else {
      const conditions = rules.map(serializeRule);
      if (conditions.some(rule => rule.upper !== undefined && rule.upper <= (rule.value ?? 0))) {
        setError("价格区间的上限须高于下限。");
        return;
      }
      trigger = { match: conditions.length === 1 ? "all" : match, rules: conditions };
    }
    const input = { code: symbol.code, name: symbol.name, side: orderSide, quantity: Number(quantity), validUntil, trigger };
    const body = JSON.stringify(input);
    if (lastRequest.current?.body !== body) lastRequest.current = { body, id: crypto.randomUUID() };
    setBusy(true);
    try {
      await createCondition({ ...input, id: lastRequest.current.id });
      onCreated();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "创建失败，请重试");
    } finally { setBusy(false); }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) close(); }} title="新建模拟条件单" contentClassName="condition-dialog"
      description="条件满足时，按当时的有效报价尝试模拟成交。">
      {symbol && <div className="alert-editor-symbol condition-selection">
        <span><strong>{symbol.name}</strong><small>{symbol.code}</small></span>
        <Button type="button" size="small" variant="ghost" disabled={busy} onClick={() => setSearching(!searching)}>
          {searching ? "收起搜索" : "更换证券"}
        </Button>
      </div>}
      {!symbol && lookup.isFetching ? <p className="tool-status">正在读取证券…</p>
        : (searching || !symbol) && <SymbolSearch onSelect={item => { setSelected(item); setSearching(false); }} selected={symbol ? [symbol.code] : []} />}
      <form className="tool-form condition-editor" onSubmit={submit}>
        <div className="segmented-control condition-templates" role="group" aria-label="条件单类型">
          {templates.map(item => <button key={item.id} type="button" aria-pressed={template === item.id}
            className={cn(template === item.id && "selected")} disabled={busy} onClick={() => { setTemplate(item.id); setError(""); }}>
            {item.title}
          </button>)}
        </div>
        {template !== "bracket" && <div className="segmented-control order-sides" role="group" aria-label="模拟方向">
          <button type="button" aria-pressed={side === "BUY"} className={cn(side === "BUY" && "selected up")} disabled={busy} onClick={() => setSide("BUY")}>买入</button>
          <button type="button" aria-pressed={side === "SELL"} className={cn(side === "SELL" && "selected down")} disabled={busy} onClick={() => setSide("SELL")}>卖出</button>
        </div>}
        {template === "rules" && <div className="condition-rule-list">
          {rules.length > 1 && <label className="condition-rule-logic">组合规则<select value={match} disabled={busy}
            onChange={event => setMatch(event.target.value === "any" ? "any" : "all")}>
            <option value="all">全部满足</option><option value="any">任一满足</option>
          </select></label>}
          {rules.map((rule, i) => <RuleFields key={rule.id} rule={rule} position={i + 1} multiple={rules.length > 1}
            busy={busy} validUntil={validUntil} onChange={next => setRules(items => items.map(item => item.id === rule.id ? next : item))}
            onRemove={() => setRules(items => items.filter(item => item.id !== rule.id))} />)}
          <Button type="button" size="small" variant="outline" disabled={busy || rules.length >= 6}
            onClick={() => {
              const added = draftRule(nextID.current++, "above");
              setRules(items => [...items, added]);
            }}><Plus size={15} />添加条件</Button>
        </div>}
        {template === "bracket" && <div className="condition-rule-card">
          <label>止盈止损依据<select value={bracket.metric} disabled={busy} onChange={event => setBracket({
            metric: event.target.value === "price" ? "price" : "holdingReturn", profit: "", loss: "",
          })}><option value="holdingReturn">持仓收益率</option><option value="price">最新价</option></select></label>
          <div className="two-fields">
            <label>{bracket.metric === "price" ? "止盈价（元）" : "止盈收益率（%）"}
              <input type="number" inputMode="decimal" step="0.01" min="0.01" max={conditionMetrics[bracket.metric].max}
                required disabled={busy} value={bracket.profit} onChange={event => setBracket({ ...bracket, profit: event.target.value })} />
            </label>
            <label>{bracket.metric === "price" ? "止损价（元）" : "止损亏损率（%）"}
              <input type="number" inputMode="decimal" step="0.01" min="0.01" max={bracket.metric === "price" ? 1000000 : 100}
                required disabled={busy} value={bracket.loss} onChange={event => setBracket({ ...bracket, loss: event.target.value })} />
            </label>
          </div>
          <small className="muted">先满足的一侧触发卖出。{bracket.metric === "holdingReturn" ? "收益率按持仓平均成本计算。" : ""}</small>
        </div>}
        {template === "trail" && <div className="condition-rule-card">
          <div className="two-fields">
            <label>跟踪方式<select value={trail.metric} disabled={busy} onChange={event => setTrail({
              metric: event.target.value === "trailAmount" ? "trailAmount" : "trailPercent", distance: "",
            })}><option value="trailPercent">按百分比</option><option value="trailAmount">按金额</option></select></label>
            <label>{side === "BUY" ? "反弹" : "回落"}{trail.metric === "trailPercent" ? "幅度（%）" : "金额（元）"}
              <input type="number" inputMode="decimal" step="0.01" min="0.01" max={conditionMetrics[trail.metric].max}
                required disabled={busy} value={trail.distance} onChange={event => setTrail({ ...trail, distance: event.target.value })} />
            </label>
          </div>
          <small className="muted">{trailingHint}</small>
        </div>}
        <div className="two-fields">
          <label>{template === "bracket" ? "卖出数量（股）" : "数量（股）"}<input type="number" required min={minimum} max="1000000000" step="100" inputMode="numeric" disabled={busy}
            value={quantity} placeholder={String(minimum)} onChange={event => setQuantity(event.target.value)} /></label>
          <label>有效日期<input type="date" required min={earliestExpiry()} value={validUntil} disabled={busy}
            onChange={event => setValidUntil(event.target.value)} /></label>
        </div>
        <small className="muted">有效日北京时间 15:00 到期。触发时核验资金和 T+1。</small>
        {error && <p className="inline-error" role="alert">{error}</p>}
        <Button className="condition-submit" type="submit" disabled={!symbol || busy}>{busy ? "保存中…" : "保存模拟条件单"}</Button>
      </form>
    </Dialog>
  );
}

function RuleFields({ rule, position, multiple, busy, validUntil, onChange, onRemove }: {
  rule: DraftRule;
  position: number;
  multiple: boolean;
  busy: boolean;
  validUntil: string;
  onChange: (rule: DraftRule) => void;
  onRemove: () => void;
}) {
  const metric = conditionMetrics[rule.metric];
  const time = rule.metric === "time";
  const trailing = isTrailing(rule.metric);
  const range = isRange(rule.comparison);
  const comparisons = rule.metric === "price" ? Object.keys(conditionComparisons) as ConditionComparison[] : numericComparisons;
  const inline = !time && !trailing && !range && rule.metric !== "indexChange";

  return <fieldset className={cn("condition-rule-card", inline && "condition-rule-inline")} disabled={busy}>
    <legend className="sr-only">条件 {position}</legend>
    {multiple && <div className="condition-rule-header">
      <strong>条件 {position}</strong><Button type="button" variant="ghost" size="icon" aria-label={`移除条件 ${position}`} onClick={onRemove}><Trash2 size={15} /></Button>
    </div>}
    <div className="two-fields">
      <label>触发指标<select value={rule.metric} onChange={event => {
        const metric = event.target.value as ConditionMetric;
        onChange({ ...draftRule(rule.id, "above"), metric });
      }}>
        {Object.entries(conditionMetrics).map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}
      </select></label>
      {time ? <label>触发时间（北京）<input type="datetime-local" required value={rule.at} max={`${validUntil}T14:59`}
        onChange={event => onChange({ ...rule, at: event.target.value })} /></label>
        : trailing ? <label>跟踪阈值（{metric.unit}）<RuleNumber rule={rule} label="target" onChange={onChange} /></label>
          : <label>比较方式<select value={rule.comparison} onChange={event => onChange({ ...rule, comparison: event.target.value as ConditionComparison })}>
            {comparisons.map(key => <option key={key} value={key}>{conditionComparisons[key].label}</option>)}
          </select></label>}
    </div>
    {!time && !trailing && <div className="two-fields">
      {rule.metric === "indexChange" && <label>指数<select value={rule.index} onChange={event => onChange({ ...rule, index: event.target.value as DraftRule["index"] })}>
        {Object.entries(conditionIndexes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>}
      <label>{range ? "区间下限" : "阈值"}（{metric.unit}）<RuleNumber rule={rule} label="target" onChange={onChange} /></label>
      {range && <label>区间上限（元）<RuleNumber rule={rule} label="upper" onChange={onChange} /></label>}
    </div>}
    {time && <small className="muted">从该时刻起，等待首个连续交易时段的有效报价。</small>}
  </fieldset>;
}

function RuleNumber({ rule, label, onChange }: { rule: DraftRule; label: "target" | "upper"; onChange: (rule: DraftRule) => void }) {
  const metric = conditionMetrics[rule.metric];
  return <input type="number" step="0.01" inputMode="decimal" min={metric.min} max={metric.max}
    value={rule[label]} required onChange={event => onChange({ ...rule, [label]: event.target.value })} />;
}
