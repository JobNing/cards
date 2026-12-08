package main

import (
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"net/http"
	"strings"
)

const followReward = 10
const publishReward = 5

type followMission struct {
	Platform string `json:"platform"`
	Name     string `json:"name"`
	URL      string `json:"url"`
	QR       string `json:"qr"`
	Reward   int    `json:"reward"`
	Code     string `json:"code"`
	Granted  bool   `json:"granted"`
}

func followMissions() []followMission {
	return []followMission{
		{Platform: "douyin", Name: "抖音", URL: "https://v.douyin.com/VWnSG0rG1dc/", QR: "/assets/qr/douyin.png", Reward: followReward},
		{Platform: "redbook", Name: "小红书", URL: "https://xhslink.cn/o/2zdIc1t37T0", QR: "/assets/qr/xiaohongshu.png", Reward: followReward},
	}
}

func setupTaskRewards() error {
	for _, query := range []string{
		`CREATE TABLE IF NOT EXISTS follow_missions(user_id BIGINT NOT NULL,platform VARCHAR(16) NOT NULL,code VARCHAR(48) NOT NULL UNIQUE,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,granted_at DATETIME NULL,granted_by BIGINT NULL,PRIMARY KEY(user_id,platform),FOREIGN KEY(user_id) REFERENCES users(id)) ENGINE=InnoDB`,
		`CREATE TABLE IF NOT EXISTS card_publish_rewards(card_id BIGINT PRIMARY KEY,user_id BIGINT NOT NULL,reward INT NOT NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,FOREIGN KEY(user_id) REFERENCES users(id),FOREIGN KEY(card_id) REFERENCES words(id)) ENGINE=InnoDB`,
	} {
		if _, err := db.Exec(query); err != nil {
			return err
		}
	}
	return nil
}

func userFollowMissions(uid int64) ([]followMission, error) {
	items := followMissions()
	for i := range items {
		var granted bool
		err := db.QueryRow("SELECT code,granted_at IS NOT NULL FROM follow_missions WHERE user_id=? AND platform=?", uid, items[i].Platform).Scan(&items[i].Code, &granted)
		if err != nil && err != sql.ErrNoRows {
			return nil, err
		}
		items[i].Granted = granted
	}
	return items, nil
}

func generateFollowCode(w http.ResponseWriter, r *http.Request, uid int64) {
	var input struct {
		Platform string `json:"platform"`
	}
	if !body(w, r, &input) {
		return
	}
	prefix := ""
	switch input.Platform {
	case "douyin":
		prefix = "JYDY-"
	case "redbook":
		prefix = "JYXHS-"
	default:
		fail(w, 400, "请选择抖音或小红书任务")
		return
	}
	var raw [12]byte
	if _, err := rand.Read(raw[:]); err != nil {
		fail(w, 500, "口令生成失败")
		return
	}
	code := prefix + strings.ToUpper(hex.EncodeToString(raw[:]))
	if _, err := db.Exec("INSERT INTO follow_missions(user_id,platform,code) VALUES(?,?,?) ON DUPLICATE KEY UPDATE user_id=user_id", uid, input.Platform, code); err != nil {
		fail(w, 500, "口令生成失败")
		return
	}
	items, err := userFollowMissions(uid)
	if err != nil {
		fail(w, 500, "读取口令失败")
		return
	}
	for _, item := range items {
		if item.Platform == input.Platform {
			out(w, 200, item)
			return
		}
	}
}

func adminTaskRewards(w http.ResponseWriter, r *http.Request, adminID int64) {
	if r.Method == "GET" {
		code := strings.TrimSpace(r.URL.Query().Get("code"))
		rows, err := db.Query(`SELECT f.code,f.platform,u.id,u.username,u.nickname,f.granted_at IS NOT NULL,u.disabled,DATE_FORMAT(f.created_at,'%Y-%m-%d %H:%i'),IFNULL(DATE_FORMAT(f.granted_at,'%Y-%m-%d %H:%i'),'') FROM follow_missions f JOIN users u ON u.id=f.user_id WHERE (?='' OR f.code=?) ORDER BY f.granted_at IS NOT NULL,f.created_at DESC LIMIT 200`, code, code)
		if err != nil {
			fail(w, 500, "读取任务失败")
			return
		}
		defer rows.Close()
		items := []map[string]any{}
		for rows.Next() {
			var code, platform, username, nickname, created, grantedAt string
			var uid int64
			var granted, disabled bool
			if err = rows.Scan(&code, &platform, &uid, &username, &nickname, &granted, &disabled, &created, &grantedAt); err != nil {
				fail(w, 500, "读取任务失败")
				return
			}
			items = append(items, map[string]any{"code": code, "platform": platform, "userId": uid, "username": username, "nickname": nickname, "granted": granted, "disabled": disabled, "createdAt": created, "grantedAt": grantedAt})
		}
		if rows.Err() != nil {
			fail(w, 500, "读取任务失败")
			return
		}
		out(w, 200, map[string]any{"items": items})
		return
	}
	if r.Method != "POST" {
		fail(w, 405, "请求方法无效")
		return
	}
	var input struct {
		Code string `json:"code"`
	}
	if !body(w, r, &input) {
		return
	}
	input.Code = strings.TrimSpace(input.Code)
	tx, err := db.Begin()
	if err != nil {
		fail(w, 500, "发奖失败")
		return
	}
	defer tx.Rollback()
	var uid int64
	var granted bool
	err = tx.QueryRow("SELECT user_id,granted_at IS NOT NULL FROM follow_missions WHERE code=? FOR UPDATE", input.Code).Scan(&uid, &granted)
	if err == sql.ErrNoRows {
		fail(w, 404, "口令不存在，请核对用户私信")
		return
	}
	if err != nil {
		fail(w, 500, "发奖失败")
		return
	}
	if granted {
		out(w, 200, map[string]any{"alreadyGranted": true, "reward": 0})
		return
	}
	if err = ensureRewards(tx, uid); err != nil {
		fail(w, 500, "发奖失败")
		return
	}
	if _, err = tx.Exec("UPDATE pack_rewards SET bonus=bonus+? WHERE user_id=?", followReward, uid); err != nil {
		fail(w, 500, "发奖失败")
		return
	}
	if _, err = tx.Exec("UPDATE follow_missions SET granted_at=NOW(),granted_by=? WHERE code=?", adminID, input.Code); err != nil {
		fail(w, 500, "发奖失败")
		return
	}
	if err = tx.Commit(); err != nil {
		fail(w, 500, "发奖失败")
		return
	}
	out(w, 200, map[string]any{"reward": followReward, "alreadyGranted": false})
}

func grantPublishReward(tx *sql.Tx, cardID int64, authorID sql.NullInt64) error {
	if !authorID.Valid {
		return nil
	}
	if err := ensureRewards(tx, authorID.Int64); err != nil {
		return err
	}
	res, err := tx.Exec("INSERT IGNORE INTO card_publish_rewards(card_id,user_id,reward) VALUES(?,?,?)", cardID, authorID.Int64, publishReward)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil || n == 0 {
		return err
	}
	_, err = tx.Exec("UPDATE pack_rewards SET bonus=bonus+? WHERE user_id=?", publishReward, authorID.Int64)
	return err
}
