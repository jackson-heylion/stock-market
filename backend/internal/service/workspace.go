package service

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackson-heylion/stock-market/backend/internal/model"
	"github.com/jackson-heylion/stock-market/backend/internal/repository"
)

var ErrWorkspaceConflict = errors.New("研究资料已被其他页面更新，请刷新后重试")

type WorkspaceService struct {
	repo   *repository.WorkspaceRepository
	quotes QuoteProvider
	now    func() time.Time
}

func NewWorkspace(repo *repository.WorkspaceRepository, quotes QuoteProvider) *WorkspaceService {
	return &WorkspaceService{repo: repo, quotes: quotes, now: time.Now}
}

func (s *WorkspaceService) Get(ctx context.Context) (model.WorkspaceDocument, error) {
	return s.repo.Get(ctx)
}

func validResearchSymbol(item model.ResearchSymbol) bool {
	return symbol.MatchString(item.Code) && strings.TrimSpace(item.Name) != "" && utf8.RuneCountInString(item.Name) <= 60
}

func validateWorkspace(profile model.WorkspaceProfile) error {
	if profile.Lists == nil || profile.Alerts == nil || profile.Reviews == nil {
		return errors.New("缺少研究资料分区")
	}
	listIDs := make(map[string]bool, len(profile.Lists))
	for _, list := range profile.Lists {
		if !requestID.MatchString(list.ID) || listIDs[list.ID] || strings.TrimSpace(list.Name) == "" || utf8.RuneCountInString(list.Name) > 24 || list.Symbols == nil {
			return errors.New("自选分组无效")
		}
		listIDs[list.ID] = true
		codes := make(map[string]bool, len(list.Symbols))
		for _, item := range list.Symbols {
			if !validResearchSymbol(item) || codes[item.Code] {
				return errors.New("分组中有无效或重复证券")
			}
			codes[item.Code] = true
		}
	}
	alertIDs := make(map[string]bool, len(profile.Alerts))
	for _, alert := range profile.Alerts {
		if !requestID.MatchString(alert.ID) || alertIDs[alert.ID] || !validResearchSymbol(alert.Symbol) ||
			!validPrice(alert.Target) || (alert.Direction != "above" && alert.Direction != "below") {
			return errors.New("到价规则无效")
		}
		alertIDs[alert.ID] = true
	}
	reviewKeys := make(map[string]bool, len(profile.Reviews))
	for _, review := range profile.Reviews {
		if strings.TrimSpace(review.Key) == "" || reviewKeys[review.Key] || utf8.RuneCountInString(review.Text) > 1500 ||
			(review.Text == "" && len(review.Tags) == 0) || len(review.Tags) > 6 {
			return errors.New("成交笔记无效")
		}
		reviewKeys[review.Key] = true
		for _, tag := range review.Tags {
			if strings.TrimSpace(tag) == "" || utf8.RuneCountInString(tag) > 16 {
				return errors.New("成交标签无效")
			}
		}
	}
	return nil
}

func (s *WorkspaceService) Save(ctx context.Context, input model.WorkspaceDocument) (model.WorkspaceDocument, error) {
	if err := validateWorkspace(input.Profile); err != nil {
		return model.WorkspaceDocument{}, err
	}
	current, err := s.Get(ctx)
	if err != nil {
		return current, err
	}
	if current.Revision != input.Revision {
		return current, ErrWorkspaceConflict
	}
	prior := make(map[string]model.PriceAlert, len(current.Profile.Alerts))
	for _, alert := range current.Profile.Alerts {
		prior[alert.ID] = alert
	}
	createdAt := s.now().UnixMilli()
	for i := range input.Profile.Alerts {
		alert := &input.Profile.Alerts[i]
		old, exists := prior[alert.ID]
		// 客户端可以变更规则和已读状态，触发价格与时点由服务端核验。
		if exists && old.Symbol.Code == alert.Symbol.Code && old.Direction == alert.Direction && old.Target == alert.Target {
			alert.CreatedAt = old.CreatedAt
			alert.Trigger = old.Trigger
			alert.Seen = old.Trigger != nil && (old.Seen || alert.Seen)
		} else {
			alert.CreatedAt = createdAt
			alert.Trigger = nil
			alert.Seen = false
		}
	}
	return s.persist(ctx, input)
}

func (s *WorkspaceService) persist(ctx context.Context, doc model.WorkspaceDocument) (model.WorkspaceDocument, error) {
	payload, err := json.Marshal(doc.Profile)
	if err != nil {
		return doc, err
	}
	if len(payload) > 2*1024*1024-1024 {
		return doc, errors.New("研究资料超出数据库单条记录容量")
	}
	ok, err := s.repo.Save(ctx, string(payload), doc.Revision)
	if err != nil {
		return doc, err
	}
	if !ok {
		return doc, ErrWorkspaceConflict
	}
	doc.Revision++
	return doc, nil
}

func (s *WorkspaceService) CheckAlerts(ctx context.Context) (model.WorkspaceDocument, error) {
	doc, err := s.Get(ctx)
	if err != nil || !isOpen(s.now()) {
		return doc, err
	}
	codes := []string{}
	unique := map[string]bool{}
	for _, alert := range doc.Profile.Alerts {
		if alert.Trigger == nil && !unique[alert.Symbol.Code] {
			unique[alert.Symbol.Code] = true
			codes = append(codes, alert.Symbol.Code)
		}
	}
	if len(codes) == 0 {
		return doc, nil
	}
	quotations := make(map[string]model.Quote, len(codes))
	for start := 0; start < len(codes); start += 100 {
		batch, quoteErr := s.quotes.Quotes(ctx, codes[start:min(start+100, len(codes))])
		if quoteErr != nil {
			err = quoteErr
			continue
		}
		for _, quote := range batch.Quotes {
			quotations[quote.Code] = quote
		}
	}
	if len(quotations) == 0 && err != nil {
		return doc, errors.New("暂不可核验到价提醒")
	}
	now := s.now()
	for attempt := 0; attempt < 2; attempt++ {
		if !applyAlertQuotes(&doc.Profile, quotations, now) {
			return doc, nil
		}
		if updated, err := s.persist(ctx, doc); !errors.Is(err, ErrWorkspaceConflict) {
			return updated, err
		}
		doc, err = s.Get(ctx)
		if err != nil {
			return doc, err
		}
	}
	return doc, ErrWorkspaceConflict
}

func applyAlertQuotes(profile *model.WorkspaceProfile, quotes map[string]model.Quote, now time.Time) bool {
	if !isOpen(now) {
		return false
	}
	changed := false
	for i := range profile.Alerts {
		alert := &profile.Alerts[i]
		q, ok := quotes[alert.Symbol.Code]
		if alert.Trigger != nil || !ok || !validPrice(q.Price) || q.Source == "" || q.Time < alert.CreatedAt ||
			q.Time > now.UnixMilli() || now.UnixMilli()-q.Time > 60000 || !isOpen(time.UnixMilli(q.Time)) {
			continue
		}
		if alert.Direction == "above" && q.Price >= alert.Target || alert.Direction == "below" && q.Price <= alert.Target {
			alert.Trigger = &model.AlertTrigger{Price: q.Price, Time: q.Time, Source: q.Source}
			alert.Seen = false
			changed = true
		}
	}
	return changed
}
