import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, useMemo, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Bell,
  ChartNoAxesCombined,
  GitCompareArrows,
  NotebookPen,
  ChartCandlestick,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Database,
  Download,
  ExternalLink,
  FileClock,
  LayoutDashboard,
  ListFilter,
  LoaderCircle,
  Menu,
  Moon,
  Plus,
  Radar,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  Sun,
  Upload,
  Wallet,
  X,
} from "lucide-react";
import {
  createChart,
  LineSeries,
  ColorType,
  type Time,
} from "lightweight-charts";
import { SECURITIES } from "../../seed.js";
import {
  portfolio as legacyPortfolio,
  sellableQuantity,
  initialState,
  STORAGE_KEY,
  budgetQuantity,
  markPrice,
  shDate,
  fees,
  feeTotal,
} from "../../engine.js";
import { getAccountEquity } from "./analysis-data";
import { useWorkspace, type Workspace } from "./workspace";
import { conditionQueryKey, useConditionCheck, type OrderSide } from "./conditional-orders";
import TradeReviewDialog, { tradeReviewKey } from "./TradeReviewDialog";
import { session } from "../../market.js";
import { holdingReturns } from "../../holding-returns.js";
import { manualPreviewCheck } from "../../manual-order.js";
import { PREF_KEY, readPrefs } from "../../preferences.js";
import { searchDirectoryStocks } from "../../stock-directory.js";
import { applyTheme, readTheme, THEME_KEY } from "../../theme.js";
import type { ResearchLocation } from "./ResearchWorkspace";
import { Button, Dialog, cn } from "./components/ui";
import {
  exportLedger,
  getAccount,
  getHealth,
  getQuotes,
  getTrades,
  importLedger,
  parseAccount,
  request,
  saveAccount,
} from "./api";
import type {
  Account,
  AccountDocument,
  Ledger,
  Price,
  Quote,
  Security,
  Trade,
  TradePage,
} from "./types";

interface Holding {
  /** 证券代码。 */ code: string;
  /** 证券简称。 */ name: string;
  /** 当前持股数。 */ quantity: number;
  /** 剩余持仓总成本，元。 */ totalCost: number;
  /** 含费用平均成本，元/股。 */ avgCost: number;
  /** 参考价格，元。 */ quote: number;
  /** 持仓市值，元。 */ value: number;
  /** 浮动盈亏，元。 */ unrealized: number;
  /** 参考价格日期，缺失时为空。 */ priceDate: string | null;
  /** 实际采用的估值来源。 */ priceSource?: string;
}
interface Portfolio {
  /** 当前未清仓持仓。 */ holds: Holding[];
  /** 总资产，元。 */ total: number;
  /** 现金，元。 */ cash: number;
  /** 持仓市值，元。 */ marketValue: number;
  /** 相对本金累计盈亏，元。 */ profit: number;
  /** 相对本金收益率，百分比。 */ profitRate: number;
}
const computePortfolio = legacyPortfolio as (ledger: Ledger) => Portfolio;
const computeIntraday = holdingReturns as unknown as (input: {
  holdings: Holding[];
  trades: Trade[];
  quotes: Record<string, Quote>;
  cash: number;
  initialCash: number;
}) => { day: number | null; dayRate: number | null };
type SecurityChoice = Pick<Security, "code" | "name">;
const findSecurities = searchDirectoryStocks as unknown as (
  term: string, options: { knownRows: SecurityChoice[] },
) => Promise<{ rows: SecurityChoice[] }>;

const money = (n: number) =>
  n.toLocaleString("zh-CN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const integer = (n: number) =>
  n.toLocaleString("zh-CN", { maximumFractionDigits: 0 });
const signed = (n: number) => `${n > 0 ? "+" : ""}${money(n)}`;
const tone = (n: number) => (n > 0 ? "up" : n < 0 ? "down" : "muted");
const quoteDate = (time: number) =>
  new Date(time).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
  });
const labels: Record<string, string> = {
  overview: "资产总览",
  holdings: "我的持仓",
  trades: "成交流水",
  conditions: "条件单",
  quotes: "行情中心",
  charts: "个股研究",
  radar: "市场雷达",
  models: "策略中心",
  settings: "账户设置",
  wave: "波段账户",
  market: "行情中心",
  preferences: "研究设置",
  history: "资产记录",
  performance: "账户基准对比",
  watch: "自选与提醒",
  compare: "个股对比",
};
const ResearchWorkspace = lazy(() => import("./ResearchWorkspace"));
const WatchWorkspace = lazy(() => import("./WatchWorkspace"));
const ConditionalOrders = lazy(() => import("./ConditionalOrders"));
const StockComparison = lazy(() => import("./ReturnWorkbench").then(module => ({ default: module.StockComparison })));
const BenchmarkComparison = lazy(() => import("./ReturnWorkbench").then(module => ({ default: module.BenchmarkComparison })));

const nav = [
  { key: "overview", label: "资产总览", icon: LayoutDashboard },
  { key: "holdings", label: "我的持仓", icon: Wallet },
  { key: "conditions", label: "条件单", icon: ListFilter },
  { key: "trades", label: "成交流水", icon: FileClock },
  { key: "wave", label: "波段账户", icon: Wallet },
  { key: "performance", label: "账户基准对比", icon: ChartNoAxesCombined },
  { key: "quotes", label: "行情中心", icon: ChartCandlestick },
  { key: "watch", label: "自选与提醒", icon: Star },
  { key: "compare", label: "个股对比", icon: GitCompareArrows },
  { key: "radar", label: "市场雷达", icon: Radar },
  { key: "models", label: "策略中心", icon: SlidersHorizontal },
  { key: "charts", label: "个股研究", icon: Search },
];
function readPage(hash: string) {
  const [key, query] = hash.slice(1).split("?", 2);
  const params = new URLSearchParams(query);
  return {
    page: Object.hasOwn(labels, key) ? key : "overview",
    location: {
      code: params.get("code") || undefined,
      section: params.get("section") || undefined,
      account: params.get("account") === "robot" ? "robot" : undefined,
      period: params.get("period") || undefined,
      query: params.get("query")?.trim().slice(0, 40) || undefined,
    } satisfies ResearchLocation,
  };
}

