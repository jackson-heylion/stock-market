package model

import "encoding/json"

type SinaRankingQuery struct {
	Page      int    // 页码，从 1 开始。
	Size      int    // 每页证券数量。
	Sort      string // 新浪榜单排序字段。
	Direction string // "0" 为降序，"1" 为升序。
	Node      string // 新浪市场或申万一级行业节点。
}

type SinaRankingRow struct {
	Symbol       string      `json:"symbol"`                  // 带交易所前缀的证券代码。
	Name         string      `json:"name"`                    // 证券简称。
	Trade        json.Number `json:"trade,omitempty"`         // 最新价，元。
	Settlement   json.Number `json:"settlement,omitempty"`    // 前收盘价，元。
	PriceChange  json.Number `json:"pricechange,omitempty"`   // 涨跌额，元。
	ChangePct    json.Number `json:"changepercent,omitempty"` // 涨跌幅，百分比。
	Open         json.Number `json:"open,omitempty"`          // 开盘价，元。
	High         json.Number `json:"high,omitempty"`          // 最高价，元。
	Low          json.Number `json:"low,omitempty"`           // 最低价，元。
	Volume       json.Number `json:"volume,omitempty"`        // 成交量，股。
	Amount       json.Number `json:"amount,omitempty"`        // 成交金额，元。
	PE           json.Number `json:"per,omitempty"`           // 市盈率。
	PB           json.Number `json:"pb,omitempty"`            // 市净率。
	MarketCap    json.Number `json:"mktcap,omitempty"`        // 总市值，万元。
	TurnoverRate json.Number `json:"turnoverratio,omitempty"` // 换手率，百分比。
}
