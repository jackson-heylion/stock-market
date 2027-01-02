import { useCallback, useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { session } from "../../market.js";
import { parseAccount, request } from "./api";
import type { Account, AccountDocument } from "./types";

export type OrderSide = "BUY" | "SELL";
export type ConditionTab = "pending" | "closed";
export type ConditionMetric = "price" | "dayChange" | "openChange" | "volume" | "turnover" | "turnoverRate"
  | "indexChange" | "holdingReturn" | "time" | "trailPercent" | "trailAmount";
export type ConditionComparison = "above" | "below" | "crossUp" | "crossDown" | "inside" | "outside";

export interface ConditionRule {
  /** 行情、持仓、时间或跟踪指标。 */ metric: ConditionMetric;
  /** 数值条件的比较方式。 */ comparison?: ConditionComparison;
  /** 阈值或区间下限，单位随指标。 */ value?: number;
  /** 价格区间上限，元。 */ upper?: number;
  /** 定时触发的绝对北京时间。 */ at?: string;
  /** 指数涨跌幅条件选定的指数。 */ index?: string;
}

export interface ConditionTrigger {
  /** 所有条件同时满足，或任一条件满足。 */ match: "all" | "any";
  /** 用户设置的条件，按配置顺序。 */ rules: ConditionRule[];
}

export interface ConditionInput {
  /** 创建重试时使用的唯一编号。 */ id: string;
  /** 六位 A 股证券代码。 */ code: string;
  /** 创建时展示的证券简称。 */ name: string;
  /** 买入或卖出。 */ side: OrderSide;
  /** 旧版单价条件的比较方式。 */ comparison?: "above" | "below";
  /** 旧版单价条件的参考价，元。 */ targetPrice?: number;
  /** 新版可组合的条件。 */ trigger?: ConditionTrigger;
  /** 拟交易股数。 */ quantity: number;
  /** 北京时间该日 15:00 到期。 */ validUntil: string;
}

export interface ConditionOrder extends ConditionInput {
  /** 待触发、已成交、未成交、已到期或已撤销。 */ status: "pending" | "filled" | "rejected" | "expired" | "cancelled";
  /** 创建时间，UTC 毫秒。 */ createdAt: number;
  /** 最近状态变更时间，UTC 毫秒。 */ updatedAt: number;
  /** 实际触发报价，元。 */ triggerPrice?: number;
  /** 实际触发报价时间，UTC 毫秒。 */ triggerTime?: number;
  /** 成交编号，仅在已成交时返回。 */ tradeId?: string;
  /** 执行失败或账本替换原因。 */ reason?: string;
  /** 与规则顺序相同的穿越和跟踪进度。 */ observations?: ConditionObservation[];
  /** 触发时满足的规则编号，从 1 开始。 */ triggered?: number[];
}

interface ConditionObservation {
  /** 最新记录的源端报价时间，UTC 毫秒。 */ time?: number;
  /** 前一次价格或跟踪峰值、谷值，元。 */ value?: number;
}

interface ConditionPage {
  /** 本页条件单。 */ items: ConditionOrder[];
  /** 当前状态的记录总数。 */ total: number;
  /** 数据库页码，从 1 开始。 */ page: number;
  /** 每页条数。 */ pageSize: number;
}

interface ConditionChange {
  /** 本次处理后的条件单。 */ order: ConditionOrder;
  /** 当前账本和版本。 */ account: AccountDocument;
}

interface ConditionCheck {
  /** 有变化时返回的新账本和版本。 */ account?: AccountDocument;
  /** 本次模拟成交的条件单。 */ filled: ConditionOrder[];
  /** 取得有效报价并核验的条件单笔数。 */ checked: number;
  /** 核验后已保存执行结果或跟踪进度。 */ changed?: boolean;
  /** 是否处于连续交易时段。 */ trading: boolean;
}

export const conditionQueryKey = ["conditional-orders"];
const endpoint = "/api/conditional-orders";
export const conditionPageQuery = (state: ConditionTab, page: number) => ({
  queryKey: [...conditionQueryKey, state, page],
  queryFn: () => request<ConditionPage>(`${endpoint}?state=${state}&page=${page}`),
  staleTime: 5000,
});
export const createCondition = (input: ConditionInput) => request<ConditionChange>(endpoint, {
  method: "POST", body: JSON.stringify(input),
});
export const cancelCondition = (id: string) => request<ConditionChange>(`${endpoint}/${encodeURIComponent(id)}/cancel`, {
  method: "POST",
});

export function useConditionCheck(onSaved: (account: Account) => void, notify: (message: string) => void) {
  const client = useQueryClient();
  const query = useQuery({ ...conditionPageQuery("pending", 1), refetchInterval: 60000 });
  const pending = query.data?.total || 0;
  const armed = pending > 0;
  const lastChecked = useRef(0);
  const inFlight = useRef<Promise<ConditionCheck> | null>(null);

  const check = useCallback(() => {
    if (!inFlight.current) {
      lastChecked.current = Date.now();
      inFlight.current = request<ConditionCheck>(`${endpoint}/check`, { method: "POST" }).then(result => {
        if (result.account && result.filled.length) {
          onSaved(parseAccount(result.account));
        }
        if (result.changed || result.account) {
          void client.invalidateQueries({ queryKey: conditionQueryKey });
        }
        if (result.filled.length === 1) notify(`${result.filled[0].name} 条件单已模拟成交`);
        if (result.filled.length > 1) notify(`${result.filled.length} 笔条件单已模拟成交`);
        return result;
      }).finally(() => { inFlight.current = null; });
    }
    return inFlight.current;
  }, [client, notify, onSaved]);

  useEffect(() => {
    if (!armed) return;
    function tick() {
      if (document.hidden || (session() !== "open" && Date.now() - lastChecked.current < 60000)) return;
      // 手动核验显示错误，自动核验保留条件单供下次检查。
      void check().catch(() => {});
    }
    const timer = window.setInterval(tick, 15000);
    document.addEventListener("visibilitychange", tick);
    tick();
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [armed, check]);

  return { pending, check };
}
