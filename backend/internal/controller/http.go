package controller

import (
	"encoding/json"
	"errors"
	"github.com/jackson-heylion/stock-market/backend/internal/model"
	"github.com/jackson-heylion/stock-market/backend/internal/service"
	"net/http"
	"net/url"
	"strconv"
	"strings"
)

func Handler(accounts *service.AccountService, market *service.MarketService, workspace *service.WorkspaceService, runtime, storage string) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/workspace", func(w http.ResponseWriter, r *http.Request) {
		doc, err := workspace.Get(r.Context())
		respond(w, doc, err)
	})
	mux.HandleFunc("PUT /api/workspace", func(w http.ResponseWriter, r *http.Request) {
		var doc model.WorkspaceDocument
		if !decode(w, r, &doc) {
			return
		}
		result, err := workspace.Save(r.Context(), doc)
		respond(w, result, err)
	})
	mux.HandleFunc("POST /api/workspace/check-alerts", func(w http.ResponseWriter, r *http.Request) {
		doc, err := workspace.CheckAlerts(r.Context())
		respond(w, doc, err)
	})
	mux.HandleFunc("GET /api/holdings", func(w http.ResponseWriter, r *http.Request) {
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		if page == 0 {
			page = 1
		}
		if page < 1 || page > 100000 {
			send(w, 400, model.APIError{Error: "页码无效"})
			return
		}
		result, err := accounts.Positions(r.Context(), page, 10)
		if err != nil {
			send(w, 400, model.APIError{Error: err.Error()})
			return
		}
		send(w, 200, result)
	})
	mux.HandleFunc("GET /api/history", func(w http.ResponseWriter, r *http.Request) {
		result, err := market.History(r.Context(), r.URL.Query().Get("code"))
		if err != nil {
			send(w, 502, model.APIError{Error: "历史行情不可用：" + err.Error()})
			return
		}
		send(w, 200, result)
	})
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		if _, err := accounts.Get(r.Context()); err != nil {
			send(w, 503, model.APIError{Error: "数据库尚未就绪"})
			return
		}
		send(w, 200, model.Health{OK: true, Runtime: runtime, Storage: storage})
	})
	mux.HandleFunc("GET /api/account", func(w http.ResponseWriter, r *http.Request) {
		doc, err := accounts.Get(r.Context())
		respond(w, doc, err)
	})
	mux.HandleFunc("PUT /api/account", func(w http.ResponseWriter, r *http.Request) {
		var input model.SaveRequest
		if !decode(w, r, &input) {
			return
		}
		doc, err := accounts.Save(r.Context(), input)
		respond(w, doc, err)
	})
	mux.HandleFunc("POST /api/orders", func(w http.ResponseWriter, r *http.Request) {
		var input model.OrderRequest
		if !decode(w, r, &input) {
			return
		}
		result, err := accounts.Order(r.Context(), input)
		respond(w, result, err)
	})
	mux.HandleFunc("GET /api/conditional-orders", func(w http.ResponseWriter, r *http.Request) {
		params := r.URL.Query()
		page, err := strconv.Atoi(params.Get("page"))
		if params.Get("page") == "" {
			page, err = 1, nil
		}
		state := params.Get("state")
		if err != nil || page < 1 || page > 100000 || (state != "" && state != "pending" && state != "closed") {
			send(w, 400, model.APIError{Error: "页码或条件单状态无效"})
			return
		}
		result, err := accounts.Conditions(r.Context(), page, state != "closed")
		respond(w, result, err)
	})
	mux.HandleFunc("POST /api/conditional-orders", func(w http.ResponseWriter, r *http.Request) {
		var input model.ConditionalOrderRequest
		if !decode(w, r, &input) {
			return
		}
		result, err := accounts.CreateCondition(r.Context(), input)
		respond(w, result, err)
	})
	mux.HandleFunc("POST /api/conditional-orders/{id}/cancel", func(w http.ResponseWriter, r *http.Request) {
		result, err := accounts.CancelCondition(r.Context(), r.PathValue("id"))
		respond(w, result, err)
	})
	mux.HandleFunc("POST /api/conditional-orders/check", func(w http.ResponseWriter, r *http.Request) {
		result, err := accounts.CheckConditions(r.Context())
		respond(w, result, err)
	})
	mux.HandleFunc("GET /api/trades", func(w http.ResponseWriter, r *http.Request) {
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		if page == 0 {
			page = 1
		}
		size, _ := strconv.Atoi(r.URL.Query().Get("pageSize"))
		if size == 0 {
			size = 25
		}
		side := r.URL.Query().Get("side")
		if page < 1 || page > 100000 || size < 1 || size > 100 || (side != "" && side != "BUY" && side != "SELL") {
			send(w, 400, model.APIError{Error: "分页或交易方向无效"})
			return
		}
		result, err := accounts.Trades(r.Context(), page, size, side)
		respond(w, result, err)
	})
	mux.HandleFunc("GET /api/quotes", func(w http.ResponseWriter, r *http.Request) {
		result, err := market.Quotes(r.Context(), strings.Split(r.URL.Query().Get("codes"), ","))
		if err != nil {
			send(w, 502, model.APIError{Error: "公开行情暂不可用：" + err.Error()})
			return
		}
		send(w, 200, result)
	})
	mux.HandleFunc("GET /api/market-rankings/sina", func(w http.ResponseWriter, r *http.Request) {
		params := r.URL.Query()
		page, _ := strconv.Atoi(params.Get("page"))
		size, _ := strconv.Atoi(params.Get("num"))
		rows, err := market.SinaRankings(r.Context(), model.SinaRankingQuery{
			Page: page, Size: size, Sort: params.Get("sort"), Direction: params.Get("asc"), Node: params.Get("node"),
		})
		if errors.Is(err, service.ErrRankingQuery) {
			send(w, 400, model.APIError{Error: err.Error()})
			return
		}
		if err != nil {
			send(w, 502, model.APIError{Error: "新浪行情暂不可用"})
			return
		}
		send(w, 200, rows)
	})
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if r.Method != "GET" {
			origin := r.Header.Get("Origin")
			if origin != "" {
				parsed, err := url.Parse(origin)
				if err != nil || parsed.Host != r.Host {
					send(w, 403, model.APIError{Error: "不接受跨站账本写入"})
					return
				}
			}
		}
		mux.ServeHTTP(w, r)
	})
}
func decode[T model.SaveRequest | model.OrderRequest | model.WorkspaceDocument | model.ConditionalOrderRequest](w http.ResponseWriter, r *http.Request, into *T) bool {
	r.Body = http.MaxBytesReader(w, r.Body, 3*1024*1024)
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(into); err != nil {
		send(w, 400, model.APIError{Error: "请求格式无效或超过 3 MB"})
		return false
	}
	return true
}
func respond[T model.AccountDocument | model.TradePage | model.OrderResult | model.WorkspaceDocument | model.ConditionalPage | model.ConditionalChange | model.ConditionalCheck](w http.ResponseWriter, value T, err error) {
	if err != nil {
		status := 400
		if errors.Is(err, service.ErrConflict) || errors.Is(err, service.ErrWorkspaceConflict) {
			status = 409
		}
		send(w, status, model.APIError{Error: err.Error()})
		return
	}
	send(w, 200, value)
}
func send[T model.AccountDocument | model.TradePage | model.OrderResult | model.QuoteBatch | model.APIError | model.Health | model.HistoryBatch | model.PositionPage | []model.SinaRankingRow | model.WorkspaceDocument | model.ConditionalPage | model.ConditionalChange | model.ConditionalCheck](w http.ResponseWriter, status int, value T) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}
