import { useEffect, useMemo, useRef, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { ArrowUpRight, Plus, X } from "lucide-react";
import { createChart, ColorType, LineSeries, type Time } from "lightweight-charts";
import { Button, Dialog } from "./components/ui";
import { SymbolSearch } from "./components/SymbolSearch";
import { compareReturns } from "./relative-returns.js";
import { dailyHistory, getAccountEquity, stockReturns, type HoldingQuantity } from "./analysis-data";
import type { Account } from "./types";
import type { ResearchSymbol } from "./workspace";

type Comparison = NonNullable<ReturnType<typeof compareReturns>>;
const formatPercent = (n: number) => `${n > 0 ? "+" : ""}${n.toFixed(2)}%`;
const colorTone = (n: number) => n > 0 ? "up" : n < 0 ? "down" : "muted";

function TimeWindow({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  return (
    <div className="segmented-control tool-window" aria-label="回看交易日">
      {[20, 60, 120].map(days => (
        <button key={days} aria-pressed={value === days} className={value === days ? "selected" : ""}
          onClick={() => onChange(days)}>{days}日</button>
      ))}
    </div>
  );
}

function Curve({ data, theme }: { data: Comparison; theme: string }) {
  const container = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  useEffect(() => {
    const host = container.current;
    if (!host) return;
    const styles = getComputedStyle(host);
    const token = (name: string) => styles.getPropertyValue(name).trim();
    const chart = createChart(host, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: token("--surface") },
        textColor: token("--muted"),
        attributionLogo: false,
        fontSize: 12,
      },
      grid: { vertLines: { visible: false }, horzLines: { color: token("--line") } },
      timeScale: { borderVisible: false, rightOffset: 1 },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: .13, bottom: .13 } },
      localization: { locale: "zh-CN", priceFormatter: formatPercent },
      handleScroll: false,
      handleScale: false,
    });
    data.series.forEach((curve, index) => {
      const line = chart.addSeries(LineSeries, {
        color: token(`--curve-${index}`),
        lineWidth: index === 0 ? 3 : 2,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerRadius: 4,
      });
      line.setData(curve.points.map(({date, value}) =>
        value === null ? { time: date as Time } : { time: date as Time, value }));
      if (index === 0) line.createPriceLine({ price: 0, color: token("--line"), axisLabelVisible: false });
    });
    chart.timeScale().fitContent();
    chart.subscribeCrosshairMove(({time}) => setCursor(typeof time === "string" ? time : null));
    return () => chart.remove();
  }, [data, theme]);
  const active = cursor && data.series[0].points.some(point => point.date === cursor) ? cursor : data.end;

  return (
    <figure className="return-figure">
      <div className="return-legend" aria-label="图表数值">
        {data.series.map((item, index) => {
          const value = item.points.find(point => point.date === active)?.value;
          return (
            <div key={item.id}>
              <i style={{background: `var(--curve-${index})`}} aria-hidden="true" />
              <span>{item.name}</span>
              <strong>{value == null ? "—" : formatPercent(value)}</strong>
            </div>
          );
        })}
        <time dateTime={active}>{active}</time>
      </div>
      <div className="return-canvas" ref={container} role="img" aria-label="同起点收益率曲线" />
      <figcaption>{data.start} 至 {data.end} · {data.observations} 个共同交易日</figcaption>
    </figure>
  );
}

function Unavailable({ busy, failed, short, retry }: {
  busy: boolean;
  failed: boolean;
  short?: string;
  retry: () => void;
}) {
  if (busy) return <div className="tool-chart-placeholder" role="status">正在核对各标的收盘数据…</div>;
  return (
    <div className="tool-chart-placeholder">
      <p>{failed ? "历史数据暂不可用。" : short || "共同交易日不足，暂时无法对比。"}</p>
      {failed && <Button variant="outline" size="small" onClick={retry}>重新读取</Button>}
    </div>
  );
}

