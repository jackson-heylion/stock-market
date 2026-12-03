import { useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, ListFilter, Plus, RefreshCw } from "lucide-react";
import { parseAccount } from "./api";
import { SymbolSearch, findSymbols } from "./components/SymbolSearch";
import { Button, Dialog, cn } from "./components/ui";
import {
  cancelCondition, conditionPageQuery, conditionQueryKey, createCondition,
  type ConditionInput, type ConditionOrder, type ConditionTab, type OrderSide, type useConditionCheck,
} from "./conditional-orders";
import type { Account, AccountDocument } from "./types";
import type { ResearchSymbol } from "./workspace";

const statusLabels: Record<ConditionOrder["status"], string> = {
  pending: "待触发", filled: "已成交", rejected: "未成交", expired: "已到期", cancelled: "已撤销",
};
const price = (value: number) => `¥${value.toFixed(2)}`;
const shares = (value: number) => `${value.toLocaleString("zh-CN")} 股`;
const dateTime = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
});

function earliestExpiry() {
  const beijing = new Date(Date.now() + 8 * 3600000);
  if (beijing.getUTCHours() >= 15) beijing.setUTCDate(beijing.getUTCDate() + 1);
  while (beijing.getUTCDay() === 0 || beijing.getUTCDay() === 6) beijing.setUTCDate(beijing.getUTCDate() + 1);
  return beijing.toISOString().slice(0, 10);
}

