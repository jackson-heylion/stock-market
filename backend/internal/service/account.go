package service

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/jackson-heylion/stock-market/backend/internal/model"
	"github.com/jackson-heylion/stock-market/backend/internal/repository"
	"github.com/tidwall/sjson"
	"math"
	"regexp"
	"sort"
	"strings"
	"time"
)

//go:embed seed.json
var seed string

//go:embed securities.json
var securityJSON string

var ErrConflict = errors.New("账本已被其他页面更新，请刷新后重试")
var symbol = regexp.MustCompile(`^(60|68|00|30)\d{4}$`)
var requestID = regexp.MustCompile(`^[a-zA-Z0-9-]{16,64}$`)
var shanghai = time.FixedZone("Asia/Shanghai", 8*60*60)

type QuoteProvider interface {
	Quotes(context.Context, []string) (model.QuoteBatch, error)
}
type AccountService struct {
	repo       *repository.AccountRepository
	quotes     QuoteProvider
	now        func() time.Time
	securities []model.Security
}

func New(repo *repository.AccountRepository, quotes QuoteProvider) *AccountService {
	var securities []model.Security
	if err := json.Unmarshal([]byte(securityJSON), &securities); err != nil {
		panic(err)
	}
	return &AccountService{repo: repo, quotes: quotes, now: time.Now, securities: securities}
}
func (s *AccountService) Get(ctx context.Context) (model.AccountDocument, error) {
	doc, err := s.repo.Get(ctx, seed)
	if err != nil {
		return doc, err
	}
	ledger, err := s.Parse(doc.StateJSON)
	if err != nil {
		return doc, err
	}
	prepared, err := projectPositions(doc.StateJSON, ledger)
	if err != nil {
		return doc, err
	}
	if prepared == doc.StateJSON {
		return doc, nil
	}
	if _, err = s.repo.Save(ctx, prepared, doc.Revision); err != nil {
		return doc, err
	}
	return s.repo.Get(ctx, seed)
}
func (s *AccountService) Positions(ctx context.Context, page, size int) (model.PositionPage, error) {
	if _, err := s.Get(ctx); err != nil {
		return model.PositionPage{}, err
	}
	return s.repo.Positions(ctx, page, size)
}
func projectPositions(serialized string, ledger model.LegacyLedger) (string, error) {
	index := map[string]model.Position{}
	for _, t := range ledger.Trades {
		p := index[t.Code]
		p.Code = t.Code
		if t.Side == "BUY" {
			p.Quantity += t.Quantity
			p.TotalCost = Round(p.TotalCost + t.Gross + t.Fee)
		} else {
			avg := p.TotalCost / float64(p.Quantity)
			p.Quantity -= t.Quantity
			p.TotalCost = Round(math.Max(0, p.TotalCost-avg*float64(t.Quantity)))
			p.Realized = Round(p.Realized + t.Gross - t.Fee - avg*float64(t.Quantity))
		}
		index[t.Code] = p
	}
	rows := []model.Position{}
	for _, p := range index {
		if p.Quantity > 0 {
			rows = append(rows, p)
		}
	}
	sort.Slice(rows, func(i, j int) bool { return rows[i].Code < rows[j].Code })
	encoded, err := json.Marshal(rows)
	if err != nil {
		return "", err
	}
	return sjson.SetRaw(serialized, "databasePositions", string(encoded))
}
func (s *AccountService) Trades(ctx context.Context, page, size int, side string) (model.TradePage, error) {
	if _, err := s.Get(ctx); err != nil {
		return model.TradePage{}, err
	}
	return s.repo.Trades(ctx, page, size, side)
}
func Round(n float64) float64 { return math.Round((n+1e-10)*100) / 100 }
func Fees(side string, gross float64) float64 {
	stamp := 0.0
	if side == "SELL" {
		stamp = Round(gross * .0005)
	}
	return Round(Round(math.Max(5, gross*.00025)) + Round(gross*.00001) + stamp)
}
func validPrice(n float64) bool { return !math.IsNaN(n) && !math.IsInf(n, 0) && n > 0 && n <= 1000000 }
func validDate(value string) bool {
	date, err := time.Parse("2006-01-02", value)
	return err == nil && date.Format("2006-01-02") == value
}
func (s *AccountService) security(ledger model.LegacyLedger, code string) (model.Security, bool) {
	for _, stock := range s.securities {
		if stock.Code == code {
			return stock, true
		}
	}
	stock, ok := ledger.Securities[code]
	return stock, ok
}

