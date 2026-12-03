package main

import (
	"github.com/jackson-heylion/stock-market/backend/internal/controller"
	"github.com/jackson-heylion/stock-market/backend/internal/model"
	"github.com/jackson-heylion/stock-market/backend/internal/repository"
	"github.com/jackson-heylion/stock-market/backend/internal/service"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

func main() {
	filename := os.Getenv("DATABASE_PATH")
	if filename == "" {
		filename = ".cache/jianwei.db"
	}
	if err := os.MkdirAll(filepath.Dir(filename), 0700); err != nil {
		log.Fatal(err)
	}
	db, err := gorm.Open(sqlite.Open(filename+"?_busy_timeout=5000&_journal_mode=WAL"), &gorm.Config{SkipDefaultTransaction: true, DisableForeignKeyConstraintWhenMigrating: true})
	if err != nil {
		log.Fatal(err)
	}
	if err := db.AutoMigrate(&model.AccountRow{}, &model.WorkspaceRow{}); err != nil {
		log.Fatal(err)
	}
	market := &service.MarketService{Client: &http.Client{Timeout: 6 * time.Second}}
	accounts := service.New(repository.New(db), market)
	workspace := service.NewWorkspace(repository.NewWorkspace(db), market)
	api := controller.Handler(accounts, market, workspace, "Go native", "SQLite")
	static := http.FileServer(http.Dir("../dist/client"))
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/") {
			api.ServeHTTP(w, r)
			return
		}
		static.ServeHTTP(w, r)
	})
	address := os.Getenv("LISTEN_ADDR")
	if address == "" {
		address = "127.0.0.1:8788"
	}
	log.Printf("见微 Go + SQLite: http://%s", address)
	log.Fatal(http.ListenAndServe(address, handler))
}
