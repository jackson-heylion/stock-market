package service

import (
	"errors"
	"fmt"
	"math"
	"time"

	"github.com/jackson-heylion/stock-market/backend/internal/model"
)

const conditionalTimeLayout = "2006-01-02T15:04"

func validateConditionTrigger(input model.ConditionalOrderRequest) error {
	if input.Trigger == nil {
		if (input.Comparison == "above" || input.Comparison == "below") && validPrice(input.TargetPrice) && Round(input.TargetPrice) == input.TargetPrice {
			return nil
		}
		return errors.New("请检查价格条件和触发价")
	}
	trigger := input.Trigger
	if input.Comparison != "" || input.TargetPrice != 0 || (trigger.Match != "all" && trigger.Match != "any") || len(trigger.Rules) < 1 || len(trigger.Rules) > 6 {
		return errors.New("请选择全部满足或任一满足，并设置 1 到 6 条条件")
	}
	for i, rule := range trigger.Rules {
		if !validConditionRule(rule) {
			return fmt.Errorf("请检查第 %d 条的条件、数值或单位", i+1)
		}
	}
	return nil
}

func validConditionRule(rule model.ConditionRule) bool {
	if (rule.Metric != "time" && rule.At != "") || (rule.Metric != "indexChange" && rule.Index != "") {
		return false
	}
	if rule.Metric == "time" {
		at, err := time.ParseInLocation(conditionalTimeLayout, rule.At, shanghai)
		return err == nil && at.Format(conditionalTimeLayout) == rule.At && rule.Comparison == "" && rule.Value == 0 && rule.Upper == 0
	}
	if Round(rule.Value) != rule.Value || math.IsInf(rule.Value, 0) {
		return false
	}
	if rule.Metric == "trailPercent" || rule.Metric == "trailAmount" {
		if rule.Comparison != "" || rule.Upper != 0 {
			return false
		}
		if rule.Metric == "trailPercent" {
			return rule.Value > 0 && rule.Value < 100
		}
		return validPrice(rule.Value)
	}
	switch rule.Comparison {
	case "above", "below":
		if rule.Upper != 0 {
			return false
		}
	case "crossUp", "crossDown":
		if rule.Metric != "price" || rule.Upper != 0 {
			return false
		}
	case "inside", "outside":
		if rule.Metric != "price" || !validPrice(rule.Upper) || Round(rule.Upper) != rule.Upper || rule.Upper <= rule.Value {
			return false
		}
	default:
		return false
	}
	switch rule.Metric {
	case "price":
		return validPrice(rule.Value)
	case "dayChange", "openChange", "holdingReturn":
		return rule.Value >= -100 && rule.Value <= 10000
	case "indexChange":
		return indexSymbols[rule.Index] && rule.Value >= -100 && rule.Value <= 10000
	case "volume", "turnover":
		return rule.Value >= 0 && rule.Value <= 1e12
	case "turnoverRate":
		return rule.Value >= 0 && rule.Value <= 10000
	default:
		return false
	}
}

type conditionEvaluation struct {
	matched  bool
	known    bool
	changed  bool
	triggers []int
}

func freshConditionQuote(quote model.Quote, now time.Time, createdAt int64) bool {
	return quote.Time >= createdAt && freshOrderQuote(quote, now) && isOpen(time.UnixMilli(quote.Time))
}

func evaluateConditions(order *model.ConditionalOrder, quote model.Quote, quotes map[string]model.Quote, position model.Position, now time.Time) conditionEvaluation {
	if order.Trigger == nil {
		matched := (order.Comparison == "above" && quote.Price >= order.TargetPrice) || (order.Comparison == "below" && quote.Price <= order.TargetPrice)
		return conditionEvaluation{matched: matched, known: true}
	}
	result := conditionEvaluation{}
	known := 0
	for i, rule := range order.Trigger.Rules {
		matched, available := false, true
		switch {
		case rule.Metric == "time":
			at, _ := time.ParseInLocation(conditionalTimeLayout, rule.At, shanghai)
			matched = quote.Time >= at.UnixMilli()
		case rule.Comparison == "crossUp" || rule.Comparison == "crossDown" || rule.Metric == "trailPercent" || rule.Metric == "trailAmount":
			var changed bool
			matched, available, changed = observeCondition(order, i, rule, quote)
			result.changed = result.changed || changed
		default:
			var value float64
			value, available = conditionMetric(rule, quote, quotes, position, now, order.CreatedAt)
			if available {
				switch rule.Comparison {
				case "above":
					matched = value >= rule.Value
				case "below":
					matched = value <= rule.Value
				case "inside":
					matched = value >= rule.Value && value <= rule.Upper
				case "outside":
					matched = value < rule.Value || value > rule.Upper
				}
			}
		}
		if available {
			known++
		}
		if matched {
			result.triggers = append(result.triggers, i+1)
		}
	}
	if order.Trigger.Match == "all" {
		result.matched = len(result.triggers) == len(order.Trigger.Rules)
		result.known = known == len(order.Trigger.Rules) || len(result.triggers) < known
		return result
	}
	result.matched = len(result.triggers) > 0
	result.known = known == len(order.Trigger.Rules) || result.matched
	return result
}

func conditionMetric(rule model.ConditionRule, quote model.Quote, quotes map[string]model.Quote, position model.Position, now time.Time, createdAt int64) (float64, bool) {
	switch rule.Metric {
	case "price":
		return quote.Price, true
	case "dayChange":
		return Round((quote.Price/quote.PrevClose - 1) * 100), true
	case "openChange":
		if quote.Open != nil && validPrice(*quote.Open) {
			return Round((quote.Price/(*quote.Open) - 1) * 100), true
		}
	case "volume":
		if quote.Volume != nil {
			return *quote.Volume, true
		}
	case "turnover":
		if quote.Turnover != nil {
			return *quote.Turnover / 10000, true
		}
	case "turnoverRate":
		if quote.TurnoverRate != nil {
			return *quote.TurnoverRate, true
		}
	case "indexChange":
		index := quotes[rule.Index]
		if freshConditionQuote(index, now, createdAt) {
			return Round((index.Price/index.PrevClose - 1) * 100), true
		}
	case "holdingReturn":
		if position.Quantity > 0 && position.TotalCost > 0 {
			return Round((quote.Price*float64(position.Quantity)/position.TotalCost - 1) * 100), true
		}
	}
	return 0, false
}

func observeCondition(order *model.ConditionalOrder, index int, rule model.ConditionRule, quote model.Quote) (matched, available, changed bool) {
	if len(order.Observations) == 0 {
		order.Observations = make([]model.ConditionObservation, len(order.Trigger.Rules))
	}
	last := &order.Observations[index]
	if last.Time > quote.Time {
		return false, false, false
	}
	if last.Time == quote.Time {
		return last.Matched, true, false
	}
	value := quote.Price
	if last.Time != 0 {
		switch rule.Comparison {
		case "crossUp":
			matched = last.Value < rule.Value && quote.Price >= rule.Value
		case "crossDown":
			matched = last.Value > rule.Value && quote.Price <= rule.Value
		default:
			value = math.Max(last.Value, quote.Price)
			if order.Side == "BUY" {
				value = math.Min(last.Value, quote.Price)
			}
			delta := math.Abs(quote.Price - value)
			if rule.Metric == "trailPercent" {
				delta = delta / value * 100
			}
			matched = delta+1e-9 >= rule.Value
		}
	}
	*last = model.ConditionObservation{Time: quote.Time, Value: value, Matched: matched}
	return matched, true, true
}