// Parse 在序列化边界检查兼容格式，业务层只使用具名字段；原文仅用于无损保存研究扩展。
func (s *AccountService) Parse(serialized string) (model.LegacyLedger, error) {
	var ledger model.LegacyLedger
	if len(serialized) > 2*1024*1024 || json.Unmarshal([]byte(serialized), &ledger) != nil {
		return ledger, errors.New("账本文件不是有效 JSON，或超过 2 MB")
	}
	if ledger.Version != 1 || ledger.InitialCash != 1000000 || !validDate(strings.Split(ledger.CreatedAt, "T")[0]) || ledger.Trades == nil || len(ledger.Trades) > 20000 || ledger.Watchlist == nil || ledger.Prices == nil || ledger.Signals == nil {
		return ledger, errors.New("账本版本、本金或必要字段不符合原版格式")
	}
	for code, stock := range ledger.Securities {
		market := "SZ"
		if strings.HasPrefix(code, "6") {
			market = "SH"
		}
		if !symbol.MatchString(code) || stock.Code != code || stock.Market != market || stock.Halted || strings.TrimSpace(stock.Name) == "" || len([]rune(stock.Name)) > 40 || strings.ContainsAny(stock.Name, "<>\x00\n\r") || stock.AdmittedAt == "" {
			return ledger, errors.New("新证券身份信息无效")
		}
		for _, known := range s.securities {
			if known.Code == code {
				return ledger, errors.New("新证券不能覆盖初始证券")
			}
		}
	}
	for _, code := range ledger.Watchlist {
		if _, ok := s.security(ledger, code); !ok {
			return ledger, errors.New("关注列表包含未知证券")
		}
	}
	for code, p := range ledger.Prices {
		if _, ok := s.security(ledger, code); !ok || !validPrice(p.Price) || !validDate(p.Date) {
			return ledger, errors.New("参考报价无效")
		}
	}
	for code, models := range ledger.Signals {
		if _, ok := s.security(ledger, code); !ok {
			return ledger, errors.New("证据包含未知证券")
		}
		for id, flags := range models {
			if !regexp.MustCompile(`^M[1-5]$`).MatchString(id) || len(flags) != 4 {
				return ledger, errors.New("模型证据格式无效")
			}
			for _, flag := range flags {
				if flag < -1 || flag > 1 {
					return ledger, errors.New("证据状态无效")
				}
			}
		}
	}
	cash := ledger.InitialCash
	quantities := map[string]int64{}
	seen := map[string]bool{}
	eligible := map[string]map[string]int64{}
	for _, t := range ledger.Trades {
		stock, ok := s.security(ledger, t.Code)
		if !ok || stock.Halted || t.ID == "" || seen[t.ID] || !validDate(t.Date) || !validPrice(t.Price) || t.Quantity <= 0 || t.Quantity > 1000000000 || t.Quantity%100 != 0 || (t.Side != "BUY" && t.Side != "SELL") {
			return ledger, errors.New("成交记录包含无效证券、日期、方向或数量")
		}
		seen[t.ID] = true
		gross := Round(float64(t.Quantity) * t.Price)
		fee := Fees(t.Side, gross)
		if math.Abs(gross-t.Gross) > .011 || math.Abs(fee-t.Fee) > .011 {
			return ledger, errors.New("成交金额或费用与模拟规则不一致")
		}
		if eligible[t.Code] == nil {
			eligible[t.Code] = map[string]int64{}
		}
		if t.Side == "BUY" {
			if !t.Seed && strings.HasPrefix(t.Code, "688") && t.Quantity < 200 {
				return ledger, errors.New("科创板买入至少 200 股")
			}
			cash = Round(cash - gross - fee)
			quantities[t.Code] += t.Quantity
			eligible[t.Code][t.Date] += t.Quantity
		} else {
			available := int64(0)
			for date, quantity := range eligible[t.Code] {
				if date < t.Date {
					available += quantity
				}
			}
			if quantities[t.Code] < t.Quantity || available < t.Quantity {
				return ledger, errors.New("卖出超出持仓或 T+1 可卖数量")
			}
			// 已卖股数记在最早日期，避免当日新仓冻结旧仓。
			eligible[t.Code]["0000-00-00"] -= t.Quantity
			quantities[t.Code] -= t.Quantity
			cash = Round(cash + gross - fee)
		}
		if cash < 0 {
			return ledger, errors.New("成交后可用资金不足")
		}
	}
	if math.Abs(cash-ledger.Cash) > .011 || ledger.Cash < 0 {
		return ledger, errors.New("账本现金与逐笔成交重放不一致")
	}
	return ledger, nil
}
func (s *AccountService) Save(ctx context.Context, input model.SaveRequest) (model.AccountDocument, error) {
	ledger, err := s.Parse(input.StateJSON)
	if err != nil {
		return model.AccountDocument{}, err
	}
	prepared, err := projectPositions(input.StateJSON, ledger)
	if err != nil {
		return model.AccountDocument{}, err
	}
	if input.Replace {
		doc, orders, err := s.repo.GetWithConditions(ctx, seed)
		if err != nil {
			return model.AccountDocument{}, err
		}
		if input.Revision != doc.Revision {
			return model.AccountDocument{}, ErrConflict
		}
		for i := range orders {
			if orders[i].Status == model.ConditionPending {
				orders[i].Status = model.ConditionCancelled
				orders[i].UpdatedAt = s.now().UnixMilli()
				orders[i].Reason = "账本已替换"
			}
		}
		doc.StateJSON = prepared
		return s.saveConditions(ctx, doc, orders)
	}
	ok, err := s.repo.Save(ctx, prepared, input.Revision)
	if err != nil {
		return model.AccountDocument{}, err
	}
	if !ok {
		return model.AccountDocument{}, ErrConflict
	}
	return s.Get(ctx)
}
func isOpen(now time.Time) bool {
	t := now.In(shanghai)
	if t.Weekday() == time.Saturday || t.Weekday() == time.Sunday {
		return false
	}
	minute := t.Hour()*60 + t.Minute()
	return minute >= 570 && minute < 690 || minute >= 780 && minute < 897
}
func (s *AccountService) Order(ctx context.Context, input model.OrderRequest) (model.OrderResult, error) {
	if !requestID.MatchString(input.RequestID) || !symbol.MatchString(input.Code) || (input.Side != "BUY" && input.Side != "SELL") || input.Quantity <= 0 || input.Quantity%100 != 0 || !validPrice(input.PreviewPrice) {
		return model.OrderResult{}, errors.New("请检查证券、方向、数量和参考价")
	}
	for attempt := 0; attempt < 3; attempt++ {
		doc, err := s.Get(ctx)
		if err != nil {
			return model.OrderResult{}, err
		}
		ledger, err := s.Parse(doc.StateJSON)
		if err != nil {
			return model.OrderResult{}, err
		}
		for _, t := range ledger.Trades {
			if t.RequestID == input.RequestID {
				if t.Code != input.Code || t.Side != input.Side || t.Quantity != input.Quantity {
					return model.OrderResult{}, errors.New("幂等编号已用于不同的订单")
				}
				return model.OrderResult{Account: doc, Trade: t, Replayed: true}, nil
			}
		}
		now := s.now()
		if !isOpen(now) {
			return model.OrderResult{}, errors.New("非连续交易时段，仅可查看参考行情")
		}
		batch, err := s.quotes.Quotes(ctx, []string{input.Code})
		if err != nil {
			return model.OrderResult{}, errors.New("行情核验失败，请稍后重试")
		}
		var q model.Quote
		for _, quote := range batch.Quotes {
			if quote.Code == input.Code {
				q = quote
			}
		}
		current := s.now()
		if !freshOrderQuote(q, current) {
			return model.OrderResult{}, errors.New("未取得 15 秒内有效报价，请刷新后重新确认")
		}
		serialized, trade, err := s.simulateOrder(doc.StateJSON, ledger, input, q, current, "手动报价模拟")
		if err != nil {
			return model.OrderResult{}, err
		}
		ok, err := s.repo.Save(ctx, serialized, doc.Revision)
		if err != nil {
			return model.OrderResult{}, err
		}
		if !ok {
			continue
		}
		saved, err := s.Get(ctx)
		return model.OrderResult{Account: saved, Trade: trade}, err
	}
	return model.OrderResult{}, ErrConflict
}
func freshOrderQuote(q model.Quote, current time.Time) bool {
	age := current.UnixMilli() - q.Time
	today := current.In(shanghai).Format("2006-01-02")
	return isOpen(current) && age >= 0 && age <= 15000 && validPrice(q.Price) && validPrice(q.PrevClose) &&
		time.UnixMilli(q.Time).In(shanghai).Format("2006-01-02") == today && q.Source != "" && q.Name != ""
}

