package repository

import (
	"context"
	"encoding/json"
	"time"

	"github.com/jackson-heylion/stock-market/backend/internal/model"
)

func (r *AccountRepository) GetWithConditions(ctx context.Context, seed string) (model.AccountDocument, []model.ConditionalOrder, error) {
	row, err := r.getRow(ctx, seed)
	if err != nil {
		return model.AccountDocument{}, nil, err
	}
	doc := model.AccountDocument{StateJSON: row.StateJSON, Revision: row.Revision, UpdatedAt: row.UpdatedAt}
	var orders []model.ConditionalOrder
	err = json.Unmarshal([]byte(row.ConditionsJSON), &orders)
	return doc, orders, err
}

func (r *AccountRepository) SaveWithConditions(ctx context.Context, doc model.AccountDocument, orders []model.ConditionalOrder) (model.AccountDocument, bool, error) {
	encoded, err := json.Marshal(orders)
	if err != nil {
		return model.AccountDocument{}, false, err
	}
	next := model.AccountDocument{StateJSON: doc.StateJSON, Revision: doc.Revision + 1, UpdatedAt: time.Now().UTC().Format(time.RFC3339)}
	// 账本和条件单由同一次版本比较写入，重试不会重复扣款或生成成交。
	result := r.db.WithContext(ctx).Model(&model.AccountRow{}).Where("id = ? AND revision = ?", "manual", doc.Revision).Updates(model.AccountRow{
		StateJSON: next.StateJSON, ConditionsJSON: string(encoded), Revision: next.Revision, UpdatedAt: next.UpdatedAt,
	})
	return next, result.RowsAffected == 1, result.Error
}

func (r *AccountRepository) Conditions(ctx context.Context, page, size int, pending bool) (model.ConditionalPage, error) {
	result := model.ConditionalPage{Items: []model.ConditionalOrder{}, Page: page, PageSize: size}
	from := ` FROM accounts, json_each(accounts.conditions_json) AS c
		WHERE accounts.id = 'manual' AND (json_extract(c.value, '$.status') = 'pending') = ?`
	if err := r.db.WithContext(ctx).Raw("SELECT count(*)"+from, pending).Scan(&result.Total).Error; err != nil {
		return result, err
	}
	var rows []struct {
		Serialized string // 当前页的条件单 JSON。
	}
	if err := r.db.WithContext(ctx).Raw("SELECT c.value AS serialized"+from+" ORDER BY CAST(c.key AS INTEGER) DESC LIMIT ? OFFSET ?", pending, size, (page-1)*size).Scan(&rows).Error; err != nil {
		return result, err
	}
	for _, row := range rows {
		var order model.ConditionalOrder
		if err := json.Unmarshal([]byte(row.Serialized), &order); err != nil {
			return result, err
		}
		result.Items = append(result.Items, order)
	}
	return result, nil
}
