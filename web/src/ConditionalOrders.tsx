import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, ListFilter, Plus, RefreshCw } from "lucide-react";
import { Button, cn } from "./components/ui";
import ConditionEditor from "./ConditionEditor";
import { conditionGroupLabel, conditionPrice, conditionRuleLabel } from "./condition-labels";
import {
  cancelCondition, conditionPageQuery, conditionQueryKey,
  type ConditionOrder, type ConditionTab, type OrderSide, type useConditionCheck,
} from "./conditional-orders";
import type { ResearchSymbol } from "./workspace";

const statusLabels: Record<ConditionOrder["status"], string> = {
  pending: "待触发", filled: "已成交", rejected: "未成交", expired: "已到期", cancelled: "已撤销",
};
const shares = (value: number) => `${value.toLocaleString("zh-CN")} 股`;
const dateTime = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
});

export default function ConditionalOrders({ initialCode, initialSymbol, initialSide, notify, openChart, check }: {
  initialCode?: string;
  initialSymbol?: ResearchSymbol;
  initialSide?: OrderSide;
  notify: (message: string) => void;
  openChart: (code: string) => void;
  check: ReturnType<typeof useConditionCheck>["check"];
}) {
  const client = useQueryClient();
  const [editor, setEditor] = useState<"blank" | "prefilled" | null>(initialCode || initialSide ? "prefilled" : null);
  const [tab, setTab] = useState<ConditionTab>("pending");
  const [page, setPage] = useState(1);
  const [checking, setChecking] = useState(false);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const query = useQuery(conditionPageQuery(tab, page));
  const total = query.data?.total || 0;
  const maxPage = Math.max(1, Math.ceil(total / (query.data?.pageSize || 20)));

  function chooseTab(next: ConditionTab) {
    setTab(next);
    setPage(1);
    setError("");
    setMessage("");
  }
  async function checkNow() {
    setChecking(true);
    setError("");
    setMessage("");
    try {
      const result = await check();
      setMessage(!result.trading ? "当前处于非连续交易时段。到期记录已核验。" : result.checked
        ? `已核验 ${result.checked} 笔条件单。` : "等待有效报价或指标数据。");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "核验失败，请重试");
    } finally { setChecking(false); }
  }
  async function cancel(order: ConditionOrder) {
    setCancelling(order.id);
    setError("");
    try {
      const result = await cancelCondition(order.id);
      void client.invalidateQueries({ queryKey: conditionQueryKey });
      notify(`${order.name} 条件单${statusLabels[result.order.status]}`);
    } catch (cause) {
      void client.invalidateQueries({ queryKey: conditionQueryKey });
      setError(cause instanceof Error ? cause.message : "撤销失败，请重试");
    } finally { setCancelling(null); }
  }

  return (
    <section className="tool-surface condition-surface" aria-label="模拟条件单">
      <div className="tool-toolbar condition-toolbar">
        <nav className="route-tabs condition-tabs" aria-label="条件单状态">
          <button aria-pressed={tab === "pending"} onClick={() => chooseTab("pending")}>待触发</button>
          <button aria-pressed={tab === "closed"} onClick={() => chooseTab("closed")}>已结束</button>
        </nav>
        <div className="tool-actions">
          <Button variant="outline" disabled={checking || tab !== "pending" || !total} onClick={() => void checkNow()}>
            <RefreshCw size={15} className={checking ? "spin" : ""} />立即核验
          </Button>
          <Button onClick={() => setEditor("blank")}><Plus size={17} />新建条件单</Button>
        </div>
      </div>
      {error && <p className="inline-error tool-message" role="alert">{error}</p>}
      {query.isPending ? <p className="tool-status tool-message" role="status">正在读取条件单…</p>
        : query.isError ? <div className="tool-chart-placeholder watch-empty" role="alert">
          <p>{query.error.message}</p><Button variant="outline" onClick={() => void query.refetch()}>重新读取</Button>
        </div>
          : query.data.items.length ? (
            <div className="tool-table-scroll">
              <table className="tool-table condition-table" aria-label={tab === "pending" ? "待触发条件单" : "已结束条件单"}>
                <thead><tr>
                  <th scope="col">证券</th><th scope="col">方向与数量</th><th scope="col">触发条件</th>
                  <th scope="col">有效至</th><th scope="col">状态</th><th scope="col">{tab === "pending" ? "操作" : "结果"}</th>
                </tr></thead>
                <tbody>{query.data.items.map(order => <tr key={order.id}>
                  <th scope="row"><button className="text-link condition-symbol" onClick={() => openChart(order.code)}>
                    {order.name}<small>{order.code}</small>
                  </button></th>
                  <td className="condition-side"><span className={order.side === "BUY" ? "up" : "down"}>{order.side === "BUY" ? "买入" : "卖出"}</span> {shares(order.quantity)}</td>
                  <td className="condition-target"><ConditionSummary order={order} /></td>
                  <td className="condition-date"><span className="condition-mobile-label">有效至 </span>{order.validUntil}</td>
                  <td className="condition-status"><span className={cn("tool-badge", order.status === "pending" && "alert-new")}>{statusLabels[order.status]}</span></td>
                  <td className="condition-result">
                    {order.status === "pending" ? <Button variant="ghost" size="small" disabled={cancelling !== null} onClick={() => void cancel(order)}>
                      {cancelling === order.id ? "撤销中…" : "撤销"}
                    </Button> : <div className="alert-result">
                      {order.triggerPrice !== undefined && <span>{order.status === "filled" ? "成交" : "触发"} {conditionPrice(order.triggerPrice)}</span>}
                      {order.reason && <span className="condition-reason">{order.reason}</span>}
                      <small>{dateTime.format(order.updatedAt)}</small>
                    </div>}
                  </td>
                </tr>)}</tbody>
              </table>
            </div>
          ) : <div className="tool-chart-placeholder watch-empty"><ListFilter size={21} aria-hidden="true" />
            {page > 1 ? "本页暂无记录" : tab === "pending" ? "暂无待触发条件单" : "暂无已结束条件单"}
          </div>}
      <footer className="tool-footnote condition-footer">
        <span role="status">{message || "页面可见时每 15 秒核验，连续交易时段按有效报价模拟成交。"}</span>
        {(maxPage > 1 || page > 1) && <div className="tool-inline">
          <Button variant="outline" size="icon" aria-label="上一页" disabled={page === 1 || query.isFetching} onClick={() => setPage(page - 1)}><ChevronLeft size={16} /></Button>
          <span>第 {page} 页</span>
          <Button variant="outline" size="icon" aria-label="下一页" disabled={page >= maxPage || query.isFetching} onClick={() => setPage(page + 1)}><ChevronRight size={16} /></Button>
        </div>}
      </footer>
      {editor && <ConditionEditor initialCode={editor === "prefilled" ? initialCode : undefined}
        initialSymbol={editor === "prefilled" ? initialSymbol : undefined} initialSide={editor === "prefilled" ? initialSide : undefined}
        close={() => setEditor(null)} onCreated={() => {
          void client.invalidateQueries({ queryKey: conditionQueryKey });
          chooseTab("pending");
          notify("条件单已创建");
          setEditor(null);
        }} />}
    </section>
  );
}

function ConditionSummary({ order }: { order: ConditionOrder }) {
  const trigger = order.trigger;
  if (!trigger) {
    return <strong>现价 {order.comparison === "above" ? "≥" : "≤"} {conditionPrice(order.targetPrice ?? 0)}</strong>;
  }
  const lines = trigger.rules.map((rule, index) => {
    const anchor = order.observations?.[index]?.value;
    const tracking = rule.metric === "trailAmount" || rule.metric === "trailPercent";
    const hit = order.triggered?.includes(index + 1);
    return <span key={index} className={cn("condition-rule-summary", hit && "condition-rule-hit")}>
      <span>{conditionRuleLabel(rule, order.side)}</span>
      {order.status === "pending" && tracking && anchor !== undefined && (
        <small>{order.side === "BUY" ? "跟踪低点" : "跟踪高点"} {conditionPrice(anchor)}</small>
      )}
      {hit && trigger.rules.length > 1 && <small>已满足</small>}
    </span>;
  });
  const group = conditionGroupLabel(order);
  if (!group) return lines[0];
  return <details className="condition-details">
    <summary>{group} · {lines.length} 条</summary>
    <ol>{lines.map((line, index) => <li key={index}>{line}</li>)}</ol>
  </details>;
}
