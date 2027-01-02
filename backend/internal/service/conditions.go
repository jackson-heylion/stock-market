package service

import (
	"context"
	"errors"
	"reflect"
	"slices"
	"strings"
	"time"

	"github.com/jackson-heylion/stock-market/backend/internal/model"
	"github.com/jackson-heylion/stock-market/backend/internal/repository"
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
		(input.Side != "BUY" && input.Side != "SELL") ||
		input.Quantity < 100 || input.Quantity > 1000000000 || input.Quantity%100 != 0 {
		return model.ConditionalChange{}, errors.New("请检查证券、方向和股数")
	}
	if err := validateConditionTrigger(input); err != nil {
		return model.ConditionalChange{}, err
	}
	if input.Side == "BUY" && strings.HasPrefix(input.Code, "688") && input.Quantity < 200 {
		return model.ConditionalChange{}, errors.New("科创板买入至少 200 股")
	}
	input.Name = strings.TrimSpace(input.Name)
	if input.Name == "" || len([]rune(input.Name)) > 40 || strings.ContainsAny(input.Name, "<>\x00\n\r") {
		return model.ConditionalChange{}, errors.New("请选择有效证券")
	}
	for attempt := 0; attempt < 3; attempt++ {
		snapshot, err := s.repo.GetWithConditions(ctx, seed)
		if err != nil {
			return model.ConditionalChange{}, err
		}
		for _, existing := range snapshot.Orders {
			if existing.ID != input.ID {
				continue
			}
			if !reflect.DeepEqual(existing.ConditionalOrderRequest, input) {
				return model.ConditionalChange{}, errors.New("编号已用于另一笔条件单")
			}
			return model.ConditionalChange{Order: existing, Account: snapshot.Document}, nil
		}
		now := s.now()
		expiry := conditionalExpiry(input.ValidUntil)
		if !validDate(input.ValidUntil) || !expiry.After(now) {
			return model.ConditionalChange{}, errors.New("有效日期须晚于当前时间，按当日北京时间 15:00 到期")
		}
		if input.Trigger != nil {
			for _, rule := range input.Trigger.Rules {
				if rule.Metric != "time" {
					continue
				}
				at, _ := time.ParseInLocation(conditionalTimeLayout, rule.At, shanghai)
				if !at.After(now) || !at.Before(expiry) {
					return model.ConditionalChange{}, errors.New("定时时间须晚于现在，并早于条件单到期时间")
				}
			}
		}
		order := model.ConditionalOrder{ConditionalOrderRequest: input, Status: model.ConditionPending, CreatedAt: now.UnixMilli(), UpdatedAt: now.UnixMilli()}
		snapshot.Orders = append(snapshot.Orders, order)
		saved, err := s.saveConditions(ctx, snapshot, false)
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
		snapshot, err := s.repo.GetWithConditions(ctx, seed)
		if err != nil {
			return model.ConditionalChange{}, err
		}
		i := slices.IndexFunc(snapshot.Orders, func(order model.ConditionalOrder) bool { return order.ID == id })
		if i < 0 {
			return model.ConditionalChange{}, errors.New("条件单不存在")
		}
		order := &snapshot.Orders[i]
		if order.Status == model.ConditionCancelled || order.Status == model.ConditionExpired {
			return model.ConditionalChange{Order: *order, Account: snapshot.Document}, nil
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
		saved, err := s.saveConditions(ctx, snapshot, false)
		if errors.Is(err, ErrConflict) {
			continue
		}
		return model.ConditionalChange{Order: *order, Account: saved}, err
	}
	return model.ConditionalChange{}, ErrConflict
}

func (s *AccountService) saveConditions(ctx context.Context, snapshot repository.ConditionalAccount, updateLedger bool) (model.AccountDocument, error) {
	saved, ok, err := s.repo.SaveWithConditions(ctx, snapshot, updateLedger)
	if err == nil && !ok {
		err = ErrConflict
	}
	return saved, err
}

func (s *AccountService) replaceAccount(ctx context.Context, serialized string, revision int64) (model.AccountDocument, error) {
	for attempt := 0; attempt < 3; attempt++ {
		snapshot, err := s.repo.GetWithConditions(ctx, seed)
		if err != nil {
			return model.AccountDocument{}, err
		}
		if snapshot.Document.Revision != revision {
			return model.AccountDocument{}, ErrConflict
		}
		now := s.now().UnixMilli()
		for i := range snapshot.Orders {
			order := &snapshot.Orders[i]
			if order.Status == model.ConditionPending {
				order.Status, order.UpdatedAt, order.Reason = model.ConditionCancelled, now, "账本已替换"
			}
		}
		snapshot.Document.StateJSON = serialized
		saved, err := s.saveConditions(ctx, snapshot, true)
		if !errors.Is(err, ErrConflict) {
			return saved, err
		}
	}
	return model.AccountDocument{}, ErrConflict
}

func (s *AccountService) CheckConditions(ctx context.Context) (model.ConditionalCheck, error) {
	for attempt := 0; attempt < 3; attempt++ {
		snapshot, err := s.repo.GetWithConditions(ctx, seed)
		if err != nil {
			return model.ConditionalCheck{}, err
		}
		quotes := s.conditionQuotes(ctx, snapshot.Orders, s.now())
		now := s.now()
		result := model.ConditionalCheck{Filled: []model.ConditionalOrder{}, Trading: isOpen(now)}
		statusChanged := false
		var positions map[string]model.Position
		for i := range snapshot.Orders {
			order := &snapshot.Orders[i]
			if order.Status != model.ConditionPending {
				continue
			}
			if !now.Before(conditionalExpiry(order.ValidUntil)) {
				order.Status = model.ConditionExpired
				order.UpdatedAt = now.UnixMilli()
				statusChanged = true
				continue
			}
			quote := quotes[order.Code]
			if !freshConditionQuote(quote, now, order.CreatedAt) {
				continue
			}
			if positions == nil && order.Trigger != nil && slices.ContainsFunc(order.Trigger.Rules, func(rule model.ConditionRule) bool { return rule.Metric == "holdingReturn" }) {
				ledger, err := s.Parse(snapshot.Document.StateJSON)
				if err != nil {
					return model.ConditionalCheck{}, err
				}
				positions = positionsByCode(ledger)
			}
			evaluation := evaluateConditions(order, quote, quotes, positions[order.Code], now)
			result.Changed = result.Changed || evaluation.changed
			if evaluation.known {
				result.Checked++
			}
			if !evaluation.matched {
				continue
			}
			ledger, err := s.Parse(snapshot.Document.StateJSON)
			if err != nil {
				return model.ConditionalCheck{}, err
			}
			input := model.OrderRequest{RequestID: "condition:" + order.ID, Code: order.Code, Side: order.Side, Quantity: order.Quantity, PreviewPrice: quote.Price}
			next, trade, err := s.simulateOrder(snapshot.Document.StateJSON, ledger, input, quote, now, "条件单模拟")
			order.UpdatedAt, order.TriggerPrice, order.TriggerTime = now.UnixMilli(), quote.Price, quote.Time
			order.Triggered = evaluation.triggers
			statusChanged = true
			if err != nil {
				order.Status, order.Reason = model.ConditionRejected, err.Error()
				continue
			}
			order.Status, order.TradeID = model.ConditionFilled, trade.ID
			snapshot.Document.StateJSON = next
			positions = nil
			result.Filled = append(result.Filled, *order)
		}
		result.Changed = result.Changed || statusChanged
		if !result.Changed {
			return result, nil
		}
		saved, err := s.saveConditions(ctx, snapshot, len(result.Filled) > 0)
		if errors.Is(err, ErrConflict) {
			continue
		}
		if statusChanged {
			result.Account = &saved
		}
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
	addCode := func(code string) {
		if !seen[code] {
			seen[code] = true
			codes = append(codes, code)
		}
	}
	for _, order := range orders {
		if order.Status != model.ConditionPending || !now.Before(conditionalExpiry(order.ValidUntil)) {
			continue
		}
		addCode(order.Code)
		if order.Trigger != nil {
			for _, rule := range order.Trigger.Rules {
				if rule.Metric == "indexChange" {
					addCode(rule.Index)
				}
			}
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
