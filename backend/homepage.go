package main

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"strings"
	"unicode/utf8"
)

type projectMetric struct {
	ID           string `json:"id"`
	Name         string `json:"name"`
	RevenueCents *int64 `json:"revenueCents"`
	Users        *int64 `json:"users"`
}

type homepageSettings struct {
	TotalRevenueCents *int64          `json:"totalRevenueCents"`
	TotalExpenseCents *int64          `json:"totalExpenseCents"`
	DouyinFollowers   *int64          `json:"douyinFollowers"`
	RedbookFollowers  *int64          `json:"redbookFollowers"`
	Projects          []projectMetric `json:"projects"`
}

func defaultHomepage() homepageSettings {
	return homepageSettings{Projects: []projectMetric{
		{ID: "jiyu", Name: "寄语"},
		{ID: "game1", Name: "微信小游戏 01"},
		{ID: "game2", Name: "微信小游戏 02"},
		{ID: "game3", Name: "微信小游戏 03"},
	}}
}

func migrateHomepage(tx *sql.Tx) error {
	if _, err := tx.Exec(`CREATE TABLE IF NOT EXISTS homepage_settings(id TINYINT PRIMARY KEY, config JSON NOT NULL) ENGINE=InnoDB`); err != nil {
		return err
	}
	data, err := json.Marshal(defaultHomepage())
	if err != nil {
		return err
	}
	_, err = tx.Exec("INSERT IGNORE INTO homepage_settings(id,config) VALUES(1,?)", data)
	return err
}

func readHomepage() (homepageSettings, error) {
	var config homepageSettings
	var raw []byte
	if err := db.QueryRow("SELECT config FROM homepage_settings WHERE id=1").Scan(&raw); err != nil {
		return config, err
	}
	if err := json.Unmarshal(raw, &config); err != nil {
		return config, err
	}
	var users int64
	if err := db.QueryRow("SELECT COUNT(*) FROM users WHERE is_admin=0").Scan(&users); err != nil {
		return config, err
	}
	for i := range config.Projects {
		if config.Projects[i].ID == "jiyu" {
			config.Projects[i].Users = &users
		}
	}
	return config, nil
}

func validHomepage(config homepageSettings) bool {
	validNumber := func(n *int64) bool { return n == nil || (*n >= 0 && *n <= 9000000000000) }
	for _, n := range []*int64{config.TotalRevenueCents, config.TotalExpenseCents, config.DouyinFollowers, config.RedbookFollowers} {
		if !validNumber(n) {
			return false
		}
	}
	expected := map[string]bool{"jiyu": false, "game1": false, "game2": false, "game3": false}
	if len(config.Projects) != len(expected) {
		return false
	}
	for _, p := range config.Projects {
		seen, exists := expected[p.ID]
		if !exists || seen || utf8.RuneCountInString(strings.TrimSpace(p.Name)) < 1 || utf8.RuneCountInString(p.Name) > 40 || !validNumber(p.RevenueCents) || !validNumber(p.Users) {
			return false
		}
		expected[p.ID] = true
	}
	return true
}

func homepage(w http.ResponseWriter, r *http.Request, editable bool) {
	if r.Method == "POST" && editable {
		var config homepageSettings
		if !body(w, r, &config) {
			return
		}
		if !validHomepage(config) {
			fail(w, 400, "请填写有效的项目名称和非负数值")
			return
		}
		for i := range config.Projects {
			config.Projects[i].Name = strings.TrimSpace(config.Projects[i].Name)
			if config.Projects[i].ID == "jiyu" {
				config.Projects[i].Users = nil // Always computed from users, never configured.
			}
		}
		raw, err := json.Marshal(config)
		if err != nil {
			fail(w, 500, "保存失败")
			return
		}
		if _, err = db.Exec("UPDATE homepage_settings SET config=? WHERE id=1", raw); err != nil {
			fail(w, 500, "保存失败")
			return
		}
	} else if r.Method != "GET" {
		fail(w, 405, "请求方法无效")
		return
	}
	config, err := readHomepage()
	if err != nil {
		fail(w, 500, "读取主页配置失败")
		return
	}
	out(w, 200, config)
}
