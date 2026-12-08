package main

import (
	"database/sql"
	_ "embed"
	"encoding/json"
	"net/http"
)

// City data derived from modood/Administrative-divisions-of-China, dist/pcas-code.json.
// Municipalities are single choices; directly administered counties are selectable individually.
//
//go:embed cities.json
var citySeed []byte

type cityRecord struct {
	Code     string `json:"code"`
	Name     string `json:"name"`
	Province string `json:"province"`
}

func seedCities(tx *sql.Tx) error {
	if _, err := tx.Exec("CREATE TABLE IF NOT EXISTS cities(code VARCHAR(8) PRIMARY KEY,name VARCHAR(80) NOT NULL,province VARCHAR(80) NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"); err != nil {
		return err
	}
	var done int
	if err := tx.QueryRow("SELECT COUNT(*) FROM schema_migrations WHERE version='cities-v1'").Scan(&done); err != nil || done > 0 {
		return err
	}
	var list []cityRecord
	if err := json.Unmarshal(citySeed, &list); err != nil {
		return err
	}
	for _, c := range list {
		if _, err := tx.Exec("INSERT INTO cities(code,name,province) VALUES(?,?,?) ON DUPLICATE KEY UPDATE name=VALUES(name),province=VALUES(province)", c.Code, c.Name, c.Province); err != nil {
			return err
		}
	}
	_, err := tx.Exec("INSERT INTO schema_migrations(version) VALUES('cities-v1')")
	return err
}
func serveCities(w http.ResponseWriter) {
	rows, err := db.Query("SELECT code,name,province FROM cities ORDER BY code")
	if err != nil {
		fail(w, 500, "读取城市失败")
		return
	}
	defer rows.Close()
	list := []cityRecord{}
	for rows.Next() {
		var c cityRecord
		if err = rows.Scan(&c.Code, &c.Name, &c.Province); err != nil {
			fail(w, 500, "读取城市失败")
			return
		}
		list = append(list, c)
	}
	if rows.Err() != nil {
		fail(w, 500, "读取城市失败")
		return
	}
	out(w, 200, list)
}
