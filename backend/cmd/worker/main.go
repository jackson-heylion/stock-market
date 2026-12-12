//go:build js && wasm

package main

import (
	"database/sql"
	"github.com/jackson-heylion/stock-market/backend/internal/controller"
	"github.com/jackson-heylion/stock-market/backend/internal/repository"
	"github.com/jackson-heylion/stock-market/backend/internal/service"
	"github.com/syumai/workers-go"
	_ "github.com/syumai/workers-go/cloudflare/d1"
	"github.com/syumai/workers-go/cloudflare/fetch"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"log"
	"time"
)

func main() {
	conn, err := sql.Open("d1", "DB")
	if err != nil {
		log.Fatal(err)
	}
	db, err := gorm.Open(repository.D1Dialector{Dialector: sqlite.Dialector{Conn: conn}}, &gorm.Config{SkipDefaultTransaction: true, DisableAutomaticPing: true, DisableForeignKeyConstraintWhenMigrating: true})
	if err != nil {
		log.Fatal(err)
	}
	client := fetch.NewClient().HTTPClient(fetch.RedirectModeFollow)
	client.Timeout = 6 * time.Second
	market := &service.MarketService{Client: client}
	accounts := service.New(repository.New(db), market)
	workspace := service.NewWorkspace(repository.NewWorkspace(db), market)
	workers.Serve(controller.Handler(accounts, market, workspace, "Go WebAssembly", "Cloudflare D1 (SQLite)"))
}
