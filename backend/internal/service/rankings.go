package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"

	"github.com/jackson-heylion/stock-market/backend/internal/model"
	"golang.org/x/text/encoding/simplifiedchinese"
)

var ErrRankingQuery = errors.New("行情榜单查询参数无效")
var sinaRankingNode = regexp.MustCompile(`^(hs_a|sh_a|sz_a|cyb|kcb|sw1_[0-9]{6})$`)

func (s *MarketService) SinaRankings(ctx context.Context, query model.SinaRankingQuery) ([]model.SinaRankingRow, error) {
	if query.Page < 1 || query.Page > 2000 ||
		(query.Direction != "0" && query.Direction != "1") ||
		!sinaRankingNode.MatchString(query.Node) {
		return nil, ErrRankingQuery
	}
	switch query.Size {
	case 30, 50, 60, 90, 100:
	default:
		return nil, ErrRankingQuery
	}
	switch query.Sort {
	case "changepercent", "trade", "pricechange", "volume", "amount", "turnoverratio", "per", "pb", "mktcap", "code":
	default:
		return nil, ErrRankingQuery
	}
	const endpoint = "https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeData"
	params := url.Values{
		"page": {strconv.Itoa(query.Page)},
		"num":  {strconv.Itoa(query.Size)},
		"sort": {query.Sort},
		"asc":  {query.Direction},
		"node": {query.Node},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint+"?"+params.Encode(), nil)
	if err != nil {
		return nil, err
	}
	response, err := s.Client.Do(req)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("新浪财经返回 HTTP %d", response.StatusCode)
	}
	var raw io.Reader = io.LimitReader(response.Body, 512*1024)
	if !strings.Contains(strings.ToLower(response.Header.Get("Content-Type")), "utf-8") {
		raw = simplifiedchinese.GBK.NewDecoder().Reader(raw)
	}
	rows := make([]model.SinaRankingRow, 0, query.Size)
	if err := json.NewDecoder(raw).Decode(&rows); err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return []model.SinaRankingRow{}, nil
	}
	return rows, nil
}
