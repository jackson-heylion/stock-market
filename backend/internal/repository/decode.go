package repository

import (
	"encoding/json"
	"github.com/jackson-heylion/stock-market/backend/internal/model"
)

func decodeTrade(serialized string) (model.Trade, error) {
	var t model.Trade
	err := json.Unmarshal([]byte(serialized), &t)
	return t, err
}
