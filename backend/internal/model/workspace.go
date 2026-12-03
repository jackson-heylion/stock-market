package model

type ResearchSymbol struct {
	Code string `json:"code"` // 六位沪深 A 股证券代码。
	Name string `json:"name"` // 证券简称，或者尚未取得名称时的代码。
}

type WatchList struct {
	ID      string           `json:"id"`      // 自选分组标识。
	Name    string           `json:"name"`    // 用户填写的分组名称。
	Symbols []ResearchSymbol `json:"symbols"` // 用户排列的自选证券。
}

type AlertTrigger struct {
	Price  float64 `json:"price"`  // 触发时的源端参考价，元。
	Time   int64   `json:"time"`   // 引发行情的源端时间，UTC 毫秒。
	Source string  `json:"source"` // 核验该参考价的公开行情来源。
}

type PriceAlert struct {
	ID        string         `json:"id"`                // 到价规则标识。
	Symbol    ResearchSymbol `json:"symbol"`            // 被观察的证券。
	Direction string         `json:"direction"`         // above 达到或高于，below 达到或低于。
	Target    float64        `json:"target"`            // 触发阈值，元。
	CreatedAt int64          `json:"createdAt"`         // 服务端建立规则的时间，UTC 毫秒。
	Trigger   *AlertTrigger  `json:"trigger,omitempty"` // 已核验的首次符合阈值记录。
	Seen      bool           `json:"seen"`              // 用户是否已查看本次触发记录。
}

type TradeReview struct {
	Key  string   `json:"key"`  // 由成交编号、证券和成交事实定位的笔记键。
	Text string   `json:"text"` // 用户的复盘笔记。
	Tags []string `json:"tags"` // 用户给本笔成交填写的标签。
}

type WorkspaceProfile struct {
	Lists   []WatchList   `json:"lists"`   // 保存的自选分组。
	Alerts  []PriceAlert  `json:"alerts"`  // 到价规则与最近一次触发结果。
	Reviews []TradeReview `json:"reviews"` // 与模拟成交关联的笔记。
}

type WorkspaceDocument struct {
	Profile  WorkspaceProfile `json:"profile"`  // 用户的研究资料。
	Revision int64            `json:"revision"` // 防止跨页面覆盖的版本。
}

type WorkspaceRow struct {
	ID          string `gorm:"primaryKey"`                   // 当前私有站点的研究资料标识。
	ProfileJSON string `gorm:"column:profile_json;not null"` // 自选、到价规则和笔记的兼容序列化。
	Revision    int64  `gorm:"not null"`                     // 乐观锁版本。
}

func (WorkspaceRow) TableName() string { return "workspace_profiles" }
