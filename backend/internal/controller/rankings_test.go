package controller

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jackson-heylion/stock-market/backend/internal/model"
	"github.com/jackson-heylion/stock-market/backend/internal/service"
	"golang.org/x/text/encoding/simplifiedchinese"
)

type rankTransport func(*http.Request) (*http.Response, error)

func (f rankTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	return f(req)
}

func TestSinaRankingRelay(t *testing.T) {
	const path = "/api/market-rankings/sina?page=2&num=30&sort=changepercent&asc=0&node="
	gbk, err := simplifiedchinese.GBK.NewEncoder().String(`[{"symbol":"sh601939","name":"建设银行","trade":"12.59","changepercent":1.29}]`)
	if err != nil {
		t.Fatal(err)
	}
	requests := 0
	market := &service.MarketService{Client: &http.Client{Transport: rankTransport(func(req *http.Request) (*http.Response, error) {
		requests++
		params := req.URL.Query()
		if req.URL.Host != "vip.stock.finance.sina.com.cn" || params.Get("node") != "hs_a" || params.Get("page") != "2" {
			t.Fatalf("unexpected ranking request: %s", req.URL)
		}
		return &http.Response{
			StatusCode: http.StatusOK,
			Header:     http.Header{"Content-Type": {"application/json; charset=gbk"}},
			Body:       io.NopCloser(strings.NewReader(gbk)),
		}, nil
	})}}
	handler := Handler(nil, market, "test", "test")
	result := httptest.NewRecorder()
	handler.ServeHTTP(result, httptest.NewRequest(http.MethodGet, path+"hs_a", nil))
	var rows []model.SinaRankingRow
	if err := json.Unmarshal(result.Body.Bytes(), &rows); err != nil || result.Code != http.StatusOK {
		t.Fatalf("ranking response: %d %s (%v)", result.Code, result.Body, err)
	}
	if len(rows) != 1 || rows[0].Name != "建设银行" || rows[0].Trade.String() != "12.59" {
		t.Fatalf("unexpected decoded rows: %+v", rows)
	}
	rejected := httptest.NewRecorder()
	handler.ServeHTTP(rejected, httptest.NewRequest(http.MethodGet, path+"invalid-node", nil))
	if rejected.Code != http.StatusBadRequest || requests != 1 {
		t.Fatalf("invalid node got %d, outbound requests %d", rejected.Code, requests)
	}
}
