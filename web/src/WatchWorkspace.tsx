import { useMemo, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bell, Check, ChevronRight, Copy, GitCompareArrows, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { SECURITIES } from "../../seed.js";
import { terminalFollowed, terminalRecent } from "../../market-terminal.js";
import { session } from "../../market.js";
import { Button, Dialog } from "./components/ui";
import { SymbolSearch, findSymbols, pickSymbol } from "./components/SymbolSearch";
import { getQuotes } from "./api";
import type { PriceAlert, ResearchSymbol, WatchList, Workspace, WorkspaceProfile } from "./workspace";

const amount = (value: number) => value.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const displayTime = (time: number) => new Date(time).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });
const defaultList = "browser";
const originalFollows = terminalFollowed as unknown as () => Set<string>;
const recentSymbols = terminalRecent as unknown as () => ResearchSymbol[];
const errors = (error: unknown) => error instanceof Error ? error.message : "操作失败，请重试。";

interface WatchWorkspaceProps {
  /** 当前主分区。 */ section: "groups" | "alerts";
  /** 从个股研究带入的标的。 */ initialCode?: string;
  /** 浏览器是否启用自动行情。 */ autoQuotes: boolean;
  /** 读写研究资料。 */ workspace: Workspace;
  /** 切换自选和提醒。 */ navigate: (section: "groups" | "alerts", code?: string) => void;
  /** 用正常研究入口打开证券。 */ openChart: (code: string) => void;
  /** 用正常对比入口打开证券。 */ openCompare: (code: string) => void;
}

export default function WatchWorkspace(props: WatchWorkspaceProps) {
  const { section, workspace, navigate } = props;
  const status = workspace.query;
  return (
    <>
      <nav className="route-tabs" aria-label="自选与提醒分区">
        <button aria-pressed={section === "groups"} onClick={() => navigate("groups")}>自选分组</button>
        <button aria-pressed={section === "alerts"} onClick={() => navigate("alerts")}>到价提醒
          {status.data?.profile.alerts.some(alert => alert.trigger && !alert.seen) && <span className="unread-dot" />}
        </button>
      </nav>
      {status.isPending ? <div className="tool-surface tool-chart-placeholder" role="status">正在读取研究资料…</div>
        : status.isError ? (
          <section className="tool-surface tool-chart-placeholder">
            <p>研究资料暂不可用。</p>
            <Button variant="outline" onClick={() => void status.refetch()}>重新读取</Button>
          </section>
        ) : section === "alerts" ? <Alerts {...props} profile={status.data.profile} />
          : <WatchGroups {...props} profile={status.data.profile} />}
    </>
  );
}

function useWorkspaceAction(workspace: Workspace) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(action: () => Promise<unknown>, onDone?: () => void) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
      onDone?.();
    } catch (error) {
      setError(errors(error));
    } finally {
      setBusy(false);
    }
  }
  return {
    busy, error, setError,
    save: (change: (profile: WorkspaceProfile) => WorkspaceProfile, onDone?: () => void) =>
      run(() => workspace.save(change), onDone),
    run,
  };
}

