package service

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/jackson-heylion/stock-market/backend/internal/model"
	"github.com/jackson-heylion/stock-market/backend/internal/repository"
	"github.com/tidwall/sjson"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// 固定源端时间隔离不可控的公开行情，账本重放、数据库和并发均使用真实实现。
type fixedQuotes struct {
	quote model.Quote /* 可重放的源端报价。 */
}

func (q fixedQuotes) Quotes(context.Context, []string) (model.QuoteBatch, error) {
	return model.QuoteBatch{Quotes: []model.Quote{q.quote}}, nil
}
func fixture(t *testing.T) *AccountService {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "ledger.db")+"?_busy_timeout=5000&_journal_mode=WAL"), &gorm.Config{SkipDefaultTransaction: true})
	if err != nil {
		t.Fatal(err)
	}
	if err = db.AutoMigrate(&model.AccountRow{}); err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, 11, 20, 10, 0, 0, 0, shanghai)
	q := model.Quote{Code: "601133", Name: "柏诚股份", Price: 17.33, PrevClose: 17, Time: now.UnixMilli(), Source: "测试报价"}
	s := New(repository.New(db), fixedQuotes{q})
	s.now = func() time.Time { return now }
	return s
}
func order(id string, side string, qty int64) model.OrderRequest {
	return model.OrderRequest{RequestID: id, Code: "601133", Side: side, Quantity: qty, PreviewPrice: 17.33}
}
func TestSQLiteAtomicOrderAndIdempotency(t *testing.T) {
	s := fixture(t)
	ctx := context.Background()
	before, err := s.Get(ctx)
	if err != nil {
		t.Fatal(err)
	}
	first, err := s.Order(ctx, order("0123456789abcdef", "BUY", 100))
	if err != nil {
		t.Fatal(err)
	}
	retry, err := s.Order(ctx, order("0123456789abcdef", "BUY", 100))
	if err != nil {
		t.Fatal(err)
	}
	if !retry.Replayed || retry.Trade.ID != first.Trade.ID || retry.Account.Revision != first.Account.Revision {
		t.Fatal("重复请求创建了新成交")
	}
	ledger, err := s.Parse(first.Account.StateJSON)
	if err != nil {
		t.Fatal(err)
	}
	old, _ := s.Parse(before.StateJSON)
	if len(ledger.Trades) != len(old.Trades)+1 || ledger.Cash != Round(old.Cash-1733-5.02) {
		t.Fatalf("账本未原子更新: cash=%v", ledger.Cash)
	}
	if _, err = s.Order(ctx, order("0123456789abcdef", "SELL", 100)); err == nil {
		t.Fatal("幂等键重用未拒绝")
	}
}
func TestTPlusOneAllowsOldSharesButLocksTodayPurchases(t *testing.T) {
	s := fixture(t)
	ctx := context.Background()
	if _, err := s.Order(ctx, order("buy-0123456789abcdef", "BUY", 100)); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Order(ctx, order("sell-old-0123456789abcdef", "SELL", 5700)); err != nil {
		t.Fatalf("同日加仓不应冻结旧仓: %v", err)
	}
	if _, err := s.Order(ctx, order("sell-new-0123456789abcdef", "SELL", 100)); err == nil || !strings.Contains(err.Error(), "T+1") {
		t.Fatalf("当日新仓未锁定: %v", err)
	}
}
func TestImportCASReplayAndResearchPreservation(t *testing.T) {
	s := fixture(t)
	ctx := context.Background()
	doc, err := s.Get(ctx)
	if err != nil {
		t.Fatal(err)
	}
	extended, _ := sjson.Set(doc.StateJSON, "shortIntent.selected", []string{"601133:ADD"})
	saved, err := s.Save(ctx, model.SaveRequest{StateJSON: extended, Revision: doc.Revision})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.Save(ctx, model.SaveRequest{StateJSON: doc.StateJSON, Revision: doc.Revision}); !errors.Is(err, ErrConflict) {
		t.Fatalf("过期版本未被拒绝: %v", err)
	}
	bad, _ := sjson.Set(saved.StateJSON, "cash", 0)
	if _, err = s.Save(ctx, model.SaveRequest{StateJSON: bad, Revision: saved.Revision}); err == nil {
		t.Fatal("错误现金被导入")
	}
	result, err := s.Order(ctx, order("research-0123456789abcdef", "BUY", 100))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(result.Account.StateJSON, `"shortIntent":{"selected":["601133:ADD"]}`) {
		t.Fatal("研究扩展字段被改写")
	}
}
func TestOrderBoundariesDoNotWrite(t *testing.T) {
	for _, scenario := range []string{"closed", "stale", "limit", "cash", "lot"} {
		t.Run(scenario, func(t *testing.T) {
			s := fixture(t)
			ctx := context.Background()
			before, _ := s.Get(ctx)
			input := order("boundary-0123456789abcdef", "BUY", 100)
			q := s.quotes.(fixedQuotes)
			switch scenario {
			case "closed":
				s.now = func() time.Time { return time.Date(2026, 11, 20, 20, 0, 0, 0, shanghai) }
			case "stale":
				q.quote.Time -= 16000
				s.quotes = q
			case "limit":
				q.quote.Price = Round(q.quote.PrevClose * 1.1)
				input.PreviewPrice = q.quote.Price
				s.quotes = q
			case "cash":
				input.Quantity = 100000000
			case "lot":
				input.Quantity = 1
			}
			if _, err := s.Order(ctx, input); err == nil {
				t.Fatal("无效订单未拒绝")
			}
			after, _ := s.Get(ctx)
			if after.Revision != before.Revision || after.StateJSON != before.StateJSON {
				t.Fatal("拒绝订单仍修改了账本")
			}
		})
	}
}
func TestConcurrentDuplicateOrderCreatesOneTrade(t *testing.T) {
	s := fixture(t)
	ctx := context.Background()
	before, _ := s.Get(ctx)
	var wg sync.WaitGroup
	results := make(chan error, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := s.Order(ctx, order("parallel-0123456789abcdef", "BUY", 100))
			results <- err
		}()
	}
	wg.Wait()
	close(results)
	for err := range results {
		if err != nil {
			t.Fatal(err)
		}
	}
	after, _ := s.Get(ctx)
	var a, b model.LegacyLedger
	_ = json.Unmarshal([]byte(before.StateJSON), &a)
	_ = json.Unmarshal([]byte(after.StateJSON), &b)
	if len(b.Trades) != len(a.Trades)+1 || after.Revision != before.Revision+1 {
		t.Fatal("并发重复订单产生重复资金扣减")
	}
	page, err := s.Trades(ctx, 2, 3, "BUY")
	if err != nil {
		t.Fatal(err)
	}
	if page.Total != 8 || len(page.Items) != 3 || page.Items[0].Code != "600520" {
		t.Fatalf("数据库分页错误: %+v", page)
	}
}
