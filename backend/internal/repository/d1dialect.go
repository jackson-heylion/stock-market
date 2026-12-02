package repository

import (
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/callbacks"
)

// D1Dialector 沿用 GORM SQLite SQL 构造规则；D1 禁止 sqlite_version() 探测，也不开放客户端事务。
type D1Dialector struct{ sqlite.Dialector }

func (d D1Dialector) Initialize(db *gorm.DB) error {
	db.ConnPool = d.Conn
	callbacks.RegisterDefaultCallbacks(db, &callbacks.Config{CreateClauses: []string{"INSERT", "VALUES", "ON CONFLICT", "RETURNING"}, UpdateClauses: []string{"UPDATE", "SET", "FROM", "WHERE", "RETURNING"}, DeleteClauses: []string{"DELETE", "FROM", "WHERE", "RETURNING"}, LastInsertIDReversed: true})
	for key, builder := range d.ClauseBuilders() {
		if _, exists := db.ClauseBuilders[key]; !exists {
			db.ClauseBuilders[key] = builder
		}
	}
	return nil
}
