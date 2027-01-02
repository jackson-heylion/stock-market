package repository

import (
	"context"
	"encoding/json"
	"github.com/jackson-heylion/stock-market/backend/internal/model"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"time"
)

// AccountRepository 使用单行原子比较更新，D1 与原生 SQLite 都不会出现现金与成交分开提交。
type AccountRepository struct{ db *gorm.DB }

func New(db *gorm.DB) *AccountRepository { return &AccountRepository{db: db} }
func (r *AccountRepository) Get(ctx context.Context, seed string) (model.AccountDocument, error) {
	row, err := r.getRow(ctx, seed)
	return model.AccountDocument{StateJSON: row.StateJSON, Revision: row.Revision, UpdatedAt: row.UpdatedAt}, err
}

func (r *AccountRepository) getRow(ctx context.Context, seed string) (model.AccountRow, error) {
	row := model.AccountRow{ID: "manual", StateJSON: seed, Revision: 1, UpdatedAt: time.Now().UTC().Format(time.RFC3339)}
	if err := r.db.WithContext(ctx).Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error; err != nil {
		return model.AccountRow{}, err
	}
	if err := r.db.WithContext(ctx).First(&row, "id = ?", "manual").Error; err != nil {
		return model.AccountRow{}, err
	}
	return row, nil
}

func (r *AccountRepository) Positions(ctx context.Context, page, size int) (model.PositionPage, error) {
	result := model.PositionPage{Items: []model.Position{}, Page: page, PageSize: size}
	from := ` FROM accounts, json_each(accounts.state_json, '$.databasePositions') AS p WHERE accounts.id = 'manual'`
	if err := r.db.WithContext(ctx).Raw("SELECT count(*)" + from).Scan(&result.Total).Error; err != nil {
		return result, err
	}
	var rows []struct {
		Serialized string /* 当前页持仓序列化内容。 */
	}
	if err := r.db.WithContext(ctx).Raw("SELECT p.value AS serialized"+from+" ORDER BY json_extract(p.value, '$.code') LIMIT ? OFFSET ?", size, (page-1)*size).Scan(&rows).Error; err != nil {
		return result, err
	}
	for _, row := range rows {
		var position model.Position
		if err := json.Unmarshal([]byte(row.Serialized), &position); err != nil {
			return result, err
		}
		result.Items = append(result.Items, position)
	}
	return result, nil
}
func (r *AccountRepository) Save(ctx context.Context, serialized string, revision int64) (bool, error) {
	result := r.db.WithContext(ctx).Model(&model.AccountRow{}).Where("id = ? AND revision = ?", "manual", revision).Updates(model.AccountRow{StateJSON: serialized, Revision: revision + 1, UpdatedAt: time.Now().UTC().Format(time.RFC3339)})
	return result.RowsAffected == 1, result.Error
}
func (r *AccountRepository) Trades(ctx context.Context, page, size int, side string) (model.TradePage, error) {
	result := model.TradePage{Items: []model.Trade{}, Page: page, PageSize: size}
	// json_each 在数据库中展开已有兼容账本，过滤与分页均在 SQLite 执行。
	from := ` FROM accounts, json_each(accounts.state_json, '$.trades') AS t WHERE accounts.id = 'manual' AND (? = '' OR json_extract(t.value, '$.side') = ?)`
	if err := r.db.WithContext(ctx).Raw("SELECT count(*)"+from, side, side).Scan(&result.Total).Error; err != nil {
		return result, err
	}
	var rows []struct {
		Serialized string /* 当前分页成交的序列化内容。 */
	}
	if err := r.db.WithContext(ctx).Raw("SELECT t.value AS serialized"+from+" ORDER BY CAST(t.key AS INTEGER) DESC LIMIT ? OFFSET ?", side, side, size, (page-1)*size).Scan(&rows).Error; err != nil {
		return result, err
	}
	for _, row := range rows {
		trade, err := decodeTrade(row.Serialized)
		if err != nil {
			return result, err
		}
		result.Items = append(result.Items, trade)
	}
	return result, nil
}
