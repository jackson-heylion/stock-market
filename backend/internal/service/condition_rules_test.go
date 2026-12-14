package service

import (
	"context"
	"slices"
	"testing"
	"time"

	"github.com/jackson-heylion/stock-market/backend/internal/model"
)

// 行情按真实查询代码返回，便于检查是否为组合条件批量请求指数。
type conditionQuoteFeed map[string]model.Quote

func (feed conditionQuoteFeed) Quotes(_ context.Context, codes []string) (model.QuoteBatch, error) {
	var result model.QuoteBatch
	for _, code := range codes {
		if quote, ok := feed[code]; ok {
			result.Quotes = append(result.Quotes, quote)
		}
	}
	return result, nil
}

func richCondition(match string, rules ...model.ConditionRule) model.ConditionalOrderRequest {
	input := condition("expanded-order-001", "BUY", 0, 100)
	input.Comparison = ""
	input.Trigger = &model.ConditionTrigger{Match: match, Rules: rules}
	return input
}

func TestConditionalGroupWaitsForTimeVolumeAndFreshIndex(t *testing.T) {
	s := fixture(t)
	ctx := context.Background()
	now := s.now()
	s.now = func() time.Time { return now }
	stock := s.quotes.(fixedQuotes).quote
	volume := 12000.0
	stock.Volume = &volume
	feed := conditionQuoteFeed{stock.Code: stock}
	s.quotes = feed
	input := richCondition("all",
		model.ConditionRule{Metric: "time", At: "2026-11-20T10:01"},
		model.ConditionRule{Metric: "volume", Comparison: "above", Value: 10000},
		model.ConditionRule{Metric: "indexChange", Index: "sh000300", Comparison: "above", Value: 1},
	)
	first, err := s.CreateCondition(ctx, input)
	if err != nil {
		t.Fatal(err)
	}
	retry, err := s.CreateCondition(ctx, richCondition("all", input.Trigger.Rules...))
	if err != nil || retry.Order.CreatedAt != first.Order.CreatedAt {
		t.Fatalf("重复配置未命中同一条件单: %v", err)
	}
	index := model.Quote{Code: "sh000300", Name: "沪深300", Price: 4040, PrevClose: 4000, Source: "测试报价", Time: now.UnixMilli()}
	feed[index.Code] = index
	check, err := s.CheckConditions(ctx)
	if err != nil || check.Changed || check.Checked != 1 {
		t.Fatalf("到时前不应触发: %+v %v", check, err)
	}
	now = now.Add(time.Minute)
	stock.Time = now.UnixMilli()
	feed[stock.Code] = stock
	check, err = s.CheckConditions(ctx)
	if err != nil || check.Changed || check.Checked != 0 {
		t.Fatalf("沿用过期指数可能造成误触: %+v %v", check, err)
	}
	index.Time = now.UnixMilli()
	feed[index.Code] = index
	check, err = s.CheckConditions(ctx)
	if err != nil || len(check.Filled) != 1 || !slices.Equal(check.Filled[0].Triggered, []int{1, 2, 3}) {
		t.Fatalf("组合条件未按预期成交: %+v %v", check, err)
	}
}

func TestConditionalCrossingRecordsFreshSideWithoutChangingLedgerVersion(t *testing.T) {
	s := fixture(t)
	ctx := context.Background()
	base, err := s.Get(ctx)
	if err != nil {
		t.Fatal(err)
	}
	now := s.now()
	s.now = func() time.Time { return now }
	input := richCondition("all", model.ConditionRule{Metric: "price", Comparison: "crossUp", Value: 17})
	if _, err := s.CreateCondition(ctx, input); err != nil {
		t.Fatal(err)
	}
	quote := s.quotes.(fixedQuotes).quote
	for i, price := range []float64{17.33, 16.98, 17.00} {
		now = now.Add(time.Second)
		quote.Price, quote.Time = price, now.UnixMilli()
		s.quotes = fixedQuotes{quote}
		check, err := s.CheckConditions(ctx)
		if err != nil || !check.Changed {
			t.Fatalf("第 %d 次观察未保存: %+v %v", i+1, check, err)
		}
		if i < 2 && (len(check.Filled) != 0 || check.Account != nil) {
			t.Fatal("首次在阈值上方或向下移动时不应成交")
		}
		if i == 2 && (len(check.Filled) != 1 || check.Account.Revision != base.Revision+1) {
			t.Fatal("真实向上穿越应成交，观察进度不应占用账本版本")
		}
	}
}

