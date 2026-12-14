package repository

import (
	"context"
	"encoding/json"

	"github.com/jackson-heylion/stock-market/backend/internal/model"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type WorkspaceRepository struct{ db *gorm.DB }

func NewWorkspace(db *gorm.DB) *WorkspaceRepository { return &WorkspaceRepository{db: db} }

const workspaceID = "manual"
const emptyWorkspace = `{"lists":[],"alerts":[],"reviews":[]}`

func (r *WorkspaceRepository) Get(ctx context.Context) (model.WorkspaceDocument, error) {
	db := r.db.WithContext(ctx)
	row := model.WorkspaceRow{ID: workspaceID, ProfileJSON: emptyWorkspace, Revision: 1}
	if err := db.Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error; err != nil {
		return model.WorkspaceDocument{}, err
	}
	if err := db.First(&row, "id = ?", workspaceID).Error; err != nil {
		return model.WorkspaceDocument{}, err
	}
	doc := model.WorkspaceDocument{Revision: row.Revision}
	err := json.Unmarshal([]byte(row.ProfileJSON), &doc.Profile)
	return doc, err
}

func (r *WorkspaceRepository) Save(ctx context.Context, payload string, revision int64) (bool, error) {
	result := r.db.WithContext(ctx).Model(&model.WorkspaceRow{}).
		Where("id = ? AND revision = ?", workspaceID, revision).
		Updates(model.WorkspaceRow{ProfileJSON: payload, Revision: revision + 1})
	return result.RowsAffected == 1, result.Error
}