func (s *AccountService) simulateOrder(serialized string, ledger model.LegacyLedger, input model.OrderRequest, q model.Quote, current time.Time, source string) (string, model.Trade, error) {
	today := current.In(shanghai).Format("2006-01-02")
	upper := strings.ToUpper(q.Name)
	if strings.Contains(upper, "ST") || strings.Contains(q.Name, "退") || strings.HasPrefix(upper, "N") || strings.HasPrefix(upper, "C") {
		return "", model.Trade{}, errors.New("暂不支持 ST、退市及上市初期证券")
	}
	stock, known := s.security(ledger, input.Code)
	if known && (stock.Halted || stock.Name != q.Name) {
		return "", model.Trade{}, errors.New("证券身份变化或账本标记停牌，请核验")
	}
	limit := .10
	if strings.HasPrefix(input.Code, "30") || strings.HasPrefix(input.Code, "68") {
		limit = .20
	}
	if q.Price >= Round(q.PrevClose*(1+limit))-.01 || q.Price <= Round(q.PrevClose*(1-limit))+.01 {
		return "", model.Trade{}, errors.New("接近涨跌停，无法核验可成交性")
	}
	if math.Abs(q.Price/input.PreviewPrice-1) > .005 {
		return "", model.Trade{}, errors.New("报价较预览变动超过 0.5%，请重新确认")
	}
	if !known {
		if input.Side != "BUY" {
			return "", model.Trade{}, errors.New("未持有该证券，不可卖出")
		}
		market := "SZ"
		if strings.HasPrefix(input.Code, "6") {
			market = "SH"
		}
		stock = model.Security{Code: input.Code, Name: q.Name, Market: market, AdmittedAt: current.Format(time.RFC3339), Models: []string{}, Tags: []string{}}
		if ledger.Securities == nil {
			ledger.Securities = map[string]model.Security{}
		}
		ledger.Securities[input.Code] = stock
	}
	trade := model.Trade{ID: "O" + input.RequestID, RequestID: input.RequestID, Code: input.Code, Name: q.Name, Side: input.Side, Quantity: input.Quantity, Price: Round(q.Price), Date: today, Gross: Round(q.Price * float64(input.Quantity)), Source: q.Source + " · " + source, QuoteTime: time.UnixMilli(q.Time).Format(time.RFC3339), ExecutedAt: current.Format(time.RFC3339)}
	trade.Fee = Fees(trade.Side, trade.Gross)
	ledger.Trades = append(ledger.Trades, trade)
	ledger.Cash = Round(ledger.Cash - trade.Gross - trade.Fee)
	if input.Side == "SELL" {
		ledger.Cash = Round(ledger.Cash + 2*trade.Gross)
	}
	// 只替换明确的账本字段，原版的策略计划、执行档案等扩展保持原样。
	var err error
	for _, change := range []struct {
		path  string
		value string
	}{{"trades", mustJSON(ledger.Trades)}, {"cash", mustJSON(ledger.Cash)}, {"securities", mustJSON(ledger.Securities)}} {
		serialized, err = sjson.SetRaw(serialized, change.path, change.value)
		if err != nil {
			return "", model.Trade{}, err
		}
	}
	price := model.Price{Price: trade.Price, Date: today, Source: q.Source, MarkedAt: q.Time}
	serialized, err = sjson.SetRaw(serialized, "prices."+input.Code, mustJSON(price))
	if err != nil {
		return "", model.Trade{}, err
	}
	if _, err = s.Parse(serialized); err != nil {
		return "", model.Trade{}, err
	}
	serialized, err = projectPositions(serialized, ledger)
	if err != nil {
		return "", model.Trade{}, err
	}
	return serialized, trade, nil
}

func mustJSON[T model.Trade | []model.Trade | float64 | map[string]model.Security | model.Price](value T) string {
	b, err := json.Marshal(value)
	if err != nil {
		panic(fmt.Sprintf("invalid internal value: %v", err))
	}
	return string(b)
}
