package model

// LegacyLedger 保持原版浏览器账本格式；具名索引用于兼容证券代码和模型编号。
type LegacyLedger struct {
	DatabasePositions []Position                  `json:"databasePositions,omitempty"` // 数据库分页投影，由服务按成交重建，不信任导入值。
	Version           int                         `json:"version"`                     // 账本格式版本，当前为 1。
	CreatedAt         string                      `json:"createdAt"`                   // 模拟账户创建时间。
	InitialCash       float64                     `json:"initialCash"`                 // 初始虚拟本金，单位元。
	Cash              float64                     `json:"cash"`                        // 当前可用虚拟资金，单位元。
	Watchlist         []string                    `json:"watchlist"`                   // 关注的证券代码。
	Prices            map[string]Price            `json:"prices"`                      // 按代码索引的参考报价，允许为空。
	Trades            []Trade                     `json:"trades"`                      // 按执行顺序保存的模拟成交。
	Securities        map[string]Security         `json:"securities,omitempty"`        // 已核验的新证券索引。
	Signals           map[string]map[string][]int `json:"signals"`                     // 原版证据索引：1 已确认、0 待核、-1 不符合。
}

type Position struct {
	Code      string  `json:"code"`      // 六位证券代码。
	Quantity  int64   `json:"quantity"`  // 未清仓股数。
	TotalCost float64 `json:"totalCost"` // 剩余含费用成本，元。
	Realized  float64 `json:"realized"`  // 已实现模拟盈亏，元。
}
type PositionPage struct {
	Items    []Position `json:"items"`    // 数据库过滤后的当前页持仓。
	Total    int64      `json:"total"`    // 未清仓证券总数。
	Page     int        `json:"page"`     // 从 1 开始的页码。
	PageSize int        `json:"pageSize"` // 每页条数。
}

type Security struct {
	Code       string   `json:"code"`                 // 六位 A 股证券代码。
	Name       string   `json:"name"`                 // 证券简称。
	Market     string   `json:"market"`               // 交易所，SH 或 SZ。
	Halted     bool     `json:"halted"`               // 是否在账本中标为停牌。
	AdmittedAt string   `json:"admittedAt,omitempty"` // 新证券身份核验时间。
	Models     []string `json:"models"`               // 关联研究模型编号。
	Tags       []string `json:"tags"`                 // 研究标签。
}

type Price struct {
	Price    float64 `json:"price"`              // 参考价格，单位元。
	Date     string  `json:"date"`               // 报价所属北京时间日期。
	Source   string  `json:"source"`             // 报价来源及人工维护标记。
	MarkedAt int64   `json:"markedAt,omitempty"` // 报价维护时间，UTC 毫秒。
}

type Trade struct {
	ID              string  `json:"id"`                        // 账本内唯一成交编号。
	Code            string  `json:"code"`                      // 六位证券代码。
	Name            string  `json:"name,omitempty"`            // 成交时证券简称，旧记录允许为空。
	Side            string  `json:"side"`                      // BUY 买入、SELL 卖出。
	Quantity        int64   `json:"quantity"`                  // 成交股数，单位股。
	Price           float64 `json:"price"`                     // 模拟成交价，单位元。
	Date            string  `json:"date"`                      // 北京时间成交日期。
	Gross           float64 `json:"gross"`                     // 不含费用成交金额，单位元。
	Fee             float64 `json:"fee"`                       // 模拟交易费用合计，单位元。
	Seed            bool    `json:"seed"`                      // 是否为历史初始建仓。
	Source          string  `json:"source,omitempty"`          // 成交参考来源。
	QuoteTime       string  `json:"quoteTime,omitempty"`       // 源端报价时间，旧记录允许为空。
	ExecutedAt      string  `json:"executedAt,omitempty"`      // 实际模拟执行时间，旧记录允许为空。
	StrategyVersion string  `json:"strategyVersion,omitempty"` // 触发成交的研究策略版本。
	Reason          string  `json:"reason,omitempty"`          // 模拟成交的研究理由。
	RequestID       string  `json:"requestId,omitempty"`       // 下单幂等标识，历史记录允许为空。
}

type AccountRow struct {
	ID                string `gorm:"primaryKey;size:32"`                           // 模拟账户标识。
	StateJSON         string `gorm:"column:state_json;not null"`                   // 原版兼容账本序列化文本，保留研究扩展字段。
	ConditionsJSON    string `gorm:"column:conditions_json;not null;default:'[]'"` // 模拟条件单及其执行结果，与成交一同更新。
	ConditionRevision int64  `gorm:"column:condition_revision;not null;default:0"` // 条件单版本，用于并发保存跟踪进度。
	Revision          int64  `gorm:"not null"`                                     // 乐观锁版本，每次写入递增。
	UpdatedAt         string `gorm:"not null"`                                     // 最后一次成功保存时间，UTC。
}

