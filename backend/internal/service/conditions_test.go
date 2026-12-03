package service

import (
	"context"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackson-heylion/stock-market/backend/internal/model"
)

func condition(id, side string, target float64, qty int64) model.ConditionalOrderRequest {
	return model.ConditionalOrderRequest{
		ID: id, Code: "601133", Name: "柏诚股份", Side: side, Comparison: "above",
		TargetPrice: target, Quantity: qty, ValidUntil: "2026-11-20",
	}
}

func TestConditionalOrderFreshTriggerAndConcurrentCheck(t *testing.T) {
	s := fixture(t)
	ctx := context.Background()
	now := s.now()
	s.now = func() time.Time { return now }
	input := condition("conditional-buy-01", "BUY", 17.50, 100)
	first, err := s.CreateCondition(ctx, input)
	if err != nil || first.Order.Status != model.ConditionPending {
		t.Fatalf("创建条件单失败: %+v %v", first.Order, err)
	}
	second, err := s.CreateCondition(ctx, input)
	if err != nil || second.Account.Revision != first.Account.Revision {
		t.Fatalf("重复创建未命中同一条件单: %v", err)
	}
	result, err := s.CheckConditions(ctx)
	if err != nil || result.Checked != 1 || result.Account != nil {
		t.Fatalf("未到目标价不应成交: %+v %v", result, err)
	}
	q := s.quotes.(fixedQuotes)
	q.quote.Price = 17.50
	q.quote.Time = now.Add(-time.Second).UnixMilli()
	s.quotes = q
	result, err = s.CheckConditions(ctx)
	if err != nil || result.Checked != 0 || result.Account != nil {
		t.Fatalf("建单前的报价不应触发: %+v %v", result, err)
	}
	q.quote.Time = now.UnixMilli()
	s.quotes = q
	now = now.Add(16 * time.Second)
	result, err = s.CheckConditions(ctx)
	if err != nil || result.Checked != 0 || result.Account != nil {
		t.Fatalf("过期的报价不应触发: %+v %v", result, err)
	}
	q.quote.Time = now.UnixMilli()
	s.quotes = q
	var workers sync.WaitGroup
	for i := 0; i < 2; i++ {
		workers.Add(1)
		go func() {
			defer workers.Done()
			if _, err := s.CheckConditions(ctx); err != nil {
				t.Error(err)
			}
		}()
	}
	workers.Wait()
	ended, err := s.Conditions(ctx, 1, false)
	if err != nil || ended.Total != 1 || len(ended.Items) != 1 || ended.Items[0].Status != model.ConditionFilled {
		t.Fatalf("成交状态未保存: %+v %v", ended, err)
	}
	doc, err := s.Get(ctx)
	if err != nil {
		t.Fatal(err)
	}
	before, _ := s.Parse(first.Account.StateJSON)
	after, _ := s.Parse(doc.StateJSON)
	trade := after.Trades[len(after.Trades)-1]
	if len(after.Trades) != len(before.Trades)+1 || trade.ID != ended.Items[0].TradeID || trade.Price != 17.50 ||
		doc.Revision != first.Account.Revision+1 || after.Cash != Round(before.Cash-trade.Gross-trade.Fee) {
		t.Fatal("条件单状态、成交和扣款未保持同一版本")
	}
}

func TestConditionalOrderUsesAccountLimits(t *testing.T) {
	s := fixture(t)
	ctx := context.Background()
	if _, err := s.Order(ctx, order("conditional-base-buy", "BUY", 100)); err != nil {
		t.Fatal(err)
	}
	sell := condition("conditional-sell-01", "SELL", 17.33, 5800)
	sell.Comparison = "below"
	if _, err := s.CreateCondition(ctx, sell); err != nil {
		t.Fatal(err)
	}
	created, err := s.CreateCondition(ctx, condition("conditional-cash-01", "BUY", 17.33, 1000000))
	if err != nil {
		t.Fatal(err)
	}
	result, err := s.CheckConditions(ctx)
	if err != nil || result.Account == nil || result.Account.StateJSON != created.Account.StateJSON || len(result.Filled) != 0 {
		t.Fatalf("拒绝的条件单不应修改账本: %+v %v", result, err)
	}
	ended, err := s.Conditions(ctx, 1, false)
	if err != nil || len(ended.Items) != 2 || ended.Items[0].Status != model.ConditionRejected ||
		ended.Items[1].Status != model.ConditionRejected || !strings.Contains(ended.Items[0].Reason, "资金") ||
		!strings.Contains(ended.Items[1].Reason, "T+1") {
		t.Fatalf("资金和 T+1 拒绝原因未保存: %+v %v", ended, err)
	}
}

func TestConditionalOrderCancelExpiryAndReplacement(t *testing.T) {
	s := fixture(t)
	ctx := context.Background()
	for _, id := range []string{"conditional-cancel-01", "conditional-expire-01", "conditional-import-01"} {
		input := condition(id, "BUY", 17, 100)
		if id == "conditional-import-01" {
			input.ValidUntil = "2026-11-23"
		}
		if _, err := s.CreateCondition(ctx, input); err != nil {
			t.Fatal(err)
		}
	}
	for i := 0; i < 2; i++ {
		cancelled, err := s.CancelCondition(ctx, "conditional-cancel-01")
		if err != nil || cancelled.Order.Status != model.ConditionCancelled {
			t.Fatalf("撤销条件单失败: %+v %v", cancelled.Order, err)
		}
	}
	s.now = func() time.Time { return time.Date(2026, 11, 20, 15, 0, 0, 0, shanghai) }
	checked, err := s.CheckConditions(ctx)
	if err != nil || checked.Trading || checked.Account == nil || len(checked.Filled) != 0 {
		t.Fatalf("条件单到期检查失败: %+v %v", checked, err)
	}
	_, err = s.Save(ctx, model.SaveRequest{StateJSON: checked.Account.StateJSON, Revision: checked.Account.Revision, Replace: true})
	if err != nil {
		t.Fatal(err)
	}
	ended, err := s.Conditions(ctx, 1, false)
	if err != nil || len(ended.Items) != 3 || ended.Items[0].Reason != "账本已替换" ||
		ended.Items[0].Status != model.ConditionCancelled || ended.Items[1].Status != model.ConditionExpired || ended.Items[2].Status != model.ConditionCancelled {
		t.Fatalf("撤销、到期或替换状态不一致: %+v %v", ended, err)
	}
}