export default function ConditionalOrders({ initialCode, initialSymbol, initialSide, onSaved, notify, openChart, check }: {
  initialCode?: string;
  initialSymbol?: ResearchSymbol;
  initialSide?: OrderSide;
  onSaved: (account: Account) => void;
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

  function changed(document: AccountDocument) {
    onSaved(parseAccount(document));
    void client.invalidateQueries({ queryKey: conditionQueryKey });
  }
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
        ? `已核验 ${result.checked} 笔条件单。` : "暂未取得有效报价，条件单保留待触发。");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "核验失败，请重试");
    } finally { setChecking(false); }
  }
  async function cancel(order: ConditionOrder) {
    setCancelling(order.id);
    setError("");
    try {
      const result = await cancelCondition(order.id);
      changed(result.account);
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
                  <th scope="col">证券</th><th scope="col">方向与数量</th><th scope="col">价格条件</th>
                  <th scope="col">有效至</th><th scope="col">状态</th><th scope="col">{tab === "pending" ? "操作" : "结果"}</th>
                </tr></thead>
                <tbody>{query.data.items.map(order => <tr key={order.id}>
                  <th scope="row"><button className="text-link condition-symbol" onClick={() => openChart(order.code)}>
                    {order.name}<small>{order.code}</small>
                  </button></th>
                  <td className="condition-side"><span className={order.side === "BUY" ? "up" : "down"}>{order.side === "BUY" ? "买入" : "卖出"}</span> {shares(order.quantity)}</td>
                  <td className="condition-target" title={order.comparison === "above" ? "价格达到或高于" : "价格达到或低于"}>
                    <strong>{order.comparison === "above" ? "≥" : "≤"} {price(order.targetPrice)}</strong>
                  </td>
                  <td className="condition-date"><span className="condition-mobile-label">有效至 </span>{order.validUntil}</td>
                  <td className="condition-status"><span className={cn("tool-badge", order.status === "pending" && "alert-new")}>{statusLabels[order.status]}</span></td>
                  <td className="condition-result">
                    {order.status === "pending" ? <Button variant="ghost" size="small" disabled={cancelling !== null} onClick={() => void cancel(order)}>
                      {cancelling === order.id ? "撤销中…" : "撤销"}
                    </Button> : <div className="alert-result">
                      {order.triggerPrice !== undefined && <span>{order.status === "filled" ? "成交" : "触发"} {price(order.triggerPrice)}</span>}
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
        close={() => setEditor(null)} onCreated={result => {
          changed(result);
          chooseTab("pending");
          notify("条件单已创建");
          setEditor(null);
        }} />}
    </section>
  );
}

function ConditionEditor({ initialCode, initialSymbol, initialSide, close, onCreated }: {
  initialCode?: string;
  initialSymbol?: ResearchSymbol;
  initialSide?: OrderSide;
  close: () => void;
  onCreated: (account: AccountDocument) => void;
}) {
  const [selected, setSelected] = useState(initialSymbol);
  const [searching, setSearching] = useState(!initialSymbol && !initialCode);
  const [side, setSide] = useState<OrderSide>(initialSide || "BUY");
  const [comparison, setComparison] = useState<ConditionInput["comparison"]>(initialSide === "SELL" ? "above" : "below");
  const [target, setTarget] = useState("");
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
  const minimum = side === "BUY" && symbol?.code.startsWith("688") ? 200 : 100;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!symbol || busy) return;
    const input = { code: symbol.code, name: symbol.name, side, comparison, targetPrice: Number(target), quantity: Number(quantity), validUntil };
    const body = JSON.stringify(input);
    if (lastRequest.current?.body !== body) lastRequest.current = { body, id: crypto.randomUUID() };
    setBusy(true);
    setError("");
    try {
      const result = await createCondition({ ...input, id: lastRequest.current.id });
      onCreated(result.account);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "创建失败，请重试");
    } finally { setBusy(false); }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) close(); }} title="新建模拟条件单"
      description="达到设定价格后，系统用当时的有效报价尝试模拟成交。">
      {symbol && <div className="alert-editor-symbol condition-selection">
        <span><strong>{symbol.name}</strong><small>{symbol.code}</small></span>
        <Button type="button" size="small" variant="ghost" disabled={busy} onClick={() => setSearching(!searching)}>
          {searching ? "收起搜索" : "更换证券"}
        </Button>
      </div>}
      {!symbol && lookup.isFetching ? <p className="tool-status">正在读取证券…</p>
        : (searching || !symbol) && <SymbolSearch onSelect={item => { setSelected(item); setSearching(false); }} selected={symbol ? [symbol.code] : []} />}
      <form className="tool-form condition-editor" onSubmit={submit}>
        <div className="segmented-control order-sides" role="group" aria-label="模拟方向">
          <button type="button" aria-pressed={side === "BUY"} className={side === "BUY" ? "selected up" : ""} disabled={busy} onClick={() => setSide("BUY")}>买入</button>
          <button type="button" aria-pressed={side === "SELL"} className={side === "SELL" ? "selected down" : ""} disabled={busy} onClick={() => setSide("SELL")}>卖出</button>
        </div>
        <div className="two-fields">
          <label>价格条件<select disabled={busy} value={comparison} onChange={event => setComparison(event.target.value === "above" ? "above" : "below")}>
            <option value="above">达到或高于（≥）</option><option value="below">达到或低于（≤）</option>
          </select></label>
          <label>触发价（元）<input type="number" required min="0.01" max="1000000" step="0.01" inputMode="decimal" disabled={busy}
            value={target} placeholder="0.00" onChange={event => setTarget(event.target.value)} /></label>
        </div>
        <div className="two-fields">
          <label>数量（股）<input type="number" required min={minimum} max="1000000000" step="100" inputMode="numeric" disabled={busy}
            value={quantity} placeholder={String(minimum)} onChange={event => setQuantity(event.target.value)} /></label>
          <label>有效日期<input type="date" required min={earliestExpiry()} value={validUntil} disabled={busy}
            onChange={event => setValidUntil(event.target.value)} /></label>
        </div>
        <small className="muted">北京时间当日 15:00 到期。触发时校验资金或 T+1 可卖数量。</small>
        {error && <p className="inline-error" role="alert">{error}</p>}
        <Button className="condition-submit" type="submit" disabled={!symbol || busy}>{busy ? "保存中…" : "保存模拟条件单"}</Button>
      </form>
    </Dialog>
  );
}