func TestTrailingOrdersKeepExtremeAndUseOneFill(t *testing.T) {
	for _, tc := range []struct {
		side, metric string
		value, limit float64
		quotes       []float64
	}{
		{side: "SELL", metric: "trailPercent", value: 3, limit: 18, quotes: []float64{17.5, 18, 17.5, 17.46}},
		{side: "BUY", metric: "trailAmount", value: 0.25, limit: 16.70, quotes: []float64{17.33, 16.70, 16.90, 16.95}},
	} {
		t.Run(tc.side, func(t *testing.T) {
			s := fixture(t)
			ctx := context.Background()
			now := s.now()
			s.now = func() time.Time { return now }
			input := richCondition("all", model.ConditionRule{Metric: tc.metric, Value: tc.value})
			input.Side = tc.side
			if _, err := s.CreateCondition(ctx, input); err != nil {
				t.Fatal(err)
			}
			quote := s.quotes.(fixedQuotes).quote
			for i, price := range tc.quotes {
				now = now.Add(time.Second)
				quote.Price, quote.Time = price, now.UnixMilli()
				s.quotes = fixedQuotes{quote}
				result, err := s.CheckConditions(ctx)
				want := 0
				if i == len(tc.quotes)-1 {
					want = 1
				}
				if err != nil || len(result.Filled) != want {
					t.Fatalf("第 %d 次跟踪触发不符: %+v %v", i+1, result, err)
				}
				if len(result.Filled) == 1 && result.Filled[0].Observations[0].Value != tc.limit {
					t.Fatal("跟踪成交未保持已观察的最高或最低价")
				}
			}
			repeated, err := s.CheckConditions(ctx)
			if err != nil || len(repeated.Filled) != 0 {
				t.Fatal("跟踪条件单重复成交")
			}
		})
	}
}

func TestConditionalHoldingStopAndTakeProfitShareOneSell(t *testing.T) {
	s := fixture(t)
	ctx := context.Background()
	input := richCondition("any", model.ConditionRule{Metric: "holdingReturn", Comparison: "above", Value: 5},
		model.ConditionRule{Metric: "holdingReturn", Comparison: "below", Value: -5})
	input.Side = "SELL"
	created, err := s.CreateCondition(ctx, input)
	if err != nil {
		t.Fatal(err)
	}
	ledger, err := s.Parse(created.Account.StateJSON)
	if err != nil {
		t.Fatal(err)
	}
	position := positionsByCode(ledger)[input.Code]
	avg := position.TotalCost / float64(position.Quantity)
	quote := s.quotes.(fixedQuotes).quote
	quote.Price, quote.PrevClose = Round(avg*0.935), Round(avg*0.935)
	s.quotes = fixedQuotes{quote}
	checked, err := s.CheckConditions(ctx)
	if err != nil || len(checked.Filled) != 1 || !slices.Equal(checked.Filled[0].Triggered, []int{2}) {
		t.Fatalf("持仓止损未触发一次卖出: %+v %v", checked, err)
	}
	quote.Price, quote.PrevClose = Round(avg*1.1), Round(avg*1.1)
	s.quotes = fixedQuotes{quote}
	checked, err = s.CheckConditions(ctx)
	if err != nil || len(checked.Filled) != 0 {
		t.Fatal("已触发的止盈止损单仍执行了另一侧")
	}
}