export function StockComparison({ initialCode, candidates, theme, openChart }: {
  initialCode?: string;
  candidates: ResearchSymbol[];
  theme: string;
  openChart: (code: string) => void;
}) {
  const [selection, setSelection] = useState(() => {
    const initial = initialCode && (candidates.find(symbol => symbol.code === initialCode) || {code: initialCode, name: initialCode});
    return initial ? [initial, ...candidates.filter(symbol => symbol.code !== initial.code).slice(0, 1)] : candidates.slice(0, 2);
  });
  const [adding, setAdding] = useState(false);
  const [window, setWindow] = useState(60);
  const sources = useQueries({
    queries: selection.map(symbol => ({
      queryKey: ["relative-stock", symbol.code],
      queryFn: () => stockReturns(symbol.code),
      staleTime: 300000,
      retry: false,
    })),
    combine: results => ({
      points: results.map(result => result.data),
      pending: results.some(result => result.isPending),
      failed: results.some(result => result.isError),
      retry: () => results.forEach(result => void result.refetch()),
    }),
  });
  const data = useMemo(() => sources.points.every(Boolean)
    ? compareReturns(selection.map((symbol, index) => ({
      id: symbol.code, name: symbol.name, points: sources.points[index] || [],
    })), window)
    : null, [selection, sources.points, window]);

  function add(symbol: ResearchSymbol) {
    if (selection.length < 4 && !selection.some(item => item.code === symbol.code)) {
      setSelection([...selection, symbol]);
      setAdding(false);
    }
  }

  return (
    <section className="tool-surface return-surface">
      <div className="tool-toolbar">
        <div className="compare-selection">
          {selection.map((item, index) => (
            <div className="compare-chip" key={item.code}>
              <i style={{background: `var(--curve-${index})`}} aria-hidden="true" />
              <button onClick={() => openChart(item.code)} title={`研究 ${item.name}`}>
                {item.name}<small>{item.code !== item.name && item.code}</small>
              </button>
              <button type="button" className="compare-remove" aria-label={`移除 ${item.name}`}
                onClick={() => setSelection(selection.filter(symbol => symbol.code !== item.code))}>
                <X size={14} />
              </button>
            </div>
          ))}
          <Button variant="outline" size="small" disabled={selection.length >= 4} onClick={() => setAdding(true)}>
            <Plus size={16} />添加标的
          </Button>
        </div>
        <TimeWindow value={window} onChange={setWindow} />
      </div>
      {data ? (
        <>
          <Curve data={data} theme={theme} />
          <div className="tool-table-scroll">
            <table className="tool-table return-table">
              <thead><tr><th scope="col">证券</th><th scope="col">区间涨跌</th><th scope="col">区间最大回撤</th><th scope="col">操作</th></tr></thead>
              <tbody>{data.series.map(item => (
                <tr key={item.id}>
                  <th scope="row">{item.name}<small>{item.id}</small></th>
                  <td className={colorTone(item.change)}>{formatPercent(item.change)}</td>
                  <td className={colorTone(item.drawdown)}>{formatPercent(item.drawdown)}</td>
                  <td><Button variant="ghost" size="small" onClick={() => openChart(item.id)}>研究<ArrowUpRight size={14} /></Button></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <p className="tool-footnote">前复权日线 · 第一个共同收盘日归零 · 缺失数据留空</p>
        </>
      ) : (
        <Unavailable busy={selection.length > 1 && sources.pending} failed={sources.failed}
          short={selection.length < 2 ? "添加至少两只证券，比较同一区间的涨跌幅。" : undefined}
          retry={sources.retry} />
      )}
      <Dialog open={adding} onOpenChange={setAdding} title="添加对比证券" description="同一张图可对比最多四只沪深证券。">
        <SymbolSearch onSelect={add} selected={selection.map(symbol => symbol.code)} />
      </Dialog>
    </section>
  );
}

const benchmarks = [
  { code: "sh000300", name: "沪深300" },
  { code: "sh000001", name: "上证指数" },
];

export function BenchmarkComparison({ account, holdings, theme }: {
  account: Account;
  holdings: HoldingQuantity[];
  theme: string;
}) {
  const [chosen, setChosen] = useState(benchmarks[0].code);
  const [window, setWindow] = useState(60);
  const benchmark = benchmarks.find(item => item.code === chosen) || benchmarks[0];
  const equity = useQuery({
    queryKey: ["equity", account.revision],
    queryFn: () => getAccountEquity(account, holdings),
    staleTime: 600000,
    retry: false,
  });
  const index = useQuery({
    queryKey: ["benchmark-history", benchmark.code],
    queryFn: () => dailyHistory(benchmark.code),
    staleTime: 600000,
    retry: false,
  });
  const data = useMemo(() => equity.data && index.data && compareReturns([
    {
      id: "account",
      name: "短线账户",
      points: equity.data.rows.map(row => ({ date: row.date, value: row.total })),
      calendar: equity.data.missing,
    },
    {
      id: benchmark.code,
      name: benchmark.name,
      points: index.data.map(row => ({ date: row.date, value: row.close })),
    },
  ], window), [equity.data, index.data, benchmark, window]);
  const stats = data && [
    { label: "账户区间收益", value: data.series[0].change },
    { label: "基准区间涨跌", value: data.series[1].change },
    { label: "超额收益", value: data.series[0].change - data.series[1].change, points: true },
    { label: "账户最大回撤", value: data.series[0].drawdown },
  ];
  return (
    <section className="tool-surface return-surface">
      <div className="tool-toolbar">
        <label className="tool-inline-label">对照基准
          <select value={chosen} onChange={event => setChosen(event.target.value)}>
            {benchmarks.map(item => <option value={item.code} key={item.code}>{item.name}</option>)}
          </select>
        </label>
        <TimeWindow value={window} onChange={setWindow} />
      </div>
      {data && stats ? (
        <>
          <dl className="return-stats">
            {stats.map(item => (
              <div key={item.label}>
                <dt>{item.label}</dt>
                <dd className={colorTone(item.value)}>{item.points ? `${item.value > 0 ? "+" : ""}${item.value.toFixed(2)} 个百分点` : formatPercent(item.value)}</dd>
              </div>
            ))}
          </dl>
          <Curve data={data} theme={theme} />
          <p className="tool-footnote">短线账本按收盘权益计算，含模拟交易费用。基准采用价格指数收盘价。回撤按区间内可核验的数据计算。</p>
        </>
      ) : <Unavailable busy={equity.isPending || index.isPending} failed={equity.isError || index.isError || !!equity.data?.failed}
        retry={() => { void equity.refetch(); void index.refetch(); }} />}
    </section>
  );
}
