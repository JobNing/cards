package main

import (
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"math/big"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"golang.org/x/crypto/bcrypt"
)

const dailyPacks = 10
const inviteReward = 20
const cardsPerPack = 5

var tiers = []string{"N", "R", "SR", "SSR", "UR", "LR"}

type drawRules struct {
	Weights      [6]int64 `json:"weights"`
	StepPacks    int64    `json:"stepPacks"`
	QualityStep  int64    `json:"qualityStep"`
	QualityCap   int64    `json:"qualityCap"`
	RepeatStep   int64    `json:"repeatStep"`
	RepeatFloor  int64    `json:"repeatFloor"`
	SoftPityPack int64    `json:"softPityPack"`
	SoftPityStep int64    `json:"softPityStep"`
	HardPityPack int64    `json:"hardPityPack"`
}

func setupRewards() error {
	for _, stmt := range []string{
		"CREATE TABLE IF NOT EXISTS card_id_sequence(id INT PRIMARY KEY, next_id BIGINT NOT NULL) ENGINE=InnoDB",
		"CREATE TABLE IF NOT EXISTS pack_rewards(user_id BIGINT PRIMARY KEY, invite_code CHAR(32) UNIQUE NOT NULL, bonus BIGINT NOT NULL DEFAULT 0, FOREIGN KEY(user_id) REFERENCES users(id)) ENGINE=InnoDB",
		"CREATE TABLE IF NOT EXISTS invites(invitee BIGINT PRIMARY KEY, inviter BIGINT NOT NULL, FOREIGN KEY(invitee) REFERENCES users(id), FOREIGN KEY(inviter) REFERENCES users(id)) ENGINE=InnoDB",
		"CREATE TABLE IF NOT EXISTS draw_settings(id INT PRIMARY KEY, rules JSON NOT NULL) ENGINE=InnoDB",
	} {
		if _, err := db.Exec(stmt); err != nil {
			return err
		}
	}
	if _, err := db.Exec("INSERT INTO card_id_sequence(id,next_id) SELECT 1,COALESCE(MAX(id),0)+1 FROM words ON DUPLICATE KEY UPDATE next_id=GREATEST(next_id,VALUES(next_id))"); err != nil {
		return err
	}
	for _, col := range []struct{ table, name, definition string }{
		{"users", "disabled", "TINYINT NOT NULL DEFAULT 0"},
		{"words", "draw_disabled", "TINYINT NOT NULL DEFAULT 0"},
	} {
		if err := addColumn(db, col.table, col.name, col.definition); err != nil {
			return err
		}
	}
	initial, _ := json.Marshal(drawRules{
		Weights: [6]int64{92910, 6200, 700, 180, 8, 2}, StepPacks: 25,
		QualityStep: 150, QualityCap: 1200, RepeatStep: 25, RepeatFloor: 9000,
		SoftPityPack: 8, SoftPityStep: 1200, HardPityPack: 12,
	})
	if _, err := db.Exec("INSERT IGNORE INTO draw_settings VALUES(1,?)", string(initial)); err != nil {
		return err
	}
	password := os.Getenv("ADMIN_PASSWORD")
	if err := setupTaskRewards(); err != nil {
		return err
	}
	if password == "" {
		return nil
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	if len(password) < 12 {
		return errors.New("ADMIN_PASSWORD 至少 12 字节")
	}
	_, err = db.Exec("INSERT INTO users(username,password_hash,nickname,is_admin) VALUES(?,?,?,1) ON DUPLICATE KEY UPDATE username=username", adminUser(), string(hash), adminUser())
	return err
}

type rewardDB interface {
	QueryRow(string, ...any) *sql.Row
	Exec(string, ...any) (sql.Result, error)
}

func ensureRewards(q rewardDB, uid int64) error {
	var code [16]byte
	if _, err := rand.Read(code[:]); err != nil {
		return err
	}
	_, err := q.Exec("INSERT INTO pack_rewards(user_id,invite_code) VALUES(?,?) ON DUPLICATE KEY UPDATE user_id=user_id", uid, hex.EncodeToString(code[:]))
	return err
}

func packCounts(q rewardDB, uid int64) (total, daily int64, err error) {
	now := time.Now().In(time.FixedZone("UTC+8", 8*3600))
	midnight := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	err = q.QueryRow("SELECT COUNT(*),COALESCE(SUM(created_at>=FROM_UNIXTIME(?) AND created_at<FROM_UNIXTIME(?)),0) FROM packs WHERE user_id=?", midnight.Unix(), midnight.Add(24*time.Hour).Unix(), uid).Scan(&total, &daily)
	return
}

func tasks(w http.ResponseWriter, uid int64) {
	if err := ensureRewards(db, uid); err != nil {
		fail(w, 500, "读取任务失败")
		return
	}
	var code string
	var bonus, count int64
	_, used, err := packCounts(db, uid)
	if err != nil || db.QueryRow("SELECT invite_code,bonus,(SELECT COUNT(*) FROM invites WHERE inviter=?) FROM pack_rewards WHERE user_id=?", uid, uid).Scan(&code, &bonus, &count) != nil {
		fail(w, 500, "读取任务失败")
		return
	}
	missions, err := userFollowMissions(uid)
	var published int64
	if err != nil || db.QueryRow("SELECT COUNT(*) FROM card_publish_rewards WHERE user_id=?", uid).Scan(&published) != nil {
		fail(w, 500, "读取任务失败")
		return
	}
	out(w, 200, map[string]any{"daily": max(0, dailyPacks-used), "bonus": bonus, "code": code, "invites": count, "inviteReward": inviteReward, "followMissions": missions, "publishReward": publishReward, "publishedRewards": published})
}

func registerUser(username, hash, nickname, bio, avatar, invite string) (int64, error) {
	tx, err := db.Begin()
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	var inviter int64
	if invite != "" {
		err = tx.QueryRow("SELECT p.user_id FROM pack_rewards p JOIN users u ON u.id=p.user_id WHERE p.invite_code=? AND u.disabled=0", invite).Scan(&inviter)
		if err != nil {
			return 0, err
		}
	}
	result, err := tx.Exec("INSERT INTO users(username,password_hash,nickname,bio,avatar) VALUES(?,?,?,?,?)", username, hash, nickname, bio, avatar)
	if err != nil {
		return 0, err
	}
	uid, err := result.LastInsertId()
	if err != nil {
		return 0, err
	}
	if inviter != 0 {
		if _, err = tx.Exec("INSERT INTO invites VALUES(?,?)", uid, inviter); err != nil {
			return 0, err
		}
		if _, err = tx.Exec("UPDATE pack_rewards SET bonus=bonus+? WHERE user_id=?", inviteReward, inviter); err != nil {
			return 0, err
		}
	}
	return uid, tx.Commit()
}

func readRules(q rewardDB) (rules drawRules, err error) {
	var raw []byte
	err = q.QueryRow("SELECT rules FROM draw_settings WHERE id=1").Scan(&raw)
	if err == nil {
		err = json.Unmarshal(raw, &rules)
	}
	return
}

func (r drawRules) valid() bool {
	for _, w := range r.Weights {
		if w < 1 || w > 100000 {
			return false
		}
	}
	if r.HardPityPack != 0 && (r.HardPityPack < 2 || r.HardPityPack > 200 ||
		r.SoftPityPack < 1 || r.SoftPityPack >= r.HardPityPack || r.SoftPityStep < 0 || r.SoftPityStep > 10000) {
		return false
	}
	return r.StepPacks >= 1 && r.StepPacks <= 1000000 && r.QualityStep >= 0 && r.QualityStep <= 10000 && r.QualityCap >= 0 && r.QualityCap <= 100000 && r.RepeatStep >= 0 && r.RepeatStep <= 10000 && r.RepeatFloor >= 1 && r.RepeatFloor <= 10000
}

func premium(tier string) bool {
	return tier == "SR" || tier == "SSR" || tier == "UR" || tier == "LR"
}

func drawProgress(w http.ResponseWriter, uid int64, book string) {
	bid, err := strconv.ParseInt(book, 10, 64)
	if err != nil || bid <= 0 {
		fail(w, 400, "分类编号无效")
		return
	}
	rules, err := readRules(db)
	if err != nil {
		fail(w, 500, "读取抽卡配置失败")
		return
	}
	var available, premiumCards int64
	err = db.QueryRow("SELECT COUNT(*),COUNT(CASE WHEN rarity IN ('SR','SSR') THEN 1 END) FROM words WHERE book_id=? AND status='approved' AND draw_disabled=0", bid).Scan(&available, &premiumCards)
	if err != nil {
		fail(w, 500, "读取卡池失败")
		return
	}
	if rules.HardPityPack == 0 || available < cardsPerPack || premiumCards == 0 {
		out(w, 200, map[string]any{"available": false})
		return
	}
	drought, err := lastPremiumDrought(db, uid, bid, rules.HardPityPack-1)
	if err != nil {
		fail(w, 500, "读取保底进度失败")
		return
	}
	remaining := rules.HardPityPack - drought
	out(w, 200, map[string]any{"available": true, "packsUntilGuarantee": remaining, "cardsUntilGuarantee": remaining * cardsPerPack})
}

func lastPremiumDrought(q wordQuerier, uid, bid, limit int64) (int64, error) {
	rows, err := q.Query("SELECT result FROM packs WHERE user_id=? AND book_id=? ORDER BY id DESC LIMIT ?", uid, bid, limit)
	if err != nil {
		return 0, err
	}
	defer rows.Close()
	var count int64
	for rows.Next() {
		var raw []byte
		if err = rows.Scan(&raw); err != nil {
			return 0, err
		}
		var pack struct{ Words []struct{ Rarity string } }
		if err = json.Unmarshal(raw, &pack); err != nil {
			return 0, err
		}
		for _, card := range pack.Words {
			if premium(card.Rarity) {
				return count, nil
			}
		}
		count++
	}
	return count, rows.Err()
}

func (r drawRules) premiumRescueChance(nextPack int64) int64 {
	if r.HardPityPack == 0 || nextPack < r.SoftPityPack {
		return 0
	}
	if nextPack >= r.HardPityPack {
		return 10000
	}
	return min(10000, (nextPack-r.SoftPityPack+1)*r.SoftPityStep)
}

func replaceWithPremium(pool []Word, owned map[int64]bool, rules drawRules, opened, chance int64, last Word) (Word, error) {
	if chance == 0 || premium(last.Rarity) {
		return last, nil
	}
	candidates := make([]Word, 0, 2)
	for _, card := range pool {
		if card.Rarity == "SR" || card.Rarity == "SSR" {
			candidates = append(candidates, card)
		}
	}
	if len(candidates) == 0 {
		return last, nil
	}
	if chance < 10000 {
		roll, err := rand.Int(rand.Reader, big.NewInt(10000))
		if err != nil {
			return last, err
		}
		if roll.Int64() >= chance {
			return last, nil
		}
	}
	card, _, err := drawCard(candidates, owned, rules, opened)
	return card, err
}

func drawCard(pool []Word, owned map[int64]bool, rules drawRules, opened int64) (Word, []Word, error) {
	steps := opened / rules.StepPacks
	boost := min(rules.QualityCap, min(steps, 100000)*rules.QualityStep)
	repeat := max(rules.RepeatFloor, 10000-min(steps, 100000)*rules.RepeatStep)
	var available [6]bool
	ranks := make([]int, len(pool))
	for i, card := range pool {
		for rank, tier := range tiers {
			if card.Rarity == tier {
				ranks[i] = rank
				break
			}
		}
		available[ranks[i]] = true
	}
	var quality [6]int64
	var qualityTotal int64
	for rank, present := range available {
		if present {
			quality[rank] = rules.Weights[rank] * (10000 + boost*int64(rank))
			qualityTotal += quality[rank]
		}
	}
	tierPick, err := rand.Int(rand.Reader, big.NewInt(qualityTotal))
	if err != nil {
		return Word{}, pool, err
	}
	tier := 0
	cursorTier := tierPick.Int64()
	for rank, weight := range quality {
		if cursorTier < weight {
			tier = rank
			break
		}
		cursorTier -= weight
	}
	weights := make([]int64, len(pool))
	var total int64
	for i, c := range pool {
		if ranks[i] != tier {
			continue
		}
		weight := int64(10000)
		if owned[c.ID] {
			weight = repeat
		}
		weights[i] = weight
		total += weight
	}
	n, err := rand.Int(rand.Reader, big.NewInt(total))
	if err != nil {
		return Word{}, pool, err
	}
	cursor := n.Int64()
	for i, weight := range weights {
		if cursor < weight {
			c, rest := dropCard(pool, i)
			return c, rest, nil
		}
		cursor -= weight
	}
	return Word{}, pool, errors.New("invalid draw weight")
}

func manage(w http.ResponseWriter, r *http.Request) {
	if r.Method == "GET" {
		rules, err := readRules(db)
		if err != nil {
			fail(w, 500, "读取配置失败")
			return
		}
		result := map[string]any{"rules": rules}
		queries := map[string]string{
			"users":      "SELECT id,username,nickname,is_admin,disabled FROM users ORDER BY id DESC",
			"cards":      "SELECT w.id,w.book_id,b.name AS category_name,w.word,w.meaning,w.rarity,w.draw_disabled FROM words w JOIN books b ON b.id=w.book_id WHERE w.status='approved' ORDER BY w.book_id,w.id",
			"categories": "SELECT id,name,code,sort_order FROM books WHERE kind='social' ORDER BY sort_order,id",
		}
		for key, query := range queries {
			rows, err := db.Query(query)
			if err != nil {
				fail(w, 500, "读取管理数据失败")
				return
			}
			cols, _ := rows.Columns()
			list := []map[string]string{}
			for rows.Next() {
				values := make([]string, len(cols))
				targets := make([]any, len(cols))
				for i := range values {
					targets[i] = &values[i]
				}
				if err = rows.Scan(targets...); err != nil {
					break
				}
				item := map[string]string{}
				for i, col := range cols {
					item[col] = values[i]
				}
				list = append(list, item)
			}
			rows.Close()
			if err != nil || rows.Err() != nil {
				fail(w, 500, "读取管理数据失败")
				return
			}
			result[key] = list
		}
		out(w, 200, result)
		return
	}
	if r.Method != "POST" {
		fail(w, 405, "请求方法无效")
		return
	}
	var v struct {
		Kind                  string
		ID                    int64
		IDs                   []int64
		Name, Meaning, Rarity string
		Disabled              bool
		Sort                  int
		Rules                 drawRules
	}
	if !body(w, r, &v) {
		return
	}
	var err error
	switch v.Kind {
	case "rules":
		if !v.Rules.valid() {
			fail(w, 400, "概率配置超出允许范围")
			return
		}
		raw, _ := json.Marshal(v.Rules)
		_, err = db.Exec("UPDATE draw_settings SET rules=? WHERE id=1", string(raw))
	case "user":
		_, err = db.Exec("UPDATE users SET disabled=? WHERE id=? AND is_admin=0", v.Disabled, v.ID)
	case "delete-cards":
		if len(v.IDs) == 0 || len(v.IDs) > 5000 {
			fail(w, 400, "请选择 1–5000 张卡片")
			return
		}
		placeholders := make([]string, len(v.IDs))
		args := make([]any, len(v.IDs))
		for i, id := range v.IDs {
			if id <= 0 {
				fail(w, 400, "卡片编号无效")
				return
			}
			placeholders[i] = "?"
			args[i] = id
		}
		_, err = db.Exec("UPDATE words SET status='deleted' WHERE status='approved' AND id IN ("+strings.Join(placeholders, ",")+")", args...)
	case "card":
		if _, ok := clipText(v.Name, 1, 100); !ok || socialWeights[v.Rarity] == 0 {
			fail(w, 400, "卡名或品质无效")
			return
		}
		_, err = db.Exec("UPDATE words SET word=?,meaning=?,rarity=?,draw_disabled=? WHERE id=? AND status='approved'", strings.TrimSpace(v.Name), v.Meaning, v.Rarity, v.Disabled, v.ID)
	case "category":
		if _, ok := clipText(v.Name, 1, 100); !ok {
			fail(w, 400, "分类名称无效")
			return
		}
		_, err = db.Exec("UPDATE books SET name=?,sort_order=? WHERE id=? AND kind='social'", strings.TrimSpace(v.Name), v.Sort, v.ID)
	default:
		fail(w, 400, "管理操作无效")
		return
	}
	if err != nil {
		fail(w, 409, "保存失败，请检查名称是否重复及输入长度")
		return
	}
	out(w, 200, map[string]bool{"ok": true})
}

func drawPool(tx *sql.Tx, uid, bid int64, pool *[]Word) (map[int64]bool, error) {
	rows, err := tx.Query("SELECT w.id,IF(c.word_id IS NULL,0,1) FROM words w LEFT JOIN collections c ON c.word_id=w.id AND c.user_id=? WHERE w.book_id=? AND w.draw_disabled=0 AND w.status='approved'", uid, bid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	eligible := map[int64]bool{}
	for rows.Next() {
		var id int64
		var owned bool
		if err = rows.Scan(&id, &owned); err != nil {
			return nil, err
		}
		eligible[id] = owned
	}
	filtered := (*pool)[:0]
	for _, card := range *pool {
		if _, ok := eligible[card.ID]; ok {
			filtered = append(filtered, card)
		}
	}
	*pool = filtered
	return eligible, rows.Err()
}
