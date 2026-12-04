import { useLayoutEffect, useRef } from "react";
import { mountResearch } from "../../app.js";
import "../../style.css";
import "../../theme.css";
import "../../radar.css";
import "./research.css";
import type { AccountDocument, Ledger } from "./types";

export interface ResearchLocation {
  /** 证券详情页使用的六位代码。 */
  code?: string;
  /** 当前页面内的子分区。 */
  section?: string;
  /** 策略、持仓和成交使用的账户。 */
  account?: "manual" | "robot";
  /** 进入图表时指定的周期。 */
  period?: string;
  /** 从全局入口提交给行情中心的证券查询。 */
  query?: string;
}

interface ResearchWorkspaceProps {
  /** 工作台中的研究入口。 */
  page: string;
  /** 当前入口附带的证券和分区。 */
  location: ResearchLocation;
  /** 后端已校验的短线账本。 */
  ledger: Ledger;
  /** 工作台的当前显示主题。 */
  theme: string;
  /** 跳转到同一工作台的其他页面。 */
  onNavigate: (page: string, location: ResearchLocation) => void;
  /** 打开工作台的模拟交易窗口。 */
  onOrder: (code?: string, side?: "BUY" | "SELL") => void;
  /** 同步设置页中的主题选择。 */
  onTheme: (theme: string) => void;
  /** 让 React 页面同步浏览器交易与行情偏好。 */
  onPreferencesChange: () => void;
  /** 同步研究流程提交后的账本。 */
  onSaved: (document: AccountDocument) => void;
  /** 向工作台展示操作反馈。 */
  notify: (message: string) => void;
}

export default function ResearchWorkspace(props: ResearchWorkspaceProps) {
  const root = useRef<HTMLDivElement>(null);
  const controller = useRef<ReturnType<typeof mountResearch>>(null);
  const callbacks = useRef(props);
  callbacks.current = props;

  useLayoutEffect(() => {
    if (!root.current) return;
    const view = mountResearch(root.current, {
      onNavigate: (page: string, location: ResearchLocation) =>
        callbacks.current.onNavigate(page, location),
      onOrder: (code?: string, side?: "BUY" | "SELL") =>
        callbacks.current.onOrder(code, side),
      onTheme: (theme: string) => callbacks.current.onTheme(theme),
      onPreferencesChange: () => callbacks.current.onPreferencesChange(),
      onSaved: (document: AccountDocument) => callbacks.current.onSaved(document),
      notify: (message: string) => callbacks.current.notify(message),
    });
    controller.current = view;
    return () => view.dispose();
  }, []);

  useLayoutEffect(() => {
    const { page, location, ledger, theme } = props;
    const wave = page === "wave";
    const view = wave
      ? location.section === "trades" || location.section === "watchlist"
        ? location.section
        : "overview"
      : page === "history"
        ? "overview"
        : page === "preferences"
          ? "settings"
          : page === "holdings"
            ? "watchlist"
            : page;
    const section =
      location.section || (page === "preferences" ? "display" : undefined);
    controller.current?.show(
      {
        ...location,
        page: view,
        section,
        account: wave ? "robot" : location.account || "manual",
      },
      ledger,
      theme,
    );
  }, [props.page, props.location, props.ledger, props.theme]);

  return <div className="research-workspace" ref={root} />;
}
