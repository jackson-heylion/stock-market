package service

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/jackson-heylion/stock-market/backend/internal/model"
	"github.com/jackson-heylion/stock-market/backend/internal/repository"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func TestWorkspaceSaveAndAlertTrigger(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "workspace.db")), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	if err = db.AutoMigrate(&model.WorkspaceRow{}); err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, 12, 3, 10, 0, 0, 0, shanghai)
	item := model.ResearchSymbol{Code: "601133", Name: "柏诚股份"}
	svc := NewWorkspace(repository.NewWorkspace(db), fixedQuotes{model.Quote{
		Code: item.Code, Price: 19, Source: "核验报价", Time: now.Add(-time.Second).UnixMilli(),
	}})
	svc.now = func() time.Time { return now }
	ctx := context.Background()
	doc, err := svc.Get(ctx)
	if err != nil {
		t.Fatal(err)
	}
	doc.Profile.Lists = []model.WatchList{{ID: "watch-list-012345", Name: "工作台", Symbols: []model.ResearchSymbol{item}}}
	doc.Profile.Reviews = []model.TradeReview{{Key: "trade-A", Text: "遵守了计划", Tags: []string{"复盘"}}}
	doc.Profile.Alerts = []model.PriceAlert{{
		ID: "price-alert-0001", Symbol: item, Target: 18.5, Direction: "above",
		Trigger: &model.AlertTrigger{Time: 1, Price: 1, Source: "不可信输入"}, Seen: true,
	}, {
		ID: "price-alert-0002", Symbol: item, Target: 17, Direction: "below",
	}}
	saved, err := svc.Save(ctx, doc)
	if err != nil || saved.Profile.Alerts[0].Trigger != nil || saved.Profile.Alerts[0].Seen {
		t.Fatalf("unexpected saved document %+v (%v)", saved, err)
	}
	before, err := svc.CheckAlerts(ctx)
	if err != nil || before.Revision != saved.Revision {
		t.Fatalf("a quote before rule creation must be ignored: %+v (%v)", before, err)
	}
	now = now.Add(10 * time.Second)
	svc.quotes = fixedQuotes{model.Quote{Code: item.Code, Price: 18.50, Time: now.UnixMilli(), Source: "核验报价"}}
	fired, err := svc.CheckAlerts(ctx)
	if err != nil || fired.Revision != saved.Revision+1 || fired.Profile.Alerts[0].Trigger == nil ||
		fired.Profile.Alerts[0].Trigger.Price != 18.50 || fired.Profile.Alerts[1].Trigger != nil {
		t.Fatalf("threshold result %+v (%v)", fired, err)
	}
	again, err := svc.CheckAlerts(ctx)
	if err != nil || again.Revision != fired.Revision {
		t.Fatalf("a second check should not record another hit: %+v (%v)", again, err)
	}
	if _, err := svc.Save(ctx, saved); !errors.Is(err, ErrWorkspaceConflict) {
		t.Fatalf("expected stale write conflict: %v", err)
	}
	again.Profile.Alerts[0].Seen = true
	again.Profile.Alerts[0].Trigger.Price = 123
	acknowledged, err := svc.Save(ctx, again)
	if err != nil || !acknowledged.Profile.Alerts[0].Seen || acknowledged.Profile.Alerts[0].Trigger.Price != 18.50 {
		t.Fatalf("acknowledging should preserve the evidence: %+v (%v)", acknowledged, err)
	}
	readBack, err := svc.Get(ctx)
	if err != nil || readBack.Profile.Lists[0].Symbols[0] != item || readBack.Profile.Reviews[0].Text != "遵守了计划" {
		t.Fatalf("watchlist and review must survive: %+v (%v)", readBack, err)
	}
}

func TestAlertQuoteMustBeFreshInContinuousTrading(t *testing.T) {
	now := time.Date(2026, 12, 3, 13, 30, 0, 0, shanghai)
	profile := model.WorkspaceProfile{
		Alerts: []model.PriceAlert{{Symbol: model.ResearchSymbol{Code: "601133"}, Target: 18, Direction: "below", CreatedAt: now.Add(-5 * time.Minute).UnixMilli()}},
	}
	for _, age := range []time.Duration{-time.Second, 61 * time.Second} {
		quote := model.Quote{Price: 17, Time: now.Add(-age).UnixMilli(), Source: "核验报价"}
		if applyAlertQuotes(&profile, map[string]model.Quote{"601133": quote}, now) {
			t.Fatal("future or stale quotes must be ignored")
		}
	}
	quote := model.Quote{Price: 18, Time: now.UnixMilli(), Source: "核验报价"}
	if !applyAlertQuotes(&profile, map[string]model.Quote{"601133": quote}, now) {
		t.Fatal("matching the below threshold must trigger")
	}
}
