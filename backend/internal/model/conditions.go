package model

const (
	ConditionPending   = "pending"
	ConditionFilled    = "filled"
	ConditionRejected  = "rejected"
	ConditionExpired   = "expired"
	ConditionCancelled = "cancelled"
)

type ConditionalOrderRequest struct {
	ID          string  `json:"id"`          // 条件单编号，创建重试时保持不变。
	Code        string  `json:"code"`        // 六位 A 股证券代码。
	Name        string  `json:"name"`        // 创建时展示的证券简称。
	Side        string  `json:"side"`        // BUY 买入、SELL 卖出。
	Comparison  string  `json:"comparison"`  // above 为大于等于，below 为小于等于。
	TargetPrice float64 `json:"targetPrice"` // 触发参考价，单位元。
	Quantity    int64   `json:"quantity"`    // 计划交易股数。
	ValidUntil  string  `json:"validUntil"`  // 有效日期，北京时间该日 15:00 到期。
}

type ConditionalOrder struct {
	ConditionalOrderRequest
	Status       string  `json:"status"`                 // pending、filled、rejected、expired 或 cancelled。
	CreatedAt    int64   `json:"createdAt"`              // 创建时间，UTC 毫秒。
	UpdatedAt    int64   `json:"updatedAt"`              // 最后状态变更时间，UTC 毫秒。
	TriggerPrice float64 `json:"triggerPrice,omitempty"` // 触发报价，单位元，未触发时为空。
	TriggerTime  int64   `json:"triggerTime,omitempty"`  // 触发时采用的报价时间，UTC 毫秒。
	TradeID      string  `json:"tradeId,omitempty"`      // 成功后的成交编号。
	Reason       string  `json:"reason,omitempty"`       // 触发失败、到期或账本替换的原因。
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
	Account *AccountDocument   `json:"account,omitempty"` // 状态或账本变化后的版本，无写入时省略。
	Filled  []ConditionalOrder `json:"filled"`            // 本次核验产生模拟成交的条件单。
	Checked int                `json:"checked"`           // 取得有效报价并核验的条件单数量。
	Trading bool               `json:"trading"`           // 核验时是否处于连续交易时段。
}
