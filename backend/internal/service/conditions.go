package service

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/jackson-heylion/stock-market/backend/internal/model"
)

func (s *AccountService) Conditions(ctx context.Context, page int, pending bool) (model.ConditionalPage, error) {
	return s.repo.Conditions(ctx, page, 20, pending)
}

func conditionalExpiry(date string) time.Time {
	end, _ := time.ParseInLocation("2006-01-02 15:04", date+" 15:00", shanghai)
	return end
}

func (s *AccountService) CreateCondition(ctx context.Context, input model.ConditionalOrderRequest) (model.ConditionalChange, error) {
	if !requestID.MatchString(input.ID) || !symbol.MatchString(input.Code) ||
		(input.Side != "BUY" && input.Side != "SELL") || (input.Comparison != "above" && input.Comparison != "below") ||
		!validPrice(input.TargetPrice) || Round(input.TargetPrice) != input.TargetPrice ||
		input.Quantity < 100 || input.Quantity > 1000000000 || input.Quantity%100 != 0 {
		return model.ConditionalChange{}, errors.New("请检查证券、方向、触发价格和股数")
	}
	if input.Side == "BUY" && strings.HasPrefix(input.Code, "688") && input.Quantity < 200 {
		return model.ConditionalChange{}, errors.New("科创板买入至少 200 股")
	}
	input.Name = strings.TrimSpace(input.Name)
	if input.Name == "" || len([]rune(input.Name)) > 40 || strings.ContainsAny(input.Name, "<>\x00\n\r") {
		return model.ConditionalChange{}, errors.New("请选择有效证券")
	}
	for attempt := 0; attempt < 3; attempt++ {
		doc, orders, err := s.repo.GetWithConditions(ctx, seed)
		if err != nil {
			return model.ConditionalChange{}, err
		}
		for _, existing := range orders {
			if existing.ID != input.ID {
				continue
			}
			if existing.ConditionalOrderRequest != input {
				return model.ConditionalChange{}, errors.New("编号已用于另一笔条件单")
			}
			return model.ConditionalChange{Order: existing, Account: doc}, nil
		}
		now := s.now()
		if !validDate(input.ValidUntil) || !conditionalExpiry(input.ValidUntil).After(now) {
			return model.ConditionalChange{}, errors.New("有效日期须晚于当前时间，按当日北京时间 15:00 到期")
		}
		order := model.ConditionalOrder{ConditionalOrderRequest: input, Status: model.ConditionPending, CreatedAt: now.UnixMilli(), UpdatedAt: now.UnixMilli()}
		saved, err := s.saveConditions(ctx, doc, append(orders, order))
		if errors.Is(err, ErrConflict) {
			continue
		}
		return model.ConditionalChange{Order: order, Account: saved}, err
	}
	return model.ConditionalChange{}, ErrConflict
}

func (s *AccountService) CancelCondition(ctx context.Context, id string) (model.ConditionalChange, error) {
	if !requestID.MatchString(id) {
		return model.ConditionalChange{}, errors.New("条件单编号无效")
	}
	for attempt := 0; attempt < 3; attempt++ {
		doc, orders, err := s.repo.GetWithConditions(ctx, seed)
		if err != nil {
			return model.ConditionalChange{}, err
		}
		i := slices.IndexFunc(orders, func(order model.ConditionalOrder) bool { return order.ID == id })
		if i < 0 {
			return model.ConditionalChange{}, errors.New("条件单不存在")
		}
		order := &orders[i]
		if order.Status == model.ConditionCancelled || order.Status == model.ConditionExpired {
			return model.ConditionalChange{Order: *order, Account: doc}, nil
		}
		if order.Status != model.ConditionPending {
			return model.ConditionalChange{}, errors.New("这笔条件单已结束，请刷新列表")
		}
		now := s.now()
		order.Status = model.ConditionCancelled
		if !now.Before(conditionalExpiry(order.ValidUntil)) {
			order.Status = model.ConditionExpired
		}
		order.UpdatedAt = now.UnixMilli()
		saved, err := s.saveConditions(ctx, doc, orders)
		if errors.Is(err, ErrConflict) {
			continue
		}
		return model.ConditionalChange{Order: *order, Account: saved}, err
	}
	return model.ConditionalChange{}, ErrConflict
}

func (s *AccountService) saveConditions(ctx context.Context, doc model.AccountDocument, orders []model.ConditionalOrder) (model.AccountDocument, error) {
	saved, ok, err := s.repo.SaveWithConditions(ctx, doc, orders)
	if err == nil && !ok {
		err = ErrConflict
	}
	return saved, err
}

func (s *AccountService) CheckConditions(ctx context.Context) (model.ConditionalCheck, error) {
	for attempt := 0; attempt < 3; attempt++ {
		doc, orders, err := s.repo.GetWithConditions(ctx, seed)
		if err != nil {
			return model.ConditionalCheck{}, err
		}
		quotes := s.conditionQuotes(ctx, orders, s.now())
		now := s.now()
		result := model.ConditionalCheck{Filled: []model.ConditionalOrder{}, Trading: isOpen(now)}
		changed := false
		for i := range orders {
			order := &orders[i]
			if order.Status != model.ConditionPending {
				continue
			}
			if !now.Before(conditionalExpiry(order.ValidUntil)) {
				order.Status = model.ConditionExpired
				order.UpdatedAt = now.UnixMilli()
				changed = true
				continue
			}
			quote := quotes[order.Code]
			if !freshOrderQuote(quote, now) || quote.Time < order.CreatedAt {
				continue
			}
			result.Checked++
			if (order.Comparison == "above" && quote.Price < order.TargetPrice) || (order.Comparison == "below" && quote.Price > order.TargetPrice) {
				continue
			}
			ledger, err := s.Parse(doc.StateJSON)
			if err != nil {
				return model.ConditionalCheck{}, err
			}
			input := model.OrderRequest{RequestID: "condition:" + order.ID, Code: order.Code, Side: order.Side, Quantity: order.Quantity, PreviewPrice: quote.Price}
			next, trade, err := s.simulateOrder(doc.StateJSON, ledger, input, quote, now, "条件单模拟")
			order.UpdatedAt, order.TriggerPrice, order.TriggerTime = now.UnixMilli(), quote.Price, quote.Time
			changed = true
			if err != nil {
				order.Status, order.Reason = model.ConditionRejected, err.Error()
				continue
			}
			order.Status, order.TradeID = model.ConditionFilled, trade.ID
			doc.StateJSON = next
			result.Filled = append(result.Filled, *order)
		}
		if !changed {
			return result, nil
		}
		saved, err := s.saveConditions(ctx, doc, orders)
		if errors.Is(err, ErrConflict) {
			continue
		}
		result.Account = &saved
		return result, err
	}
	return model.ConditionalCheck{}, ErrConflict
}

func (s *AccountService) conditionQuotes(ctx context.Context, orders []model.ConditionalOrder, now time.Time) map[string]model.Quote {
	if !isOpen(now) {
		return nil
	}
	seen := map[string]bool{}
	quotes := map[string]model.Quote{}
	var codes []string
	for _, order := range orders {
		if order.Status == model.ConditionPending && now.Before(conditionalExpiry(order.ValidUntil)) && !seen[order.Code] {
			seen[order.Code] = true
			codes = append(codes, order.Code)
		}
	}
	for start := 0; start < len(codes); start += 100 {
		batch, err := s.quotes.Quotes(ctx, codes[start:min(start+100, len(codes))])
		if err == nil {
			for _, quote := range batch.Quotes {
				quotes[quote.Code] = quote
			}
		}
	}
	return quotes
}
