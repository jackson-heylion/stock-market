package model

const (
	ConditionPending   = "pending"
	ConditionFilled    = "filled"
	ConditionRejected  = "rejected"
	ConditionExpired   = "expired"
	ConditionCancelled = "cancelled"
)

type ConditionalOrderRequest struct {
	ID          string            `json:"id"`                    // 条件单编号，创建重试时保持不变。
	Code        string            `json:"code"`                  // 六位 A 股证券代码。
	Name        string            `json:"name"`                  // 创建时展示的证券简称。
	Side        string            `json:"side"`                  // BUY 买入、SELL 卖出。
	Comparison  string            `json:"comparison,omitempty"`  // 旧版单价条件，above 为大于等于，below 为小于等于。
	TargetPrice float64           `json:"targetPrice,omitempty"` // 旧版触发参考价，单位元。
	Trigger     *ConditionTrigger `json:"trigger,omitempty"`     // 新版条件组合，旧版价格单为空。
	Quantity    int64             `json:"quantity"`              // 计划交易股数。
	ValidUntil  string            `json:"validUntil"`            // 有效日期，北京时间该日 15:00 到期。
}

type ConditionTrigger struct {
	Match string          `json:"match"` // all 全部满足，any 任一满足。
	Rules []ConditionRule `json:"rules"` // 用户配置的条件，按录入顺序排列。
}

type ConditionRule struct {
	Metric     string  `json:"metric"`               // 报价、涨跌幅、量额、换手率、持仓收益、时间或跟踪位移。
	Comparison string  `json:"comparison,omitempty"` // 数值条件的方向或区间关系，时间与跟踪条件不填。
	Value      float64 `json:"value,omitempty"`      // 阈值或区间下限，按指标使用元、手、万元或百分比。
	Upper      float64 `json:"upper,omitempty"`      // 价格区间上限，单位元。
	At         string  `json:"at,omitempty"`         // 定时条件的北京时间，YYYY-MM-DDTHH:mm。
	Index      string  `json:"index,omitempty"`      // 指数涨跌幅条件采用的带交易所指数代码。
}

type ConditionObservation struct {
	Time    int64   `json:"time,omitempty"`    // 最近接受的报价时间，UTC 毫秒，0 表示尚未观察。
	Value   float64 `json:"value,omitempty"`   // 穿越条件的上次观察值或跟踪的最高、最低价。
	Matched bool    `json:"matched,omitempty"` // 本次报价是否达到穿越或跟踪条件。
}

type ConditionalOrder struct {
	ConditionalOrderRequest
	Status       string                 `json:"status"`                 // pending、filled、rejected、expired 或 cancelled。
	CreatedAt    int64                  `json:"createdAt"`              // 创建时间，UTC 毫秒。
	UpdatedAt    int64                  `json:"updatedAt"`              // 最后状态变更时间，UTC 毫秒。
	TriggerPrice float64                `json:"triggerPrice,omitempty"` // 触发报价，单位元，未触发时为空。
	TriggerTime  int64                  `json:"triggerTime,omitempty"`  // 触发时采用的报价时间，UTC 毫秒。
	TradeID      string                 `json:"tradeId,omitempty"`      // 成功后的成交编号。
	Reason       string                 `json:"reason,omitempty"`       // 触发失败、到期或账本替换的原因。
	Observations []ConditionObservation `json:"observations,omitempty"` // 以规则顺序记录穿越或跟踪状态，其他规则留空。
	Triggered    []int                  `json:"triggered,omitempty"`    // 此次满足的规则序号，从 1 开始。
}

type ConditionalPage struct {
	Items    []ConditionalOrder `json:"items"`    // 当前数据库分页内的条件单。
	Total    int64              `json:"total"`    // 对应状态的条件单总数。
	Page     int                `json:"page"`     // 页码，从 1 开始。
	PageSize int                `json:"pageSize"` // 每页记录数。
}

type ConditionalChange struct {
	Order   ConditionalOrder `json:"order"`   // 创建或撤销后条件单的状态。
	Account AccountDocument  `json:"account"` // 与本次写入一致的账本版本。
}

type ConditionalCheck struct {
	Account *AccountDocument   `json:"account,omitempty"` // 结束状态或成交变更后的账本，单纯更新跟踪进度时省略。
	Filled  []ConditionalOrder `json:"filled"`            // 本次核验产生模拟成交的条件单。
	Checked int                `json:"checked"`           // 取得有效报价并核验的条件单数量。
	Changed bool               `json:"changed"`           // 是否保存了执行结果或报价跟踪进度。
	Trading bool               `json:"trading"`           // 核验时是否处于连续交易时段。
}