export default function App() {
  const client = useQueryClient();
  const workspace = useWorkspace();
  const workspaceData = workspace.query.data;
  const checkAlerts = workspace.checkAlerts;
  const unreadAlerts = workspaceData?.profile.alerts.filter(alert => alert.trigger && !alert.seen).length || 0;
  const [hash, setHash] = useState(() => window.location.hash);
  const { page, location: researchLocation } = useMemo(() => readPage(hash), [hash]);
  const [mobileNav, setMobileNav] = useState(false);
  const [notice, setNotice] = useState("");
  const [order, setOrder] = useState<{
    code: string;
    side: "BUY" | "SELL";
  } | null>(null);
  const [search, setSearch] = useState("");
  const [theme, setTheme] = useState(() => readTheme(localStorage));
  const [preferences, setPreferences] = useState(readPrefs);
  function preferencesChanged() {
    setPreferences(readPrefs());
  }
  const accountQuery = useQuery({
    queryKey: ["account"],
    queryFn: getAccount,
    refetchInterval: 60000,
  });
  const health = useQuery({
    queryKey: ["health"],
    queryFn: getHealth,
    staleTime: 300000,
  });
  const account = accountQuery.data;
  const securities: Security[] = [
    ...SECURITIES,
    ...Object.values(account?.ledger.securities || {}),
  ];
  const codes = [
    ...new Set([
      ...securities.map((s) => s.code),
      "sh000001",
      "sz399001",
      "sz399006",
    ]),
  ];
  const quotesQuery = useQuery({
    queryKey: ["quotes", codes.join(",")],
    queryFn: () => getQuotes(codes),
    enabled: preferences.autoQuotes,
    refetchInterval: () => {
      if (document.hidden) return false;
      const phase = session();
      return phase === "open" || phase === "auction" ? preferences.quoteInterval : 60000;
    },
    staleTime: 10000,
  });
  const quotes = useMemo(
    () => new Map(quotesQuery.data?.quotes.map((q) => [q.code, q]) || []),
    [quotesQuery.data],
  );
  const value = useMemo(() => {
    if (!account) return null;
    const prices: Record<string, Price> = { ...account.ledger.prices };
    for (const [code, q] of quotes)
      if (
        securities.some((s) => s.code === code) &&
        q.time <= Date.now() &&
        q.time >
          (prices[code]?.markedAt ||
            Date.parse(`${prices[code]?.date}T15:00:00+08:00`) ||
            0)
      )
        prices[code] = {
          price: q.price,
          date: shDate(new Date(q.time)),
          source: q.source,
        };
    const result = computePortfolio({ ...account.ledger, prices });
    return {
      ...result,
      holds: result.holds.map((hold) => ({
        ...hold,
        priceSource: prices[hold.code]?.source,
      })),
    };
  }, [account, quotes]);
  const intraday = useMemo(() => {
    if (!account || !value || page !== "overview") return null;
    return computeIntraday({
      holdings: value.holds,
      trades: account.ledger.trades,
      quotes: Object.fromEntries(quotes),
      cash: value.cash,
      initialCash: account.ledger.initialCash,
    });
  }, [account, page, quotes, value]);
  function go(key: string, location: ResearchLocation = {}) {
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(location)) if (value) params.set(name, value);
    const next = `#${key}${params.size ? `?${params}` : ""}`;
    setHash(next);
    setMobileNav(false);
    if (window.location.hash !== next) window.location.hash = next;
    window.scrollTo(0, 0);
  }
  function openChart(code: string) {
    go("charts", { code, section: "chart" });
  }
  function openCompare(code?: string) {
    go("compare", { code });
  }

  function researchNavigate(next: string, location: ResearchLocation) {
    if (next === "overview") go(location.account === "robot" ? "wave" : location.section ? "history" : "overview", location);
    else if (location.account === "robot" && (next === "watchlist" || next === "trades")) go("wave", { section: next });
    else if (next === "watchlist") go("holdings", { section: "monitor" });
    else if (next === "settings") go("preferences", location);
    else if (next === "account-settings") go("settings", location);
    else go(next, location);
  }
  function showOrder(code = "601133", side: "BUY" | "SELL" = "BUY") {
    setOrder({ code, side });
  }
  const accountSaved = useCallback((next: Account) => {
    client.setQueryData<Account>(["account"], (current) =>
      current && current.revision > next.revision ? current : next,
    );
    void client.invalidateQueries({ queryKey: ["trades"] });
  }, [client]);
  const notify = setNotice;
  const conditions = useConditionCheck(accountSaved, notify);
  function showCondition(code: string, side: OrderSide) {
    setOrder(null);
    go("conditions", { code, section: side === "SELL" ? "sell" : "buy" });
  }
  useEffect(() => {
    const armed = new Set(workspaceData?.profile.alerts.filter(alert => !alert.trigger).map(alert => alert.id));
    if (!armed.size) return;
    let active = true;
    let busy = false;
    async function tick() {
      if (busy || !active || document.hidden || session() !== "open") return;
      busy = true;
      try {
        const latest = await checkAlerts();
        const hits = latest.profile.alerts.filter(alert => alert.trigger && armed.delete(alert.id) && !alert.seen);
        if (hits.length) setNotice(hits.length === 1 ? `${hits[0].symbol.name} 已到价` : `${hits.length} 条价格提醒已触发`);
      } catch { /* 提醒页的手动核验会显示行情错误。 */ }
      finally { busy = false; }
    }
    const timer = window.setInterval(tick, 30000);
    document.addEventListener("visibilitychange", tick);
    void tick();
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [workspaceData, checkAlerts]);
  useEffect(() => {
    const id = setTimeout(() => setNotice(""), 6000);
    return () => clearTimeout(id);
  }, [notice]);
  useLayoutEffect(() => {
    applyTheme(theme, {
      root: document.documentElement,
      meta: document.querySelector('meta[name="theme-color"]'),
    });
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);
  useEffect(() => {
    const change = () => setHash(window.location.hash);
    const syncPreferences = (event: StorageEvent) => {
      if (event.key === PREF_KEY || event.key === null) preferencesChanged();
    };
    window.addEventListener("hashchange", change);
    window.addEventListener("storage", syncPreferences);
    return () => {
      window.removeEventListener("hashchange", change);
      window.removeEventListener("storage", syncPreferences);
    };
  }, []);
  function searchStock(event: FormEvent) {
    event.preventDefault();
    const term = search.trim();
    if (!term) return;
    const stock = securities.find(
      (s) => s.code === term || s.name.includes(term),
    );
    if (stock) openChart(stock.code);
    else if (/^(60|68|00|30)\d{4}$/.test(term)) openChart(term);
    else go("quotes", { query: term.slice(0, 40) });
    setSearch("");
  }
  const research = ["quotes", "market", "radar", "models", "charts", "wave", "preferences", "history"].includes(page) ||
    (page === "holdings" && researchLocation.section === "monitor");
  const marketPage = page === "quotes" || page === "market";
  const settingsPage = page === "settings" || page === "preferences";
  const accountPage = ["overview", "holdings", "trades"].includes(page) && !research;
  const validCode = /^(60|68|00|30)\d{4}$/.test(researchLocation.code || "") ? researchLocation.code : undefined;
  const activeNav = page === "market" ? "quotes" : page === "history" ? "overview" : page;
  const refreshed = quotesQuery.isFetching || accountQuery.isFetching;
  function refresh() {
    void accountQuery.refetch();
    void quotesQuery.refetch();
  }
  return (
    <div className="app-shell">
      {mobileNav && (
        <button
          className="nav-backdrop"
          aria-label="关闭导航"
          onClick={() => setMobileNav(false)}
        />
      )}
      <aside className={cn("sidebar", mobileNav && "sidebar-open")}>
        <a href="#overview" className="brand" onClick={() => go("overview")}>
          <span className="brand-symbol" aria-hidden="true">
            <Activity size={25} />
          </span>
          <span>
            见微<span className="brand-latin">Market lab</span>
          </span>
        </a>
        <nav aria-label="主导航">
          <div className="nav-group-label">账户</div>
          {nav.map((item) => (
            <div key={item.key}>
              {item.key === "quotes" && (
                <div className="nav-group-label market-label">市场研究</div>
              )}
              <button
                onClick={() => go(item.key)}
                className={cn("nav-item", activeNav === item.key && "nav-active")}
                aria-current={activeNav === item.key ? "page" : undefined}
              >
                <item.icon size={19} />
                {item.label}
                {item.key === "conditions" && conditions.pending > 0 && <span className="nav-count" aria-label={`${conditions.pending} 笔待触发`}>{conditions.pending}</span>}
                {item.key === "watch" && unreadAlerts > 0 && <span className="nav-count" aria-label={`${unreadAlerts} 条未读提醒`}>{unreadAlerts}</span>}
                {item.key === "holdings" && value && (
                  <span className="nav-count">{value.holds.length}</span>
                )}
              </button>
            </div>
          ))}
        </nav>
        <div className="sidebar-end">
          <button
            className={cn("nav-item", settingsPage && "nav-active")}
            onClick={() => go("settings")}
          >
            <SlidersHorizontal size={19} />
            账户设置
          </button>
          <a
            className="nav-item source-link"
            href="https://github.com/jackson-heylion/stock-market"
            target="_blank"
            rel="noreferrer"
          >
            <CircleHelp size={19} />
            项目与使用说明
            <ExternalLink size={13} />
          </a>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="topbar-start">
            <Button
              variant="ghost"
              size="icon"
              className="mobile-menu"
              onClick={() => setMobileNav(true)}
              aria-label="打开导航"
            >
              <Menu size={21} />
            </Button>
            <span className="breadcrumb-root">工作台</span>
            <ChevronRight size={13} className="muted" />
            <span>{labels[page]}</span>
          </div>
          {!marketPage && <form className="global-search" onSubmit={searchStock}>
            <Search size={16} />
            <input
              aria-label="搜索证券代码或持仓名称"
              placeholder="搜索证券代码 / 持仓名称"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </form>}
          <div className="topbar-end">
            <Button variant="ghost" size="icon" className="top-alert-button" aria-label={unreadAlerts ? `到价提醒，${unreadAlerts} 条未读` : "打开到价提醒"}
              title="到价提醒" onClick={() => go("watch", { section: "alerts" })}>
              <Bell size={17} />{unreadAlerts > 0 && <span className="unread-dot" />}
            </Button>
            <span className="session-status">
              <span
                className={cn(
                  "status-dot",
                  session() === "open" && "status-open",
                )}
              />
              {session() === "open"
                ? "连续交易"
                : session() === "auction"
                  ? "集合竞价"
                  : "已休市"}
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label={theme === "dark" ? "切换亮色主题" : "切换暗色主题"}
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            >
              {theme === "dark" ? <Sun size={19} /> : <Moon size={19} />}
            </Button>
          </div>
        </header>
        <main
          id="main-content"
          className={cn("main-content", research && "research-content")}
        >
          <div className="page-heading">
            <h1>{page === "holdings" && research ? "持仓监控" : labels[page]}</h1>
            {page === "holdings" && research && (
              <Button variant="outline" onClick={() => go("holdings")}>查看持仓明细</Button>
            )}
            {accountPage && <div className="heading-actions">
              <Button
                variant="outline"
                size="icon"
                aria-label="刷新账户和行情"
                onClick={refresh}
                disabled={refreshed}
              >
                <RefreshCw size={17} className={refreshed ? "spin" : ""} />
              </Button>
              {account && (
                <Button variant="outline" onClick={() => exportLedger(account)}>
                  <Download size={16} />
                  <span>导出账本</span>
                </Button>
              )}
              <Button
                onClick={() => showOrder()}
                disabled={!account}
              >
                <Plus size={18} />
                模拟下单
              </Button>
            </div>}
          </div>
          {accountQuery.isPending ? (
            <div className="page-loading">
              <LoaderCircle size={24} className="spin" />
              正在读取数据库账本…
            </div>
          ) : accountQuery.error ? (
            <div className="error-panel" role="alert">
              <Database size={24} />
              <h2>账本暂时无法读取</h2>
              <p>{accountQuery.error.message}</p>
              <Button
                variant="outline"
                onClick={() => void accountQuery.refetch()}
              >
                重新读取
              </Button>
            </div>
          ) : (
            account &&
            value && (
              <>
                {research ? (
                  <>
                    {marketPage && <nav className="route-tabs" aria-label="行情分区">
                      <button aria-pressed={page === "quotes"} onClick={() => go("quotes")}>全市场</button>
                      <button aria-pressed={page === "market"} onClick={() => go("market")}>大盘指数</button>
                      <button aria-pressed={false} onClick={() => go("watch")}>自选清单</button>
                    </nav>}
                    {page === "wave" && <nav className="route-tabs" aria-label="波段账户分区">
                      <button aria-pressed={researchLocation.section !== "watchlist" && researchLocation.section !== "trades"} onClick={() => go("wave")}>资产与盈亏</button>
                      <button aria-pressed={researchLocation.section === "watchlist"} onClick={() => go("wave", { section: "watchlist" })}>持仓监控</button>
                      <button aria-pressed={researchLocation.section === "trades"} onClick={() => go("wave", { section: "trades" })}>成交流水</button>
                    </nav>}
                    <Suspense fallback={<div className="page-loading" role="status">正在打开{labels[page]}…</div>}>
                      <ResearchWorkspace page={page} location={researchLocation} ledger={account.ledger} theme={theme}
                        onNavigate={researchNavigate} onOrder={showOrder} onTheme={setTheme} onPreferencesChange={preferencesChanged}
                        onSaved={(document) => accountSaved(parseAccount(document))} notify={notify} />
                    </Suspense>
                  </>
                ) : (
                  <>
                    {["watch", "compare", "performance", "conditions"].includes(page) && (
                      <Suspense fallback={<div className="page-loading" role="status">正在加载{labels[page]}…</div>}>
                        {page === "conditions" && (
                          <ConditionalOrders key={`${researchLocation.section || "list"}:${validCode || ""}`}
                            initialCode={validCode} initialSymbol={securities.find(s => s.code === validCode) || (validCode ? quotes.get(validCode) : undefined)}
                            initialSide={researchLocation.section === "sell" ? "SELL" : researchLocation.section === "buy" ? "BUY" : undefined}
                            onSaved={accountSaved} notify={notify} openChart={openChart} check={conditions.check} />
                        )}
                        {page === "watch" && (
                          <WatchWorkspace key={`${researchLocation.section || "groups"}:${validCode || ""}`}
                            section={researchLocation.section === "alerts" ? "alerts" : "groups"} initialCode={validCode}
                            autoQuotes={preferences.autoQuotes} workspace={workspace} openChart={openChart}
                            openCompare={openCompare}
                            navigate={(section, code) => go("watch", {section, code})} />
                        )}
                        {page === "compare" && (
                          <StockComparison key={validCode || "selection"} initialCode={validCode}
                            candidates={value.holds.length >= 2 ? value.holds : SECURITIES.filter(item => !item.halted)}
                            theme={theme} openChart={openChart} />
                        )}
                        {page === "performance" && <BenchmarkComparison account={account} holdings={value.holds} theme={theme} />}
                      </Suspense>
                    )}
                    {page === "overview" && (
                      <>
                        <div className="overview-grid">
                          <div className="asset-area">
                            <section className="asset-summary">
                              <div className="asset-head">
                                <span>
                                  账户总资产 <small>CNY</small>
                                </span>
                                <button className="asset-record-link" onClick={() => go("history", { section: "daily-pnl" })}>每日 / 月度盈亏</button>
                              </div>
                              <div className="asset-number">
                                {money(value.total)}
                                <span>元</span>
                              </div>
                              <div className="asset-metrics">
                                <div>
                                  <span>当日盈亏</span>
                                  <strong className={tone(intraday?.day ?? 0)}>
                                    {intraday?.day == null ? "待核验" : signed(intraday.day)}
                                    {intraday?.dayRate != null && <small>{signed(intraday.dayRate)}%</small>}
                                  </strong>
                                </div>
                                <div>
                                  <span>累计盈亏</span>
                                  <strong className={tone(value.profit)}>
                                    {signed(value.profit)}
                                    <small>{signed(value.profitRate)}%</small>
                                  </strong>
                                </div>
                                <div>
                                  <span>持仓市值</span>
                                  <strong>{money(value.marketValue)}</strong>
                                </div>
                                <div>
                                  <span>可用资金</span>
                                  <strong>{money(value.cash)}</strong>
                                </div>
                              </div>
                            </section>
                            <EquityChart
                              account={account}
                              holdings={value.holds}
                              theme={theme}
                              onDailyDetails={() => go("history", { section: "summary" })}
                              onBenchmark={() => go("performance")}
                            />
                          </div>
                          <aside className="account-side">
                            <Allocation value={value} />
                          </aside>
                        </div>
                      </>
                    )}
                    {(page === "overview" || page === "holdings") && (
                      <Holdings
                        account={account}
                        value={value}
                        quotes={quotes}
                        quotesError={quotesQuery.isError}
                        quotesPaused={!preferences.autoQuotes}
                        onChart={openChart}
                        onOrder={(code, side) => setOrder({ code, side })}
                        onWatch={() => go("quotes", { section: "follow" })}
                        onMonitor={page === "holdings" ? () => go("holdings", { section: "monitor" }) : () => go("holdings")}
                        monitorLabel={page === "holdings" ? "持仓监控" : "查看持仓"}
                      />
                    )}
                    {page === "overview" && (
                        <div className="market-strip">
                          {["sh000001", "sz399001", "sz399006"].map(
                            (code, i) => {
                              const q = quotes.get(code);
                              return (
                                <button key={code} onClick={() => go("quotes")}>
                                  <span>
                                    {["上证指数", "深证成指", "创业板指"][i]}
                                  </span>
                                  <strong className={q ? tone(q.pct) : "muted"}>
                                    {q ? money(q.price) : "—"}
                                  </strong>
                                  <span className={q ? tone(q.pct) : "muted"}>
                                    {q ? signed(q.pct) + "%" : "行情待核"}
                                  </span>
                                </button>
                              );
                            },
                          )}
                          <span className="market-strip-note">
                            {quotesQuery.isError
                              ? "公开行情连接异常"
                              : quotes.size
                                ? "公开源参考报价"
                                : "正在连接公开行情"}
                          </span>
                        </div>
                    )}
                    {page === "trades" && (
                      <Trades securities={securities} workspace={workspace} onChart={openChart}
                        onManage={() => go("settings")} />
                    )}
                    {page === "settings" && (
                      <Settings
                        key={researchLocation.section || researchLocation.code || "settings"}
                        account={account}
                        securities={securities}
                        onSaved={accountSaved}
                        initialCode={researchLocation.code}
                        showReset={researchLocation.section === "reset"}
                        notify={notify}
                        health={health.data}
                      />
                    )}
                  </>
                )}
              </>
            )
          )}
          <footer className="app-footer">
            <span>
              <ShieldCheck size={13} />
              模拟研究工具 · 公开行情可能延迟
            </span>
            <span>
              {account
                ? `账本已保存 · ${new Date(account.updatedAt).toLocaleTimeString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false })}`
                : "连接数据库中"}
            </span>
          </footer>
        </main>
      </div>
      {notice && (
        <div className="toast" role="status">
          {notice}
          <button aria-label="关闭提示" onClick={() => setNotice("")}>
            <X size={16} />
          </button>
        </div>
      )}
      {account && (
        <OrderDialog
          account={account}
          order={order}
          onClose={() => setOrder(null)}
          onCondition={showCondition}
          securities={securities}
          quotes={quotes}
          preferences={preferences}
          notify={notify}
          onSaved={accountSaved}
        />
      )}
    </div>
  );
}

function Allocation({ value }: { value: Portfolio }) {
  const pct = value.total ? (value.marketValue / value.total) * 100 : 0;
  return (
    <section className="allocation">
      <h2>资金配置</h2>
      <div className="allocation-visual">
        <div
          className="allocation-donut"
          role="img"
          aria-label={`持仓 ${pct.toFixed(1)}%，现金 ${(100 - pct).toFixed(1)}%`}
          style={{
            background: `conic-gradient(var(--accent) 0% ${pct}%, var(--chart-cash) ${pct}% 100%)`,
          }}
        >
          <div>
            <strong>
              {pct.toFixed(1)}
              <small>%</small>
            </strong>
            <span>持仓比例</span>
          </div>
        </div>
      </div>
      <div className="allocation-row">
        <span>
          <i className="legend-dot stock-dot" />
          持仓市值
        </span>
        <strong>{money(value.marketValue)}</strong>
      </div>
      <div className="allocation-row">
        <span>
          <i className="legend-dot cash-dot" />
          可用资金
        </span>
        <strong>{money(value.cash)}</strong>
      </div>
      <div className="allocation-foot">
        <span>当前持仓</span>
        <strong>{value.holds.length} 只</strong>
        <span>初始本金</span>
        <strong>100 万元</strong>
      </div>
    </section>
  );
}

function EquityChart({
  account,
  holdings,
  theme,
  onDailyDetails,
  onBenchmark,
}: {
  account: Account;
  holdings: Holding[];
  theme: string;
  onDailyDetails: () => void;
  onBenchmark: () => void;
}) {
  const [range, setRange] = useState("全部");
  const [series, setSeries] = useState<"both" | "total" | "cash">("both");
  const container = useRef<HTMLDivElement>(null);
  const history = useQuery({
    queryKey: ["equity", account.revision],
    queryFn: () => getAccountEquity(account, holdings),
    staleTime: 600000,
    retry: false,
  });
  const points = useMemo(() => {
    const rows = history.data?.rows || [];
    if (range === "全部") return rows;
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - (range === "近一周" ? 7 : 30));
    return rows.filter((r) => r.date >= cutoff.toISOString().slice(0, 10));
  }, [history.data, range]);
  useEffect(() => {
    if (!container.current || !points.length) return;
    const styles = getComputedStyle(document.documentElement);
    const chart = createChart(container.current, {
      width: container.current.clientWidth,
      height: container.current.clientHeight,
      layout: {
        background: {
          type: ColorType.Solid,
          color: styles.getPropertyValue("--surface").trim(),
        },
        textColor: styles.getPropertyValue("--muted").trim(),
        fontFamily: "-apple-system, PingFang SC, sans-serif",
        fontSize: 12,
        attributionLogo: false,
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: styles.getPropertyValue("--line").trim() },
      },
      rightPriceScale: {
        borderVisible: false,
        scaleMargins: { top: 0.2, bottom: 0.15 },
      },
      timeScale: { borderVisible: false, timeVisible: false },
      localization: {
        locale: "zh-CN",
        priceFormatter: (price: number) => (price / 10000).toFixed(2) + "万",
      },
      handleScroll: false,
      handleScale: false,
    });
    const amountByDay = new Map(points.map((row) => [row.date, row]));
    const rangeStarts = points[0].date;
    const rangeEnds = points[points.length - 1].date;
    const gaps = (history.data?.missing || []).filter((date) => date >= rangeStarts && date <= rangeEnds);
    const allDays = [...new Set([...amountByDay.keys(), ...gaps])].sort();
    for (const key of series === "both" ? (["total", "cash"] as const) : [series]) {
      const line = chart.addSeries(LineSeries, {
        color: styles.getPropertyValue(key === "total" ? "--accent" : "--quiet").trim(),
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerRadius: 4,
      });
      line.setData(allDays.map((date) => {
        const point = amountByDay.get(date);
        return point ? { time: date as Time, value: point[key] } : { time: date as Time };
      }));
    }
    chart.timeScale().fitContent();
    const observer = new ResizeObserver((entries) => {
      chart.applyOptions({ width: Math.floor(entries[0].contentRect.width) });
      chart.timeScale().fitContent();
    });
    observer.observe(container.current);
    return () => {
      observer.disconnect();
      chart.remove();
    };
  }, [points, theme, series, history.data?.missing]);
  return (
    <section className="equity-section">
      <div className="section-heading">
        <div className="chart-series" aria-label="图表指标">
          <button
            className={series === "both" ? "selected" : ""}
            aria-pressed={series === "both"}
            onClick={() => setSeries("both")}
          >
            资产/现金
          </button>
          <button
            className={series === "total" ? "selected" : ""}
            aria-pressed={series === "total"}
            onClick={() => setSeries("total")}
          >
            总资产
          </button>
          <button
            className={series === "cash" ? "selected" : ""}
            aria-pressed={series === "cash"}
            onClick={() => setSeries("cash")}
          >
            现金
          </button>
        </div>
        <div className="segmented-control" aria-label="历史图表时间范围">
          {["近一周", "近一月", "全部"].map((label) => (
            <button
              key={label}
              aria-pressed={range === label}
              className={range === label ? "selected" : ""}
              onClick={() => setRange(label)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="equity-chart" ref={container}>
        {!points.length && (
          <div className="chart-empty">
            {history.isPending ? (
              <>
                <LoaderCircle className="spin" size={21} />
                <span>按真实成交与收盘价计算历史资产</span>
              </>
            ) : (
              <>
                <ChartCandlestick size={28} />
                <span>
                  {history.isError || history.data?.failed
                    ? "历史行情暂不可用"
                    : "所选范围暂无完整估值"}
                </span>
                <small>缺少价格的日期保留空白</small>
                <Button
                  variant="ghost"
                  size="small"
                  onClick={() => void history.refetch()}
                >
                  重新获取
                </Button>
              </>
            )}
          </div>
        )}
      </div>
      <div className="chart-caption">
        <span>
          <i className="legend-dot stock-dot" />
          {series === "cash" ? "可用资金" : "账户总资产"} · 未复权收盘估值
        </span>
        {series === "both" && <span><i className="legend-dot cash-dot" />可用资金</span>}
        <span>
          {history.data?.missing.length
            ? `${history.data.missing.length} 个交易日数据缺失`
            : "以已完成交易日为准"}
        </span>
        <div className="tool-actions">
          <button className="asset-record-link" onClick={onDailyDetails}>每日资金明细</button>
          <button className="asset-record-link" onClick={onBenchmark}>基准对比</button>
        </div>
      </div>
    </section>
  );
}

function Holdings({
  account,
  value,
  quotes,
  quotesError,
  quotesPaused,
  onChart,
  onOrder,
  onWatch,
  onMonitor,
  monitorLabel,
}: {
  account: Account;
  value: Portfolio;
  quotes: Map<string, Quote>;
  quotesError: boolean;
  quotesPaused: boolean;
  onChart: (code: string) => void;
  onOrder: (code: string, side: "BUY" | "SELL") => void;
  onWatch: () => void;
  onMonitor: () => void;
  monitorLabel: string;
}) {
  const [page, setPage] = useState(1);
  const positions = useQuery({
    queryKey: ["holdings", account.revision, page],
    queryFn: () =>
      request<{ items: { code: string }[]; total: number }>(
        "/api/holdings?page=" + page,
      ),
  });
  const displayed = (positions.data?.items || []).flatMap((position) =>
    value.holds.filter((hold) => hold.code === position.code),
  );
  return (
    <section className="holdings-section">
      <div className="section-heading holdings-heading">
        <div className="title-with-count">
          <h2>我的持仓</h2>
          <span>{value.holds.length}</span>
        </div>
        <div className="table-actions">
          <Button variant="ghost" size="small" onClick={onWatch}><Star size={15} />自选与行情</Button>
          <Button variant="outline" size="small" onClick={onMonitor}>{monitorLabel}</Button>
        </div>
      </div>
      <div className="table-scroll">
        <table className="holdings-table">
          <thead>
            <tr>
              <th>证券名称 / 代码</th>
              <th>最新参考价</th>
              <th>持仓 / 可卖</th>
              <th>平均成本</th>
              <th>持仓市值</th>
              <th>浮动盈亏</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {displayed.map((hold) => {
              const quote = quotes.get(hold.code);
              const q =
                !hold.priceSource?.startsWith("用户手动") &&
                quote?.price === hold.quote
                  ? quote
                  : undefined;
              return (
                <tr key={hold.code}>
                  <td>
                    <button
                      className="stock-name"
                      onClick={() => onChart(hold.code)}
                    >
                      {hold.name}
                      <small>
                        <span className="exchange-tag">
                          {hold.code.startsWith("6") ? "沪" : "深"}
                        </span>
                        {hold.code}
                      </small>
                    </button>
                  </td>
                  <td
                    title={
                      q
                        ? `${q.source} · ${quoteDate(q.time)}`
                        : `${hold.priceSource || "账本参考价"} · ${hold.priceDate}`
                    }
                  >
                    <strong>{money(hold.quote)}</strong>
                    <small className={q ? tone(q.pct) : "muted"}>
                      {q
                        ? signed(q.pct) + "%"
                        : (hold.priceSource?.startsWith("用户手动")
                            ? "手动 · "
                            : "") + hold.priceDate}
                    </small>
                  </td>
                  <td>
                    <span>{integer(hold.quantity)}</span>
                    <small>
                      {integer(sellableQuantity(account.ledger, hold.code))}{" "}
                      可卖
                    </small>
                  </td>
                  <td>{money(hold.avgCost)}</td>
                  <td>{money(hold.value)}</td>
                  <td className={tone(hold.unrealized)}>
                    <strong>{signed(hold.unrealized)}</strong>
                    <small>
                      {signed(
                        hold.totalCost
                          ? (hold.unrealized / hold.totalCost) * 100
                          : 0,
                      )}
                      %
                    </small>
                  </td>
                  <td>
                    <div className="row-actions">
                      <button onClick={() => onOrder(hold.code, "BUY")}>
                        买入
                      </button>
                      <button onClick={() => onOrder(hold.code, "SELL")}>
                        卖出
                      </button>
                      <button
                        aria-label={`研究${hold.name}`}
                        title="个股研究"
                        onClick={() => onChart(hold.code)}
                      >
                        <ChartCandlestick size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!value.holds.length && (
          <div className="table-empty">
            <Wallet size={28} />
            <h3>暂时没有持仓</h3>
            <p>模拟买入后，持仓和收益会显示在这里。</p>
          </div>
        )}
      </div>
      <div className="quote-note">
        <span
          className={cn(
            "status-dot",
            quotes.size && !quotesError && "status-open",
          )}
        />
        {quotesError
          ? "行情连接异常，当前使用账本参考价；不影响已保存成交。"
          : quotes.size
            ? "公开行情仅供参考，源端时间可在价格提示中查看。"
            : quotesPaused
              ? "自动行情已暂停，当前显示账本参考价。"
              : "正在获取公开行情，当前显示账本参考价。"}
      </div>
      <div className="table-footer">
        <span>成本包含模拟费用 · 当日买入数量遵循 T+1</span>
        <div className="pagination">
          <span>
            {positions.error
              ? "读取失败，请刷新"
              : positions.isPending
                ? "正在读取持仓…"
                : `共 ${positions.data?.total || 0} 只 · 第 ${page} 页`}
          </span>
          <Button
            variant="ghost"
            size="icon"
            disabled={page === 1}
            aria-label="持仓上一页"
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeft size={16} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            disabled={page * 10 >= (positions.data?.total || 0)}
            aria-label="持仓下一页"
            onClick={() => setPage(page + 1)}
          >
            <ChevronRight size={16} />
          </Button>
        </div>
      </div>
    </section>
  );
}

function Trades({
  securities,
  workspace,
  onChart,
  onManage,
}: {
  securities: Security[];
  workspace: Workspace;
  onChart: (code: string) => void;
  onManage: () => void;
}) {
  const [page, setPage] = useState(1);
  const [side, setSide] = useState("");
  const [reviewTrade, setReviewTrade] = useState<Trade | null>(null);
  const reviewNotes = new Map(workspace.query.data?.profile.reviews.map(note => [note.key, note]));
  const tradeName = (trade: Trade) => trade.name || securities.find(item => item.code === trade.code)?.name || trade.code;
  const query = useQuery({
    queryKey: ["trades", page, side],
    queryFn: () => getTrades(page, side),
  });
  return (
    <section className="trades-section">
      <div className="section-heading">
        <h2>模拟成交记录</h2>
        <Button variant="ghost" size="small" onClick={onManage}>账本备份与恢复</Button>
        <div className="segmented-control">
          {[
            ["", "全部"],
            ["BUY", "买入"],
            ["SELL", "卖出"],
          ].map(([value, label]) => (
            <button
              key={value}
              aria-pressed={side === value}
              className={side === value ? "selected" : ""}
              onClick={() => {
                setSide(value);
                setPage(1);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {query.isPending ? (
        <div className="page-loading">
          <LoaderCircle className="spin" />
          读取成交流水…
        </div>
      ) : query.error ? (
        <p className="inline-error">{query.error.message}</p>
      ) : (
        <>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>成交日期</th>
                  <th>证券</th>
                  <th>方向</th>
                  <th>成交价</th>
                  <th>数量</th>
                  <th>成交金额</th>
                  <th>费用</th>
                  <th>成交明细</th>
                </tr>
              </thead>
              <tbody>
                {query.data?.items.map((t) => (
                  <tr key={t.id}>
                    <td>
                      {t.date}
                      <small>
                        {t.seed
                          ? "历史初始建仓"
                          : t.executedAt
                            ? new Date(t.executedAt).toLocaleTimeString(
                                "zh-CN",
                                { timeZone: "Asia/Shanghai", hour12: false },
                              )
                            : "历史记录"}
                      </small>
                    </td>
                    <td>
                      <div className="trade-symbol-cell">
                        <button className="stock-name" onClick={() => onChart(t.code)}>{tradeName(t)}<small>{t.code}</small></button>
                        <Button variant="ghost" size="icon" disabled={!workspace.query.data}
                          className={reviewNotes.has(tradeReviewKey(t)) ? "trade-noted" : ""}
                          aria-label={`复盘 ${tradeName(t)} ${t.id}`} title={reviewNotes.has(tradeReviewKey(t)) ? "查看复盘" : "添加复盘"}
                          onClick={() => setReviewTrade(t)}><NotebookPen size={16} /></Button>
                      </div>
                      {reviewNotes.get(tradeReviewKey(t))?.tags.map(tag => <span className="trade-note-tag" key={tag}>{tag}</span>)}
                    </td>
                    <td>
                      <span
                        className={cn(
                          "trade-side",
                          t.side === "BUY" ? "up" : "down",
                        )}
                      >
                        {t.side === "BUY" ? "买入" : "卖出"}
                      </span>
                    </td>
                    <td>{money(t.price)}</td>
                    <td>{integer(t.quantity)}</td>
                    <td>{money(t.gross)}</td>
                    <td>{money(t.fee)}</td>
                    <td>
                      <details className="trade-details">
                        <summary>{t.strategyVersion || (t.seed ? "初始建仓" : "查看明细")}</summary>
                        <small>成交编号 {t.id}</small>
                        {t.source && <small>{t.source}</small>}
                        {t.quoteTime && <small>报价时点 {quoteDate(Date.parse(t.quoteTime))}</small>}
                        {t.reason && <small>{t.reason}</small>}
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {query.data?.total === 0 && (
              <div className="table-empty">暂无符合条件的成交</div>
            )}
          </div>
          <div className="table-footer">
            <span>共 {query.data?.total || 0} 笔 · 每页 25 笔</span>
            <div className="pagination">
              <Button
                variant="ghost"
                size="icon"
                disabled={page === 1}
                aria-label="上一页"
                onClick={() => setPage(page - 1)}
              >
                <ChevronLeft size={17} />
              </Button>
              <span>第 {page} 页</span>
              <Button
                variant="ghost"
                size="icon"
                disabled={page * 25 >= (query.data?.total || 0)}
                aria-label="下一页"
                onClick={() => setPage(page + 1)}
              >
                <ChevronRight size={17} />
              </Button>
            </div>
          </div>
        </>
      )}
      {reviewTrade && (
        <TradeReviewDialog key={tradeReviewKey(reviewTrade)} trade={reviewTrade}
          name={tradeName(reviewTrade)} note={reviewNotes.get(tradeReviewKey(reviewTrade))}
          workspace={workspace} close={() => setReviewTrade(null)} />
      )}
    </section>
  );
}

function OrderDialog({
  account,
  order,
  onClose,
  onCondition,
  securities,
  quotes,
  preferences,
  onSaved,
  notify,
}: {
  account: Account;
  order: { code: string; side: "BUY" | "SELL" } | null;
  onClose: () => void;
  onCondition: (code: string, side: OrderSide) => void;
  securities: Security[];
  quotes: Map<string, Quote>;
  preferences: ReturnType<typeof readPrefs>;
  onSaved: (account: Account) => void;
  notify: (text: string) => void;
}) {
  const [code, setCode] = useState("601133");
  const [side, setSide] = useState<"BUY" | "SELL">("BUY");
  const [quantity, setQuantity] = useState<string | null>(null);
  const [term, setTerm] = useState("");
  const [criteria, setCriteria] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const token = useRef(crypto.randomUUID());
  useEffect(() => {
    if (order) {
      setCode(order.code);
      setSide(order.side);
      setQuantity(null);
      setTerm("");
      setCriteria("");
      setError("");
      token.current = crypto.randomUUID();
    }
  }, [order]);
  const matches = useQuery({
    queryKey: ["order-symbols", criteria],
    queryFn: () => findSecurities(criteria, { knownRows: securities }),
    enabled: !!order && !!criteria,
    staleTime: 60000,
    retry: false,
  });
  function selectSecurity(next: string) {
    setCode(next);
    setQuantity(null);
    setError("");
    token.current = crypto.randomUUID();
  }
  function search() {
    const input = term.trim();
    if (!input) {
      setCriteria("");
      return;
    }
    const exact = input.replace(/^(sh|sz)(?=\d{6}$)/i, "");
    if (/^(60|68|00|30)\d{4}$/.test(exact)) {
      setCriteria("");
      selectSecurity(exact);
      return;
    }
    selectSecurity("");
    setCriteria(input);
  }
  useEffect(() => {
    if (order && criteria && !code && matches.data?.rows.length === 1)
      selectSecurity(matches.data.rows[0].code);
  }, [order, criteria, code, matches.data]);
  const fresh = useQuery({
    queryKey: ["order-quote", code],
    queryFn: () => getQuotes([code]),
    enabled: !!order && /^(60|68|00|30)\d{4}$/.test(code),
    refetchInterval: order ? 10000 : false,
    retry: false,
  });
  const q = fresh.data?.quotes.find((q) => q.code === code) || quotes.get(code);
  const available = sellableQuantity(account.ledger, code);
  const minimum = side === "BUY" && code.startsWith("688") ? 200 : 100;
  useEffect(() => {
    if (quantity !== null || !code) return;
    const shares = side === "SELL" ? available
      : q ? budgetQuantity(Math.min(preferences.defaultBudget, account.ledger.cash), q.price) : null;
    if (shares !== null) setQuantity(shares >= minimum ? String(shares) : "");
  }, [account.ledger.cash, available, code, minimum, preferences.defaultBudget, q, quantity, side]);
  const gross = (q?.price || 0) * Number(quantity);
  const fee = gross > 0 ? feeTotal(fees(side, gross)) : 0;
  const preview = manualPreviewCheck(account.ledger, {
    security: q && code ? { code, name: q.name } : null,
    quote: q,
    side,
    quantity: Number(quantity),
    previewPrice: q?.price,
  });
  const choices = matches.data?.rows || securities.filter((security) => !security.halted);
  const selectedName = q?.name || securities.find((security) => security.code === code)?.name || code;
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !q || !preview.ok) return;
    if (preferences.confirmTrades &&
      !window.confirm(`确认模拟${side === "BUY" ? "买入" : "卖出"} ${q.name} ${quantity} 股？系统会重新核验报价。`)) return;
    setBusy(true);
    setError("");
    try {
      const result = await request<{ account: AccountDocument }>(
        "/api/orders",
        {
          method: "POST",
          body: JSON.stringify({
            requestId: token.current,
            code,
            side,
            quantity: Number(quantity),
            previewPrice: q.price,
          }),
        },
      );
      onSaved(parseAccount(result.account));
      notify("模拟成交已保存到数据库");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "下单失败，请重新核验");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open={!!order}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      title="模拟下单"
      description="使用虚拟资金。提交时，Go 服务会重新核验报价、费用、资金与 T+1。"
    >
      <form onSubmit={submit} className="order-form">
        <div className="segmented-control order-sides">
          {(["BUY", "SELL"] as const).map((value) => (
            <button
              type="button"
              aria-pressed={side === value}
              className={
                side === value
                  ? `selected ${value === "BUY" ? "up" : "down"}`
                  : ""
              }
              key={value}
              disabled={busy}
              onClick={() => {
                if (side === value) return;
                setSide(value);
                setQuantity(null);
                setError("");
                token.current = crypto.randomUUID();
              }}
            >
              {value === "BUY" ? "模拟买入" : "模拟卖出"}
            </button>
          ))}
        </div>
        <label htmlFor="order-search">搜索证券</label>
        <div className="order-search">
          <input
            id="order-search"
            value={term}
            disabled={busy}
            maxLength={40}
            placeholder="代码、名称或拼音"
            onChange={(event) => setTerm(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                search();
              }
            }}
          />
          <Button type="button" variant="outline" onClick={search} disabled={busy || !term.trim()}>
            搜索
          </Button>
        </div>
        {criteria && (
          <small className="muted" role="status">
            {matches.isFetching ? "正在搜索证券…" : matches.error ? "搜索暂不可用，请重试"
              : matches.data?.rows.length ? `找到 ${matches.data.rows.length} 只证券` : "没有匹配的证券"}
          </small>
        )}
        <label>
          选择证券
          <select value={code} disabled={busy} onChange={(event) => selectSecurity(event.target.value)} required>
            <option value="">选择证券</option>
            {code && !choices.some((security) => security.code === code) &&
              <option value={code}>{selectedName} {selectedName !== code ? code : ""}</option>}
            {choices.map((security) => (
              <option key={security.code} value={security.code}>{security.name} {security.code}</option>
            ))}
          </select>
        </label>
        <div className="order-quote">
          <div>
            <span>{q?.name || "等待核验"}</span>
            <strong className={q ? tone(q.pct) : ""}>
              {q ? money(q.price) : "—"}
              <small>{q ? signed(q.pct) + "%" : ""}</small>
            </strong>
          </div>
          <Button
            variant="outline"
            type="button"
            size="small"
            disabled={busy || !code || fresh.isFetching}
            onClick={() => void fresh.refetch()}
          >
            <RefreshCw size={14} className={fresh.isFetching ? "spin" : ""} />
            核验报价
          </Button>
        </div>
        <small className="muted">
          {q
            ? `${q.source} · ${quoteDate(q.time)}`
            : fresh.isError
              ? "行情暂不可用，请重试"
              : code ? "正在读取公开行情" : "选择证券后核验报价"}
        </small>
        <label>
          数量（股）
          <input
            type="number"
            min={minimum}
            step="100"
            value={quantity ?? ""}
            disabled={busy}
            onChange={(e) => {
              setQuantity(e.target.value);
              setError("");
              token.current = crypto.randomUUID();
            }}
            required
          />
        </label>
        <div className="order-values">
          <span>{side === "BUY" ? "可用资金" : "T+1 可卖数量"}</span>
          <strong>
            {side === "BUY"
              ? "¥ " + money(account.ledger.cash)
              : integer(available) + " 股"}
          </strong>
          <span>预计成交金额</span>
          <strong>¥ {money(gross)}</strong>
          <span>预计模拟费用</span>
          <strong>¥ {money(fee)}</strong>
          <span>{side === "BUY" ? "预计支出" : "预计到账"}</span>
          <strong>¥ {money(side === "BUY" ? gross + fee : gross - fee)}</strong>
        </div>
        {!preview.ok && "error" in preview && <p className="notice-panel">{String(preview.error)}</p>}
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        <div className="order-submit-actions">
          <Button type="button" variant="outline" disabled={!code || busy} onClick={() => onCondition(code, side)}>
            设为条件单
          </Button>
          <Button
            type="submit"
            className="order-submit"
            disabled={!preview.ok || busy}
          >
            {busy ? (
              <LoaderCircle className="spin" size={17} />
            ) : (
              <ShieldCheck size={17} />
            )}
            确认模拟{side === "BUY" ? "买入" : "卖出"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

interface LedgerReplacement {
  /** 预览过的合法账本 JSON。 */ serialized: string;
  /** 打开预览时的数据库版本。 */ revision: number;
  /** 替换后的成交笔数。 */ trades: number;
  /** 替换后的可用资金，元。 */ cash: number;
  /** 从文件导入或恢复初始账本。 */ kind: "import" | "reset";
}

function replacementPreview(serialized: string, revision: number, kind: LedgerReplacement["kind"]): LedgerReplacement {
  const ledger: Ledger = JSON.parse(serialized);
  return { serialized, revision, trades: ledger.trades.length, cash: ledger.cash, kind };
}

function browserLedgerBackup() {
  try {
    const preserved = localStorage.getItem("jianwei-before-cloud-backup");
    if (preserved) return preserved;
    return localStorage.getItem("jianwei-cloud-initialized") ? null : localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function Settings({
  account,
  securities,
  onSaved,
  notify,
  health,
  initialCode,
  showReset,
}: {
  account: Account;
  securities: Security[];
  onSaved: (account: Account) => void;
  notify: (text: string) => void;
  health?: { runtime: string; storage: string };
  initialCode?: string;
  showReset: boolean;
}) {
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<LedgerReplacement | null>(() =>
    showReset ? replacementPreview(JSON.stringify(initialState()), account.revision, "reset") : null);
  function prepareReset() {
    setError("");
    setPending(replacementPreview(JSON.stringify(initialState()), account.revision, "reset"));
  }
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState(initialCode || "601133");
  const [price, setPrice] = useState("");
  const [date, setDate] = useState(shDate());
  async function commit(serialized: string, revision = account.revision, replace = false) {
    setBusy(true);
    setError("");
    try {
      onSaved(await saveAccount(serialized, revision, replace));
      if (replace) void client.invalidateQueries({ queryKey: conditionQueryKey });
      notify("账本已保存到数据库");
      setPending(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }
  const [localBackup] = useState(browserLedgerBackup);
  function prepareImport(text: string, revision: number) {
    setPending(null);
    try {
      setPending(replacementPreview(importLedger(text), revision, "import"));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "账本校验失败");
    }
  }
  async function fileSelected(file?: File) {
    if (!file) return;
    setPending(null);
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error("账本文件不能超过 2 MB");
      prepareImport(await file.text(), account.revision);
    } catch (err) {
      setError(err instanceof Error ? err.message : "读取失败");
    }
    if (input.current) input.current.value = "";
  }
  function mark(e: FormEvent) {
    e.preventDefault();
    const next = structuredClone(account.ledger);
    const result = markPrice(next, code, Number(price), date);
    if (!result.ok) {
      setError(result.error || "参考价无效");
      return;
    }
    void commit(JSON.stringify(next));
  }
  return (
    <div className="settings-grid">
      <section className="settings-section">
        <h2>账本备份与迁移</h2>
        <p>
          可导入旧版或新版 JSON 备份，确认后替换当前账本。
        </p>
        <div className="settings-actions">
          <Button variant="outline" onClick={() => exportLedger(account)}>
            <Download size={16} />
            导出当前账本
          </Button>
          <Button variant="outline" onClick={() => input.current?.click()}>
            <Upload size={16} />
            选择账本文件
          </Button>
          {localBackup && (
            <Button variant="outline" disabled={busy} onClick={() => prepareImport(localBackup, account.revision)}>
              读取此浏览器的旧账本
            </Button>
          )}
          <Button variant="outline" disabled={busy} onClick={prepareReset}>
            恢复初始盘
          </Button>
        </div>
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => void fileSelected(e.target.files?.[0])}
        />
        {pending && (
          <div className="import-preview">
            <strong>{pending.kind === "reset" ? "恢复初始短线盘" : "文件校验通过"}</strong>
            <p>
              {pending.kind === "reset" ? "当前短线成交和策略记录将被替换。" : ""}
              替换后含 {pending.trades} 笔成交，可用资金 ¥ {money(pending.cash)}。
              待触发条件单会被撤销。
            </p>
            <div className="settings-actions">
              <Button
                variant="danger"
                disabled={busy}
                onClick={() => void commit(pending.serialized, pending.revision, true)}
              >
                {pending.kind === "reset" ? "确认恢复初始盘" : "确认替换当前账本"}
              </Button>
              <Button variant="ghost" onClick={() => setPending(null)}>
                取消
              </Button>
            </div>
          </div>
        )}
        <div className="settings-actions">
          <Button variant="ghost" asChild>
            <a
              href="#preferences"
            >
              研究偏好与数据健康
              <ExternalLink size={14} />
            </a>
          </Button>
        </div>
        <div className="settings-meta">
          <Database size={18} />
          <div>
            <strong>{health?.storage || "数据库连接中"}</strong>
            <span>
              {health?.runtime || "Go 服务"} · 账本版本 {account.revision}
            </span>
          </div>
        </div>
      </section>
      <section className="settings-section">
        <h2>手动维护参考价</h2>
        <p>只用于持仓估值，不修改已有成交。人工价格会带有“未经核验”标记。</p>
        <form onSubmit={mark} className="mark-form">
          <label>
            证券
            <select value={code} onChange={(e) => setCode(e.target.value)}>
              {securities
                .filter((s) => !s.halted)
                .map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.name} {s.code}
                  </option>
                ))}
            </select>
          </label>
          <div className="two-fields">
            <label>
              参考价格（元）
              <input
                type="number"
                min="0.01"
                max="1000000"
                step="0.01"
                value={price}
                required
                onChange={(e) => setPrice(e.target.value)}
              />
            </label>
            <label>
              价格日期
              <input
                type="date"
                value={date}
                required
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
          </div>
          <Button variant="outline" disabled={busy} type="submit">
            保存参考价
          </Button>
        </form>
      </section>
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      <details className="settings-section rules-section">
        <summary>模拟账户规则</summary>
        <div>
          <span>初始虚拟本金</span>
          <strong>¥ 1,000,000.00</strong>
          <span>佣金</span>
          <strong>万分之 2.5，最低 5 元</strong>
          <span>过户费</span>
          <strong>十万分之一，双向</strong>
          <span>卖出印花税</span>
          <strong>万分之五</strong>
          <span>数量与结算</span>
          <strong>100 股整手 · T+1 · 科创板买入至少 200 股</strong>
        </div>
        <p>
          初始持仓来自 2026-11-19
          历史收盘快照。所有成交仅为模拟，不连接券商或真实资金。
        </p>
      </details>
    </div>
  );
}
