package service

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/jackson-heylion/stock-market/backend/internal/model"
	"golang.org/x/text/encoding/simplifiedchinese"
	"golang.org/x/text/transform"
	"io"
	"math"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
)

type MarketService struct {
	Client *http.Client /* 带超时的公开行情客户端。 */
}

type tencentHistory struct {
	Code int                    `json:"code"` // 源端业务状态，0 为成功。
	Data map[string]tencentDays `json:"data"` // 按带交易所代码索引的日线。
}
type tencentDays struct {
	Day [][6]string `json:"day"` /* 依次为日期、开、收、高、低、量；源端附加的事件对象不进入日线业务模型。 */
}

func (s *MarketService) History(ctx context.Context, code string) (model.HistoryBatch, error) {
	result := model.HistoryBatch{Bars: []model.DailyBar{}, Source: "腾讯财经", Adjustment: "未复权"}
	sym := code
	if !indexSymbols[code] {
		if !symbol.MatchString(code) {
			return result, fmt.Errorf("证券代码无效")
		}
		sym = "sz" + code
		if strings.HasPrefix(code, "6") {
			sym = "sh" + code
		}
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://web.ifzq.gtimg.cn/appstock/app/kline/kline?param="+sym+",day,,,250", nil)
	if err != nil {
		return result, err
	}
	response, err := s.Client.Do(req)
	if err != nil {
		return result, err
	}
	defer response.Body.Close()
	if response.StatusCode != 200 {
		return result, fmt.Errorf("历史行情返回 HTTP %d", response.StatusCode)
	}
	var envelope tencentHistory
	if err = json.NewDecoder(io.LimitReader(response.Body, 3*1024*1024)).Decode(&envelope); err != nil {
		return result, err
	}
	if envelope.Code != 0 {
		return result, fmt.Errorf("历史行情业务状态异常")
	}
	for _, fields := range envelope.Data[sym].Day {
		if len(fields) < 6 || !validDate(fields[0]) {
			continue
		}
		values := make([]float64, 5)
		valid := true
		for i := range values {
			value, err := strconv.ParseFloat(fields[i+1], 64)
			if err != nil || value < 0 || i < 4 && value == 0 {
				valid = false
			}
			values[i] = value
		}
		if !valid || values[2] < values[0] || values[2] < values[1] || values[3] > values[0] || values[3] > values[1] {
			continue
		}
		result.Bars = append(result.Bars, model.DailyBar{Date: fields[0], Open: values[0], Close: values[1], High: values[2], Low: values[3], Volume: values[4]})
	}
	if len(result.Bars) == 0 {
		return result, fmt.Errorf("没有有效的未复权日线")
	}
	return result, nil
}

var quotePattern = regexp.MustCompile(`v_((?:sh|sz)\d{6})="([^"\r\n]*)"`)
var indexSymbols = map[string]bool{"sh000001": true, "sz399001": true, "sz399006": true, "sh000300": true, "sh000688": true}

func (s *MarketService) Quotes(ctx context.Context, codes []string) (model.QuoteBatch, error) {
	result := model.QuoteBatch{Quotes: []model.Quote{}, Errors: []string{}, ReceivedAt: time.Now().UnixMilli()}
	symbols := []string{}
	requested := map[string]string{}
	if len(codes) == 0 || len(codes) > 100 {
		return result, fmt.Errorf("每次查询 1 到 100 只证券")
	}
	for _, code := range codes {
		sym := code
		if !indexSymbols[code] {
			if !symbol.MatchString(code) {
				return result, fmt.Errorf("证券代码无效")
			}
			prefix := "sz"
			if strings.HasPrefix(code, "6") {
				prefix = "sh"
			}
			sym = prefix + code
		}
		symbols = append(symbols, sym)
		requested[sym] = code
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://qt.gtimg.cn/q="+strings.Join(symbols, ","), nil)
	if err != nil {
		return result, err
	}
	response, err := s.Client.Do(req)
	if err != nil {
		return result, err
	}
	defer response.Body.Close()
	if response.StatusCode != 200 {
		return result, fmt.Errorf("腾讯财经返回 HTTP %d", response.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(transform.NewReader(response.Body, simplifiedchinese.GBK.NewDecoder()), 1024*1024))
	if err != nil {
		return result, err
	}
	for _, match := range quotePattern.FindAllStringSubmatch(string(data), -1) {
		code, ok := requested[match[1]]
		if !ok {
			continue
		}
		fields := strings.Split(match[2], "~")
		if len(fields) < 31 {
			continue
		}
		price, _ := strconv.ParseFloat(fields[3], 64)
		prev, _ := strconv.ParseFloat(fields[4], 64)
		qt, err := time.ParseInLocation("20060102150405", fields[30], shanghai)
		if err != nil || !validPrice(price) || !validPrice(prev) {
			continue
		}
		volumeFactor := 1.0
		if strings.HasPrefix(code, "688") || strings.HasPrefix(code, "689") {
			volumeFactor = .01
		}
		result.Quotes = append(result.Quotes, model.Quote{
			Code: code, Name: strings.TrimSpace(fields[1]), Price: price, PrevClose: prev,
			Open:         tencentQuoteField(fields, 5, 1, .01, 1000000),
			High:         tencentQuoteField(fields, 33, 1, .01, 1000000),
			Low:          tencentQuoteField(fields, 34, 1, .01, 1000000),
			Volume:       tencentQuoteField(fields, 36, volumeFactor, 0, math.MaxFloat64),
			Turnover:     tencentQuoteField(fields, 37, 10000, 0, math.MaxFloat64),
			TurnoverRate: tencentQuoteField(fields, 38, 1, 0, 10000),
			Pct:          (price/prev - 1) * 100, Time: qt.UnixMilli(), ReceivedAt: result.ReceivedAt, Source: "腾讯财经",
		})
	}
	if len(result.Quotes) == 0 {
		return result, fmt.Errorf("源端未返回有效报价")
	}
	return result, nil
}

func tencentQuoteField(fields []string, index int, factor, min, max float64) *float64 {
	if index >= len(fields) {
		return nil
	}
	value, err := strconv.ParseFloat(fields[index], 64)
	scaled := value * factor
	if err != nil || math.IsNaN(scaled) || scaled < min || scaled > max {
		return nil
	}
	return &scaled
}
