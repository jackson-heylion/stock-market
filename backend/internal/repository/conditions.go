package repository

import (
	"context"
	"encoding/json"
	"time"

	"github.com/jackson-heylion/stock-market/backend/internal/model"
)

type ConditionalAccount struct {
	Document          model.AccountDocument    // 当前账本及其版本。
	Orders            []model.ConditionalOrder // 和账本一同读取的条件单。
	ConditionRevision int64                    // 条件单版本，用于比较更新。
}

func (r *AccountRepository) GetWithConditions(ctx context.Context, seed string) (ConditionalAccount, error) {
	row, err := r.getRow(ctx, seed)
	if err != nil {
		return ConditionalAccount{}, err
	}
	snapshot := ConditionalAccount{
		Document:          model.AccountDocument{StateJSON: row.StateJSON, Revision: row.Revision, UpdatedAt: row.UpdatedAt},
		ConditionRevision: row.ConditionRevision,
	}
	err = json.Unmarshal([]byte(row.ConditionsJSON), &snapshot.Orders)
	return snapshot, err
}

func (r *AccountRepository) SaveWithConditions(ctx context.Context, snapshot ConditionalAccount, updateLedger bool) (model.AccountDocument, bool, error) {
	encoded, err := json.Marshal(snapshot.Orders)
	if err != nil {
		return model.AccountDocument{}, false, err
	}
	next := snapshot.Document
	update := model.AccountRow{ConditionsJSON: string(encoded), ConditionRevision: snapshot.ConditionRevision + 1}
	if updateLedger {
		next.Revision++
		next.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
		update.StateJSON, update.Revision, update.UpdatedAt = next.StateJSON, next.Revision, next.UpdatedAt
	}
	// 只有成交或替换账本推进账本版本。两种状态始终由同一次比较写入保护。
	result := r.db.WithContext(ctx).Model(&model.AccountRow{}).
		Where("id = ? AND revision = ? AND condition_revision = ?", "manual", snapshot.Document.Revision, snapshot.ConditionRevision).
		Updates(update)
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
