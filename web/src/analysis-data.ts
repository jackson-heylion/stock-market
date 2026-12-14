import { completedThrough, loadAccountHistory } from "../../account-history.js";
import { getHistory } from "../../market.js";
import { request } from "./api";
import type { Account, EquityPoint, Trade } from "./types";
import type { ValueAtClose } from "./relative-returns.js";

export interface HoldingQuantity {
  /** 持仓证券代码。 */ code: string;
  /** 期末持仓股数。 */ quantity: number;
}

interface DailyBar {
  /** 完整交易日。 */ date: string;
  /** 收盘价，元或指数点位。 */ close: number;
}
interface EquityHistory {
  /** 核验后的日末权益。 */ rows: EquityPoint[];
  /** 缺少完整估值的交易日。 */ missing: string[];
  /** 行情服务是否有失败。 */ failed: boolean;
}
const computeHistory = loadAccountHistory as unknown as (
  account: { initialCash: number; cash: number; trades: Trade[]; holdings: HoldingQuantity[] },
  loader: (code: string) => Promise<DailyBar[]>,
) => Promise<EquityHistory>;

export async function dailyHistory(code: string) {
  return (await request<{ bars: DailyBar[] }>("/api/history?code=" + encodeURIComponent(code))).bars;
}

export function getAccountEquity(account: Account, holdings: HoldingQuantity[]) {
  const {initialCash, cash, trades} = account.ledger;
  return computeHistory({ initialCash, cash, trades, holdings }, dailyHistory);
}

export async function stockReturns(code: string): Promise<ValueAtClose[]> {
  const result = await getHistory(code, "day") as { bars: DailyBar[] };
  const through = completedThrough();
  return result.bars.filter(bar => bar.date <= through).map(bar => ({ date: bar.date, value: bar.close }));
}
