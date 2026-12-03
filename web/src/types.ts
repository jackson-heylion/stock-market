export interface Price {
  /** 参考价格，单位元。 */ price: number;
  /** 北京时间报价日期。 */ date: string;
  /** 来源及人工维护标记。 */ source: string;
  /** 维护时间，UTC 毫秒，历史快照可为空。 */ markedAt?: number;
}
export interface Security {
  /** 六位证券代码。 */ code: string;
  /** 证券简称。 */ name: string;
  /** 交易所。 */ market: string;
  /** 账本停牌标记。 */ halted: boolean;
  /** 可选研究标签。 */ tags?: string[];
}
export interface Trade {
  /** 唯一成交编号。 */ id: string;
  /** 六位证券代码。 */ code: string;
  /** 旧成交允许缺省的证券简称。 */ name?: string;
  /** BUY 买入，SELL 卖出。 */ side: "BUY" | "SELL";
  /** 股数。 */ quantity: number;
  /** 成交价，元。 */ price: number;
  /** 北京时间日期。 */ date: string;
  /** 含税费前金额，元。 */ gross: number;
  /** 模拟费用，元。 */ fee: number;
  /** 历史初始建仓标记。 */ seed: boolean;
  /** 真实模拟执行时间，可为空。 */ executedAt?: string;
  /** 行情参考来源。 */ source?: string;
  /** 行情源端时间，可为空。 */ quoteTime?: string;
  /** 触发成交的策略版本，手动成交允许为空。 */ strategyVersion?: string;
  /** 账本保留的模拟成交理由。 */ reason?: string;
}
export interface Ledger {
  /** 原版账本格式。 */ version: number;
  /** 开户时间。 */ createdAt: string;
  /** 初始本金，元。 */ initialCash: number;
  /** 可用资金，元。 */ cash: number;
  /** 按执行顺序排列的成交。 */ trades: Trade[];
  /** 证券代码关注索引。 */ watchlist: string[];
  /** 原版证券代码报价索引。 */ prices: Record<string, Price>;
  /** 已登记的新证券索引。 */ securities?: Record<string, Security>;
  /** 原版模型证据索引。 */ signals: Record<string, Record<string, number[]>>;
}
export interface AccountDocument {
  /** 原版兼容账本 JSON 文本。 */ stateJson: string;
  /** 乐观锁版本。 */ revision: number;
  /** UTC 保存时间。 */ updatedAt: string;
}
export interface Account extends AccountDocument {
  /** 已通过原版规则校验的业务账本。 */ ledger: Ledger;
}
export interface Quote {
  /** 证券或指数代码。 */ code: string;
  /** 源端证券简称。 */ name: string;
  /** 参考报价，元。 */ price: number;
  /** 昨收价，元。 */ prevClose: number;
  /** 当日涨跌幅，百分比。 */ pct: number;
  /** 源端时间，UTC 毫秒。 */ time: number;
  /** 服务器收到报价时间，UTC 毫秒。 */ receivedAt: number;
  /** 行情提供者。 */ source: string;
}
export interface QuoteBatch {
  /** 本次有效报价。 */ quotes: Quote[];
  /** 上游错误。 */ errors: string[];
  /** 请求完成时间，UTC 毫秒。 */ receivedAt: number;
}
export interface TradePage {
  /** 数据库当前页成交。 */ items: Trade[];
  /** 过滤后的总条数。 */ total: number;
  /** 从 1 开始的页码。 */ page: number;
  /** 每页条数。 */ pageSize: number;
}
export interface Health {
  /** 数据库就绪状态。 */ ok: boolean;
  /** 服务运行方式。 */ runtime: string;
  /** 实际存储类型。 */ storage: string;
}
export interface EquityPoint {
  /** 已完成交易日。 */ date: string;
  /** 当日账户资产，元。 */ total: number;
  /** 当日可用现金，元。 */ cash: number;
}