function WatchGroups({ profile, workspace, initialCode, autoQuotes, navigate, openChart, openCompare }: WatchWorkspaceProps & {
  profile: WorkspaceProfile;
}) {
  const original = useMemo<WatchList>(() => {
    const names = new Map([...SECURITIES, ...recentSymbols()].map(item => [item.code, item.name]));
    return {
      id: defaultList,
      name: "原有自选",
      symbols: [...originalFollows()].filter(code => /^(60|68|00|30)\d{4}$/.test(code)).map(code => ({ code, name: names.get(code) || code })),
    };
  }, []);
  const [activeId, setActiveId] = useState(profile.lists[0]?.id || defaultList);
  const [naming, setNaming] = useState<{ id?: string; symbols: ResearchSymbol[] } | null>(null);
  const [name, setName] = useState("");
  const [adding, setAdding] = useState(false);
  const action = useWorkspaceAction(workspace);
  const active = profile.lists.find(list => list.id === activeId) || original;
  const groups = [original, ...profile.lists];
  const isOriginal = active.id === defaultList;
  const codes = active.symbols.map(item => item.code);
  const quotes = useQuery({
    queryKey: ["watchlist-quotes", codes.join(",")],
    queryFn: () => getQuotes(codes),
    enabled: autoQuotes && codes.length > 0,
    staleTime: 10000,
    refetchInterval: () => document.hidden ? false : session() === "open" ? 30000 : 60000,
  });
  const lastPrices = new Map(quotes.data?.quotes.map(item => [item.code, item]));
  const preset = useQuery({
    queryKey: ["research-symbols", initialCode],
    queryFn: () => findSymbols(initialCode || ""),
    enabled: !!initialCode,
    staleTime: 300000,
  });
  const staged = initialCode ? preset.data?.find(item => item.code === initialCode) || {code: initialCode, name: initialCode} : undefined;
  const [stagedUsed, setStagedUsed] = useState(false);
  const readyToAdd = staged && !stagedUsed && !codes.includes(staged.code) ? staged : undefined;
  const addSymbol = (item: ResearchSymbol) => void action.save(current => ({
    ...current,
    lists: current.lists.map(list => list.id === active.id && !list.symbols.some(symbol => symbol.code === item.code)
      ? { ...list, symbols: [...list.symbols, pickSymbol(item)] } : list),
  }), () => {
    setAdding(false);
    if (item.code === initialCode) setStagedUsed(true);
  });

  function editName(list?: WatchList) {
    action.setError("");
    setName(list?.name || "");
    setNaming(list ? {id: list.id, symbols: list.symbols} : {symbols: readyToAdd ? [readyToAdd] : []});
  }
  function submitName(event: FormEvent) {
    event.preventDefault();
    if (!naming || !name.trim()) return;
    const id = naming.id || crypto.randomUUID();
    void action.save(current => ({
      ...current,
      lists: naming.id ? current.lists.map(item => item.id === id ? { ...item, name: name.trim() } : item)
        : [...current.lists, {id, name: name.trim(), symbols: naming.symbols}],
    }), () => {
      if (naming.symbols.some(item => item.code === initialCode)) setStagedUsed(true);
      setActiveId(id);
      setNaming(null);
    });
  }

  return (
    <>
      <div className="watch-layout tool-surface">
        <aside className="watch-groups" aria-label="自选清单">
          <div className="tool-bar-label"><h2>分组</h2>
            <Button variant="ghost" size="icon" aria-label="新建分组" onClick={() => editName()}><Plus size={18} /></Button>
          </div>
          <ul>
            {groups.map(list => (
              <li key={list.id}>
                <button aria-pressed={active.id === list.id} onClick={() => setActiveId(list.id)}>
                  <span>{list.name}</span><small>{list.symbols.length}</small><ChevronRight size={15} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </aside>
        <section className="watch-body" aria-label={active.name}>
          <div className="tool-toolbar watch-toolbar">
            <div className="tool-bar-label"><h2>{active.name}</h2><span>{codes.length} 只</span></div>
            <div className="tool-actions">
              <Button variant="ghost" size="icon" aria-label="刷新自选行情" disabled={!codes.length || quotes.isFetching}
                onClick={() => void quotes.refetch()}><RefreshCw size={16} className={quotes.isFetching ? "spin" : ""} /></Button>
              {isOriginal ? (
                <Button variant="outline" size="small" disabled={!active.symbols.length || action.busy}
                  onClick={() => { setName("我的自选"); setNaming({symbols: original.symbols}); }}>
                  <Copy size={15} />复制成分组
                </Button>
              ) : (
                <>
                  <Button variant="ghost" size="small" disabled={action.busy} onClick={() => editName(active)}>重命名</Button>
                  <Button variant="ghost" size="icon" aria-label="删除当前分组" disabled={action.busy}
                    onClick={() => {
                      if (window.confirm(`删除分组「${active.name}」？`)) {
                        void action.save(current => ({...current, lists: current.lists.filter(list => list.id !== active.id)}), () => setActiveId(defaultList));
                      }
                    }}><Trash2 size={16} /></Button>
                  <Button size="small" disabled={action.busy} onClick={() => setAdding(true)}><Plus size={16} />添加标的</Button>
                </>
              )}
            </div>
          </div>
          {readyToAdd && (
            <div className="watch-preset">
              <span>{readyToAdd.name} · 待加入</span>
              <Button variant="outline" size="small" disabled={action.busy}
                onClick={() => isOriginal ? editName() : addSymbol(readyToAdd)}>
                {isOriginal ? "新建分组并添加" : "加入当前分组"}
              </Button>
            </div>
          )}
          {codes.length ? (
            <div className="tool-table-scroll">
              <table className="tool-table watch-table">
                <thead><tr><th scope="col">证券</th><th scope="col">参考价</th><th scope="col">涨跌幅</th><th scope="col" className="watch-time">报价时点</th><th scope="col">操作</th></tr></thead>
                <tbody>{active.symbols.map(item => {
                  const quote = lastPrices.get(item.code);
                  const name = quote?.name || item.name;
                  return (
                    <tr key={item.code}>
                      <th scope="row"><button className="stock-name" onClick={() => openChart(item.code)}>{name}<small>{item.code}</small></button></th>
                      <td title={quote ? `${quote.source} · ${displayTime(quote.time)}` : undefined}>
                        {quote ? amount(quote.price) : "—"}
                      </td>
                      <td className={quote && quote.pct > 0 ? "up" : quote && quote.pct < 0 ? "down" : "muted"}>
                        {quote ? `${quote.pct > 0 ? "+" : ""}${quote.pct.toFixed(2)}%` : "—"}
                      </td>
                      <td className="tool-time watch-time">{quote ? displayTime(quote.time) : "—"}</td>
                      <td>
                        <div className="tool-actions">
                          <Button variant="ghost" size="icon" aria-label={`提醒 ${name}`} title="创建到价提醒"
                            onClick={() => navigate("alerts", item.code)}><Bell size={16} /></Button>
                          <Button variant="ghost" size="icon" aria-label={`对比 ${name}`} title="对比走势"
                            onClick={() => openCompare(item.code)}><GitCompareArrows size={16} /></Button>
                          {!isOriginal && <Button variant="ghost" size="icon" disabled={action.busy}
                            aria-label={`移出 ${name}`} title="移出当前分组"
                            onClick={() => void action.save(current => ({
                              ...current, lists: current.lists.map(list => list.id === active.id
                                ? {...list, symbols: list.symbols.filter(symbol => symbol.code !== item.code)} : list),
                            }))}><X size={16} /></Button>}
                        </div>
                      </td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
          ) : (
            <div className="tool-chart-placeholder watch-empty">
              <p>{isOriginal ? "当前浏览器还没有自选证券。" : "分组还没有证券，添加后即可一起查看行情。"}</p>
              {isOriginal && <Button variant="outline" onClick={() => editName()}>创建自选分组</Button>}
            </div>
          )}
          {!naming && !adding && action.error && <p className="inline-error tool-message" role="alert">{action.error}</p>}
          <p className="tool-footnote">
            {isOriginal ? "原有自选来自当前浏览器，复制后可在数据库分组中管理。"
              : quotes.isError ? "参考行情暂不可用。"
                : quotes.isFetching && !quotes.data?.quotes.length ? "正在读取公开行情…"
                : !autoQuotes ? "自动行情已暂停，可手动刷新。" : "公开参考行情 · 北京时间"}
          </p>
        </section>
      </div>
      <Dialog open={!!naming} onOpenChange={open => { if (!open && !action.busy) setNaming(null); }}
        title={naming?.id ? "重命名分组" : "新建自选分组"}
        description={naming?.symbols.length && !naming.id ? `将加入 ${naming.symbols.length} 只证券。` : "为这个清单取一个容易找到的名字。"}>
        <form className="tool-form" onSubmit={submitName}>
          <label>分组名称<input autoFocus value={name} onChange={event => setName(event.target.value)} required maxLength={24} /></label>
          {action.error && <p className="inline-error" role="alert">{action.error}</p>}
          <Button type="submit" disabled={action.busy || !name.trim()}>{action.busy ? "正在保存…" : "保存分组"}</Button>
        </form>
      </Dialog>
      <Dialog open={adding} onOpenChange={open => { if (!action.busy) setAdding(open); }}
        title="添加自选证券" description={`加入「${active.name}」。`}>
        <SymbolSearch selected={codes} onSelect={item => { if (!action.busy) addSymbol(item); }} />
        {action.error && <p className="inline-error" role="alert">{action.error}</p>}
      </Dialog>
    </>
  );
}

function Alerts({ profile, workspace, initialCode, openChart }: WatchWorkspaceProps & { profile: WorkspaceProfile }) {
  const [editing, setEditing] = useState(!!initialCode);
  const [chosen, setChosen] = useState<ResearchSymbol | null>(initialCode
    ? {code: initialCode, name: profile.lists.flatMap(list => list.symbols).find(symbol => symbol.code === initialCode)?.name
      || SECURITIES.find(symbol => symbol.code === initialCode)?.name || initialCode}
    : null);
  const [direction, setDirection] = useState<PriceAlert["direction"]>("above");
  const [target, setTarget] = useState("");
  const [status, setStatus] = useState("");
  const action = useWorkspaceAction(workspace);
  const price = useQuery({
    queryKey: ["alert-preview-quote", chosen?.code],
    queryFn: () => getQuotes(chosen ? [chosen.code] : []),
    enabled: editing && !!chosen,
    retry: false,
  });
  const quote = price.data?.quotes.find(item => item.code === chosen?.code);
  const rows = [...profile.alerts].sort((a, b) =>
    Number(Boolean(b.trigger) && !b.seen) - Number(Boolean(a.trigger) && !a.seen) || b.createdAt - a.createdAt);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!chosen || !Number.isFinite(Number(target)) || Number(target) <= 0) return;
    const alert: PriceAlert = {
      id: crypto.randomUUID(), symbol: {code: chosen.code, name: quote?.name || chosen.name},
      target: Number(target), direction, seen: false, createdAt: 0,
    };
    void action.save(current => ({ ...current, alerts: [...current.alerts, alert] }), () => {
      setEditing(false);
      setChosen(null);
      setTarget("");
      setStatus("已保存到价提醒");
    });
  }
  function changeAlert(alert: PriceAlert, change: "seen" | "rearm" | "delete") {
    if (change === "delete" && !window.confirm(`删除 ${alert.symbol.name} 的到价提醒？`)) return;
    void action.save(current => ({
      ...current, alerts: change === "delete" ? current.alerts.filter(item => item.id !== alert.id)
        : current.alerts.map(item => item.id !== alert.id ? item : change === "seen"
          ? {...item, seen: true} : {...item, id: crypto.randomUUID(), trigger: undefined, seen: false, createdAt: 0}),
    }));
  }

  return (
    <section className="tool-surface alert-surface">
      <div className="tool-toolbar">
        <div className="tool-bar-label"><h2>价格规则</h2><span>{profile.alerts.filter(alert => !alert.trigger).length} 条待触发</span></div>
        <div className="tool-actions">
          <Button variant="outline" size="small" disabled={action.busy || !profile.alerts.some(alert => !alert.trigger)}
            onClick={() => {
              setStatus("");
              void action.run(async () => {
                if (session() !== "open") { setStatus("当前休市，连续交易时段核验。"); return; }
                await workspace.checkAlerts();
                setStatus("本轮核验结束");
              });
            }}><RefreshCw size={15} />立即核验</Button>
          <Button size="small" onClick={() => { action.setError(""); setEditing(true); }}><Plus size={16} />新建提醒</Button>
        </div>
      </div>
      {rows.length ? (
        <ul className="alert-rules">
          {rows.map(alert => (
            <li key={alert.id}>
              <div className="alert-rule-main">
                <span className={alert.trigger && !alert.seen ? "alert-new tool-badge" : "tool-badge"}>
                  {alert.trigger ? alert.seen ? "已读" : "已到价" : "等待中"}
                </span>
                <button className="stock-name" onClick={() => openChart(alert.symbol.code)}>
                  {alert.symbol.name}<small>{alert.symbol.code}</small>
                </button>
              </div>
              <div className="alert-condition">
                <span>{alert.direction === "above" ? "达到或高于" : "达到或低于"}</span>
                <strong>¥{amount(alert.target)}</strong>
              </div>
              <div className="alert-result">
                {alert.trigger && <><strong>触发 ¥{amount(alert.trigger.price)}</strong><small>{alert.trigger.source} · {displayTime(alert.trigger.time)}</small></>}
              </div>
              <div className="tool-actions alert-actions">
                {alert.trigger && !alert.seen && <Button variant="ghost" size="small" disabled={action.busy}
                  onClick={() => changeAlert(alert, "seen")}><Check size={15} />标为已读</Button>}
                {alert.trigger && <Button variant="ghost" size="small" disabled={action.busy} onClick={() => changeAlert(alert, "rearm")}>重新启用</Button>}
                <Button variant="ghost" size="icon" title="删除规则" aria-label={`删除 ${alert.symbol.name} 提醒`}
                  disabled={action.busy} onClick={() => changeAlert(alert, "delete")}><Trash2 size={16} /></Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="tool-chart-placeholder watch-empty"><p>选择证券和目标价，达到条件后会提示一次。</p></div>
      )}
      <p className="tool-footnote">工作台打开且可见时，每 30 秒核验连续交易行情。</p>
      {!!status && <p className="tool-status tool-message" role="status">{status}</p>}
      {!editing && action.error && <p className="inline-error tool-message" role="alert">{action.error}</p>}
      <Dialog open={editing} onOpenChange={open => { if (!action.busy) setEditing(open); }}
        title="新建到价提醒" description="用最新的有效行情核验目标价。">
        {chosen ? (
          <form className="tool-form" onSubmit={submit}>
            <div className="alert-editor-symbol">
              <div><strong>{quote?.name || chosen.name}</strong><small>{chosen.code}{quote && " · 参考价 ¥" + amount(quote.price)}</small></div>
              <Button type="button" variant="ghost" size="small" onClick={() => setChosen(null)}>更换证券</Button>
            </div>
            <label>价格条件
              <select value={direction} onChange={event => setDirection(event.target.value === "below" ? "below" : "above")}>
                <option value="above">达到或高于</option><option value="below">达到或低于</option>
              </select>
            </label>
            <label>目标价（元）<input type="number" min="0.01" max="1000000" step="0.01" value={target} onChange={event => setTarget(event.target.value)} required /></label>
            {action.error && <p className="inline-error" role="alert">{action.error}</p>}
            <Button type="submit" disabled={action.busy || !target}>{action.busy ? "正在保存…" : "保存提醒"}</Button>
          </form>
        ) : <SymbolSearch onSelect={setChosen} />}
      </Dialog>
    </section>
  );
}