func (AccountRow) TableName() string { return "accounts" }

type AccountDocument struct {
	StateJSON string `json:"stateJson"` // 完整兼容账本文件内容。
	Revision  int64  `json:"revision"`  // 用于防止跨页面覆盖的版本。
	UpdatedAt string `json:"updatedAt"` // 最近数据库保存时间。
}

type TradePage struct {
	Items    []Trade `json:"items"`    // 当前数据库分页内的成交。
	Total    int64   `json:"total"`    // 满足方向过滤条件的成交总数。
	Page     int     `json:"page"`     // 页码，从 1 开始。
	PageSize int     `json:"pageSize"` // 每页记录数。
}

type SaveRequest struct {
	StateJSON string `json:"stateJson"`         // 待导入的完整账本文件。
	Revision  int64  `json:"revision"`          // 用户读取账本时的版本。
	Replace   bool   `json:"replace,omitempty"` // 确认导入或恢复初始账本时同时撤销待触发条件单。
}

type OrderRequest struct {
	RequestID    string  `json:"requestId"`    // 重试时保持不变的幂等标识。
	Code         string  `json:"code"`         // 六位证券代码。
	Side         string  `json:"side"`         // BUY 或 SELL。
	Quantity     int64   `json:"quantity"`     // 模拟股数，100 股整数倍。
	PreviewPrice float64 `json:"previewPrice"` // 用户确认时参考价，单位元。
}

type OrderResult struct {
	Account  AccountDocument `json:"account"`  // 成交后的账本和版本。
	Trade    Trade           `json:"trade"`    // 首次成交或重试命中的同一笔成交。
	Replayed bool            `json:"replayed"` // 是否返回已存在的幂等成交。
}

type Quote struct {
	Code         string   `json:"code"`                   // 证券代码或带交易所的指数代码。
	Name         string   `json:"name"`                   // 源端证券简称。
	Price        float64  `json:"price"`                  // 当前参考价，单位元。
	PrevClose    float64  `json:"prevClose"`              // 昨收价，单位元。
	Open         *float64 `json:"open,omitempty"`         // 当日开盘价，元。源端缺失时为空。
	High         *float64 `json:"high,omitempty"`         // 当日最高价，元。源端缺失时为空。
	Low          *float64 `json:"low,omitempty"`          // 当日最低价，元。源端缺失时为空。
	Volume       *float64 `json:"volume,omitempty"`       // 累计成交量，统一为手。源端缺失时为空。
	Turnover     *float64 `json:"turnover,omitempty"`     // 累计成交额，元。源端缺失时为空。
	TurnoverRate *float64 `json:"turnoverRate,omitempty"` // 换手率，百分比。源端缺失时为空。
	Pct          float64  `json:"pct"`                    // 相对昨收涨跌幅，单位百分比。
	Time         int64    `json:"time"`                   // 源端报价时间，UTC 毫秒。
	ReceivedAt   int64    `json:"receivedAt"`             // 服务器接收时间，UTC 毫秒。
	Source       string   `json:"source"`                 // 公开行情来源。
}

type QuoteBatch struct {
	Quotes     []Quote  `json:"quotes"`     // 有效报价；未返回的证券表示无有效数据。
	Errors     []string `json:"errors"`     // 上游请求错误。
	ReceivedAt int64    `json:"receivedAt"` // 本次请求完成时间，UTC 毫秒。
}

type APIError struct {
	Error string `json:"error"` /* 用户可读错误原因。 */
}
type Health struct {
	OK      bool   `json:"ok"`      // 数据库连接和迁移是否就绪。
	Runtime string `json:"runtime"` // Go 原生或 Go WebAssembly 运行方式。
	Storage string `json:"storage"` // SQLite 或 Cloudflare D1 (SQLite)。
}

type DailyBar struct {
	Date   string  `json:"date"`   // 完整交易日，YYYY-MM-DD。
	Open   float64 `json:"open"`   // 未复权开盘价，元。
	Close  float64 `json:"close"`  // 未复权收盘价，元。
	High   float64 `json:"high"`   // 未复权最高价，元。
	Low    float64 `json:"low"`    // 未复权最低价，元。
	Volume float64 `json:"volume"` // 源端成交量。
}
type HistoryBatch struct {
	Bars       []DailyBar `json:"bars"`       // 已通过有效性检查的未复权日线。
	Source     string     `json:"source"`     // 原始行情来源。
	Adjustment string     `json:"adjustment"` // 明确为未复权，适合历史资产估值。
}
