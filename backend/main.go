package main

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/go-sql-driver/mysql"
	"golang.org/x/crypto/bcrypt"
	"io"
	"log"
	"math/big"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

var db *sql.DB
var rateMu sync.Mutex
var attempts = map[string][]time.Time{}

type Word struct {
	ID            int64  `json:"id"`
	BookID        int64  `json:"bookId"`
	BuiltIn       bool   `json:"builtIn,omitempty"`
	Serial        string `json:"serial,omitempty"`
	Word          string `json:"word"`
	Phonetic      string `json:"phonetic"`
	Meaning       string `json:"meaning"`
	Example       string `json:"example"`
	Translation   string `json:"translation"`
	Rarity        string `json:"rarity"`
	Author        string `json:"author"`
	City          string `json:"city,omitempty"`
	SocialAccount string `json:"socialAccount,omitempty"`
	AuthorBio     string `json:"authorBio,omitempty"`
	AuthorAvatar  string `json:"authorAvatar,omitempty"`
	Image         string `json:"image,omitempty"`
	ShareProfile  bool   `json:"shareProfile,omitempty"`
	FirstFinder   string `json:"firstFinder"`
	FirstNote     string `json:"firstNote"`
	FirstUserID   int64  `json:"-"`
	MineFirst     bool   `json:"mineFirst"`
}
type Book struct {
	ID          int64           `json:"id"`
	Name        string          `json:"name"`
	Code        string          `json:"code"`
	Description string          `json:"description"`
	Total       int             `json:"total"`
	Animation   json.RawMessage `json:"animation"`
}

func out(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}
func fail(w http.ResponseWriter, status int, s string) { out(w, status, map[string]string{"error": s}) }
func body(w http.ResponseWriter, r *http.Request, v any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, 8192)
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	if d.Decode(v) != nil {
		fail(w, 400, "请求格式错误")
		return false
	}
	return true
}
func adminUser() string {
	if name := strings.TrimSpace(os.Getenv("ADMIN_USER")); name != "" {
		return name
	}
	return "admin"
}
func user(r *http.Request) (int64, string, bool, error) {
	c, e := r.Cookie("word_session")
	if e != nil {
		return 0, "", false, e
	}
	h := sha256.Sum256([]byte(c.Value))
	var id int64
	var name string
	var admin int
	e = db.QueryRow("SELECT u.id,u.username,u.is_admin FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>NOW() AND u.disabled=0", hex.EncodeToString(h[:])).Scan(&id, &name, &admin)
	return id, name, admin == 1, e
}
func session(w http.ResponseWriter, id int64) error {
	b := make([]byte, 32)
	if _, e := rand.Read(b); e != nil {
		return e
	}
	token := hex.EncodeToString(b)
	h := sha256.Sum256([]byte(token))
	_, e := db.Exec("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,DATE_ADD(NOW(),INTERVAL 100 DAY))", hex.EncodeToString(h[:]), id)
	if e == nil {
		http.SetCookie(w, &http.Cookie{Name: "word_session", Value: token, Path: "/", HttpOnly: true, SameSite: http.SameSiteLaxMode, Secure: os.Getenv("COOKIE_SECURE") == "true", MaxAge: 100 * 24 * 3600})
	}
	return e
}

type wordQuerier interface {
	Query(string, ...any) (*sql.Rows, error)
}

func words(book string) ([]Word, error) { return queryWords(db, book) }
func queryWords(q wordQuerier, book string) ([]Word, error) {
	rows, e := q.Query("SELECT w.id,w.book_id,w.word,w.phonetic,w.meaning,w.example,w.translation,w.rarity,IFNULL(au.username,'系统'),IFNULL(au.nickname,''),IFNULL(au.bio,''),IFNULL(w.author_id,0),IFNULL(w.share_profile,0),IFNULL(LEFT(SHA2(w.image_data,256),16),''),IFNULL(fu.username,''),w.first_note,IFNULL(w.first_user_id,0),COALESCE(NULLIF(w.city_path,''),(SELECT name FROM cities WHERE code=w.city_code),''),IF(w.share_profile=1,w.social_account,'') FROM words w LEFT JOIN users au ON au.id=w.author_id LEFT JOIN users fu ON fu.id=w.first_user_id WHERE w.book_id=? AND w.status='approved' ORDER BY w.id", book)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	ws := []Word{}
	serial := 0
	for rows.Next() {
		var v Word
		var nickname, bio string
		var authorID int64
		var share int
		var imageVersion string
		if e = rows.Scan(&v.ID, &v.BookID, &v.Word, &v.Phonetic, &v.Meaning, &v.Example, &v.Translation, &v.Rarity, &v.Author, &nickname, &bio, &authorID, &share, &imageVersion, &v.FirstFinder, &v.FirstNote, &v.FirstUserID, &v.City, &v.SocialAccount); e != nil {
			return nil, e
		}
		v.City = shortRegionPath(v.City)
		v.BuiltIn = authorID == 0
		if !v.BuiltIn {
			serial++
			v.Serial = fmt.Sprintf("%03d", serial)
		}
		if authorID > 0 && share == 1 {
			v.ShareProfile = true
			if nickname != "" {
				v.Author = nickname
			}
			v.AuthorBio = bio
			v.AuthorAvatar = fmt.Sprintf("/api/card-author/%d", v.ID)
		} else if authorID > 0 {
			v.Author = "未公开"
		}
		if imageVersion != "" {
			v.Image = fmt.Sprintf("/api/card-image/%d?v=%s", v.ID, imageVersion)
		}
		ws = append(ws, v)
	}
	return ws, rows.Err()
}
func collection(uid int64, book string) (map[string]any, error) {
	owned := map[string]any{}
	recent := []string{}
	rows, e := db.Query("SELECT c.word_id,c.quantity FROM collections c JOIN words w ON w.id=c.word_id WHERE c.user_id=? AND w.book_id=? ORDER BY c.updated_at DESC, c.word_id DESC", uid, book)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		var n int
		if e = rows.Scan(&id, &n); e != nil {
			return nil, e
		}
		owned[id] = map[string]any{"count": n, "foils": []string{}}
		recent = append(recent, id)
	}
	if e = rows.Err(); e != nil {
		return nil, e
	}
	var n int
	e = db.QueryRow("SELECT COUNT(*) FROM packs WHERE user_id=? AND book_id=?", uid, book).Scan(&n)
	return map[string]any{"owned": owned, "recent": recent, "packsOpened": n, "pitySinceUltra": 0}, e
}
func api(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Method == "POST" {
		if o := r.Header.Get("Origin"); o != "" {
			u, e := url.Parse(o)
			if e != nil || u.Host != r.Host {
				fail(w, 403, "请求来源无效")
				return
			}
		}
	}
	p := r.URL.Path
	if p == "/api/homepage" && r.Method == "GET" {
		homepage(w, r, false)
		return
	}
	if p == "/api/register" || p == "/api/login" {
		if r.Method != "POST" {
			fail(w, 405, "请使用 POST")
			return
		}
		rateMu.Lock()
		now := time.Now()
		key := strings.Split(r.RemoteAddr, ":")[0]
		recent := []time.Time{}
		for _, t := range attempts[key] {
			if now.Sub(t) < time.Minute {
				recent = append(recent, t)
			}
		}
		limited := len(recent) >= 20
		attempts[key] = append(recent, now)
		rateMu.Unlock()
		if limited {
			fail(w, 429, "尝试过于频繁，请稍后再试")
			return
		}
		var v struct {
			Username string `json:"username"`
			Password string `json:"password"`
			Nickname string `json:"nickname"`
			Bio      string `json:"bio"`
			Invite   string `json:"invite"`
		}
		if !body(w, r, &v) {
			return
		}
		v.Username = strings.TrimSpace(v.Username)
		if utf8.RuneCountInString(v.Username) < 3 || utf8.RuneCountInString(v.Username) > 32 || len(v.Password) < 8 || len(v.Password) > 72 {
			fail(w, 400, "用户名需 3–32 字，密码需 8–72 字节")
			return
		}
		var id int64
		if p == "/api/register" {
			var reserved bool
			if err := db.QueryRow("SELECT CONVERT(? USING utf8mb4) COLLATE utf8mb4_unicode_ci = CONVERT(? USING utf8mb4) COLLATE utf8mb4_unicode_ci", v.Username, adminUser()).Scan(&reserved); err != nil || reserved {
				fail(w, 400, "用户名不可用")
				return
			}
			hash, e := bcrypt.GenerateFromPassword([]byte(v.Password), bcrypt.DefaultCost)
			if e != nil {
				fail(w, 500, "注册失败")
				return
			}
			nickname := strings.TrimSpace(v.Nickname)
			if nickname == "" {
				nickname = v.Username
			} else if n := utf8.RuneCountInString(nickname); n > 16 {
				fail(w, 400, "昵称需 1–16 字")
				return
			}
			bio := strings.TrimSpace(v.Bio)
			if utf8.RuneCountInString(bio) > 80 {
				fail(w, 400, "简介最多 80 字")
				return
			}
			avatar, e := renderAvatar(v.Username)
			if e != nil {
				fail(w, 500, "头像生成失败")
				return
			}
			id, e = registerUser(v.Username, string(hash), nickname, bio, avatar, v.Invite)
			if e != nil {
				var exists int
				db.QueryRow("SELECT COUNT(*) FROM users WHERE username=?", v.Username).Scan(&exists)
				if errors.Is(e, sql.ErrNoRows) {
					fail(w, 400, "邀请链接无效")
				} else if exists > 0 {
					fail(w, 409, "用户名已被使用")
				} else {
					fail(w, 500, "注册失败")
				}
				return
			}
		} else {
			var hash string
			e := db.QueryRow("SELECT id,password_hash FROM users WHERE username=? AND disabled=0", v.Username).Scan(&id, &hash)
			if e == sql.ErrNoRows && phonePattern(v.Username) {
				e = db.QueryRow("SELECT id,password_hash FROM users WHERE phone=? AND disabled=0", v.Username).Scan(&id, &hash)
			}
			if e != nil || bcrypt.CompareHashAndPassword([]byte(hash), []byte(v.Password)) != nil {
				fail(w, 401, "账号或密码错误")
				return
			}
		}
		if e := session(w, id); e != nil {
			fail(w, 500, "登录失败")
			return
		}
		payload, e := publicUser(id)
		if e != nil {
			fail(w, 500, "读取用户资料失败")
			return
		}
		out(w, 200, payload)
		return
	}
	if strings.HasPrefix(p, "/api/book-animation/") && r.Method == "GET" {
		id := strings.TrimPrefix(p, "/api/book-animation/")
		var data []byte
		var mime string
		if e := db.QueryRow("SELECT image_data,mime_type FROM book_animations WHERE book_id=?", id).Scan(&data, &mime); e != nil {
			http.NotFound(w, r)
			return
		}
		serveCachedImage(w, r, data, mime, true)
		return
	}

	if p == "/api/books" && r.Method == "GET" {
		rows, e := db.Query("SELECT b.id,b.name,b.code,b.description,(SELECT COUNT(*) FROM words w WHERE w.book_id=b.id AND w.status='approved'),a.config,IFNULL(LEFT(SHA2(a.image_data,256),16),'') FROM books b LEFT JOIN book_animations a ON a.book_id=b.id WHERE b.kind='social' ORDER BY b.sort_order, b.id")
		if e != nil {
			fail(w, 500, "读取词库失败")
			return
		}
		defer rows.Close()
		bs := []Book{}
		for rows.Next() {
			var b Book
			var config []byte
			var imageVersion string
			if e := rows.Scan(&b.ID, &b.Name, &b.Code, &b.Description, &b.Total, &config, &imageVersion); e != nil {
				fail(w, 500, "读取词库动画失败")
				return
			}
			if len(config) > 0 && imageVersion != "" {
				var animation map[string]any
				if err := json.Unmarshal(config, &animation); err != nil {
					fail(w, 500, "读取词库动画失败")
					return
				}
				animation["image"] = fmt.Sprintf("/api/book-animation/%d?v=%s", b.ID, imageVersion)
				config, _ = json.Marshal(animation)
			}
			b.Animation = json.RawMessage(config)
			bs = append(bs, b)
		}
		out(w, 200, bs)
		return
	}
	if p == "/api/draw-rules" && r.Method == "GET" {
		rules, err := readRules(db)
		if err != nil {
			fail(w, 500, "读取抽卡配置失败")
			return
		}
		out(w, 200, rules)
		return
	}
	if p == "/api/regions" && r.Method == "GET" {
		serveRegions(w, r)
		return
	}
	if p == "/api/cities" && r.Method == "GET" {
		serveCities(w)
		return
	}
	if p == "/api/categories" && r.Method == "GET" {
		rows, e := db.Query("SELECT id,name FROM books WHERE kind='social' ORDER BY sort_order, id")
		if e != nil {
			fail(w, 500, "读取分类失败")
			return
		}
		defer rows.Close()
		list := []map[string]any{}
		for rows.Next() {
			var id int64
			var name string
			if e = rows.Scan(&id, &name); e != nil {
				fail(w, 500, "读取分类失败")
				return
			}
			list = append(list, map[string]any{"id": id, "name": name})
		}
		out(w, 200, list)
		return
	}
	if p == "/api/sms" && r.Method == "POST" {
		sendSMS(w, r)
		return
	}
	if p == "/api/phone/verify" && r.Method == "POST" {
		verifyPhone(w, r)
		return
	}
	if p == "/api/phone/password" && r.Method == "POST" {
		setPhonePassword(w, r)
		return
	}
	if p == "/api/phone/avatar" && r.Method == "POST" {
		signupAvatar(w, r)
		return
	}
	if p == "/api/phone/finish" && r.Method == "POST" {
		finishPhoneSignup(w, r)
		return
	}
	if p == "/api/ideas" && r.Method == "GET" {
		listNotes(w, "idea")
		return
	}
	if p == "/api/bugs" && r.Method == "GET" {
		listNotes(w, "bug")
		return
	}
	if p == "/api/words" && r.Method == "GET" {
		ws, e := words(r.URL.Query().Get("book"))
		if e != nil {
			fail(w, 500, "读取单词失败")
			return
		}
		if uid, _, _, err := user(r); err == nil {
			for i := range ws {
				ws[i].MineFirst = ws[i].FirstUserID == uid
			}
		}
		out(w, 200, ws)
		return
	}
	if strings.HasPrefix(p, "/api/card-image/") && r.Method == "GET" {
		// Approved card photos are public assets. Pending photos still require
		// the author or administrator, as checked by serveCardImage.
		uid, _, admin, _ := user(r)
		serveCardImage(w, r, uid, admin)
		return
	}
	uid, name, admin, e := user(r)
	if e != nil {
		fail(w, 401, "请先登录账号")
		return
	}
	switch {
	case p == "/api/tasks/follow" && r.Method == "POST":
		generateFollowCode(w, r, uid)
	case p == "/api/admin/task-rewards":
		if !admin {
			fail(w, 403, "需要管理员权限")
			return
		}
		adminTaskRewards(w, r, uid)
	case p == "/api/admin/homepage":
		if !admin {
			fail(w, 403, "需要管理员权限")
			return
		}
		homepage(w, r, true)
	case p == "/api/draw-progress" && r.Method == "GET":
		drawProgress(w, uid, r.URL.Query().Get("book"))
	case p == "/api/tasks" && r.Method == "GET":
		tasks(w, uid)
	case p == "/api/admin/manage":
		if !admin {
			fail(w, 403, "需要管理员权限")
			return
		}
		manage(w, r)
	case p == "/api/me" && r.Method == "GET":
		payload, e := publicUser(uid)
		if e != nil {
			fail(w, 500, "读取用户资料失败")
			return
		}
		out(w, 200, payload)
	case p == "/api/avatar" && r.Method == "GET":
		serveAvatar(w, uid)
	case p == "/api/avatar" && r.Method == "POST":
		uploadAvatar(w, r, uid)
	case p == "/api/me/overview" && r.Method == "GET":
		profileOverview(w, uid)
	case p == "/api/profile" && r.Method == "POST":
		updateProfile(w, r, uid)
	case p == "/api/password" && r.Method == "POST":
		changePassword(w, r, uid)
	case p == "/api/logout" && r.Method == "POST":
		c, _ := r.Cookie("word_session")
		h := sha256.Sum256([]byte(c.Value))
		db.Exec("DELETE FROM sessions WHERE token_hash=?", hex.EncodeToString(h[:]))
		http.SetCookie(w, &http.Cookie{Name: "word_session", Path: "/", MaxAge: -1, HttpOnly: true, SameSite: http.SameSiteLaxMode})
		out(w, 200, map[string]bool{"ok": true})
	case p == "/api/collection" && r.Method == "GET":
		state, e := collection(uid, r.URL.Query().Get("book"))
		if e != nil {
			fail(w, 500, "读取收藏失败")
			return
		}
		out(w, 200, state)
	case p == "/api/draw" && r.Method == "POST":
		var v struct {
			BookID    int64  `json:"bookId"`
			RequestID string `json:"requestId"`
		}
		if !body(w, r, &v) {
			return
		}
		if len(v.RequestID) < 16 || len(v.RequestID) > 64 {
			fail(w, 400, "抽卡请求编号无效")
			return
		}
		draw(w, uid, name, v.BookID, v.RequestID)
	case p == "/api/cards" && r.Method == "POST":
		createCard(w, r, uid)
	case strings.HasPrefix(p, "/api/request-image/") && r.Method == "GET":
		serveRequestImage(w, r, uid, admin)
	case strings.HasPrefix(p, "/api/card-author/") && r.Method == "GET":
		serveCardAuthor(w, r)
	case p == "/api/category-requests" && r.Method == "POST":
		createCategoryRequest(w, r, uid)
	case p == "/api/card-note" && r.Method == "POST":
		saveCardNote(w, r, uid, name)
	case p == "/api/ideas" && r.Method == "POST":
		postNote(w, r, uid, "idea")
	case p == "/api/bugs" && r.Method == "POST":
		postNote(w, r, uid, "bug")
	case p == "/api/admin/queue" && r.Method == "GET":
		if !admin {
			fail(w, 403, "需要审核权限")
			return
		}
		adminQueue(w)
	case p == "/api/admin/category" && r.Method == "POST":
		if !admin {
			fail(w, 403, "需要审核权限")
			return
		}
		reviewCategory(w, r)
	case p == "/api/admin/card" && r.Method == "POST":
		if !admin {
			fail(w, 403, "需要审核权限")
			return
		}
		reviewCard(w, r)
	default:
		fail(w, 404, "接口不存在")
	}
}
func draw(w http.ResponseWriter, uid int64, name string, bid int64, key string) {
	tx, e := db.Begin()
	if e != nil {
		fail(w, 500, "抽卡失败")
		return
	}
	defer tx.Rollback()
	var lock int64
	if e = tx.QueryRow("SELECT id FROM users WHERE id=? FOR UPDATE", uid).Scan(&lock); e != nil {
		fail(w, 500, "抽卡失败")
		return
	}
	var saved string
	e = tx.QueryRow("SELECT result FROM packs WHERE user_id=? AND request_id=?", uid, key).Scan(&saved)
	if e == nil {
		tx.Commit()
		var result any
		json.Unmarshal([]byte(saved), &result)
		out(w, 200, result)
		return
	}
	if !errors.Is(e, sql.ErrNoRows) {
		fail(w, 500, "抽卡失败")
		return
	}
	ws, e := queryWords(tx, stringID(bid))
	if e != nil || len(ws) < cardsPerPack {
		fail(w, 400, "词库至少需要 5 个单词")
		return
	}
	opened, used, e := packCounts(tx, uid)
	if e != nil {
		fail(w, 500, "读取开包次数失败")
		return
	}
	if used >= dailyPacks {
		res, err := tx.Exec("UPDATE pack_rewards SET bonus=bonus-1 WHERE user_id=? AND bonus>0", uid)
		if err != nil {
			fail(w, 500, "扣减开包次数失败")
			return
		}
		if n, _ := res.RowsAffected(); n == 0 {
			fail(w, 429, "今日免费次数已用完，可通过邀请好友获得开包次数")
			return
		}
	}
	rules, e := readRules(tx)
	if e != nil || !rules.valid() {
		fail(w, 500, "读取抽卡配置失败")
		return
	}
	owned, e := drawPool(tx, uid, bid, &ws)
	if e != nil {
		fail(w, 500, "读取卡池失败")
		return
	}
	if len(ws) < cardsPerPack {
		fail(w, 400, "可抽取的卡片至少需要 5 张")
		return
	}
	var rescueChance int64
	if rules.HardPityPack > 0 {
		drought, err := lastPremiumDrought(tx, uid, bid, rules.HardPityPack-1)
		if err != nil {
			fail(w, 500, "读取保底进度失败")
			return
		}
		rescueChance = rules.premiumRescueChance(drought + 1)
	}
	chosen := []Word{}
	for i := 0; i < cardsPerPack; i++ {
		card, rest, e := drawCard(ws, owned, rules, opened)
		if e != nil {
			fail(w, 500, "抽卡失败")
			return
		}
		if i == cardsPerPack-1 && rescueChance > 0 {
			card, e = replaceWithPremium(ws, owned, rules, opened, rescueChance, card)
			if e != nil {
				fail(w, 500, "抽卡失败")
				return
			}
		}
		if premium(card.Rarity) {
			rescueChance = 0
		}
		ws = rest
		chosen = append(chosen, card)
	}
	newIDs := []int64{}
	for i := range chosen {
		v := &chosen[i]
		res, e := tx.Exec("UPDATE words SET first_user_id=? WHERE id=? AND first_user_id IS NULL", uid, v.ID)
		if e != nil {
			fail(w, 500, "记录第一位刷到的人失败")
			return
		}
		if n, _ := res.RowsAffected(); n == 1 {
			v.FirstFinder = name
			v.FirstUserID = uid
			v.MineFirst = true
		} else if v.FirstUserID == uid {
			v.MineFirst = true
		}
		var count int
		e = tx.QueryRow("SELECT quantity FROM collections WHERE user_id=? AND word_id=?", uid, v.ID).Scan(&count)
		if e != nil && !errors.Is(e, sql.ErrNoRows) {
			fail(w, 500, "读取收藏失败")
			return
		}
		if count == 0 {
			newIDs = append(newIDs, v.ID)
		}
		_, e = tx.Exec("INSERT INTO collections(user_id,word_id,quantity,updated_at) VALUES(?,?,1,NOW()) ON DUPLICATE KEY UPDATE quantity=quantity+1, updated_at=NOW()", uid, v.ID)
		if e != nil {
			fail(w, 500, "保存收藏失败")
			return
		}
	}
	result := map[string]any{"words": chosen, "newIds": newIDs}
	b, _ := json.Marshal(result)
	_, e = tx.Exec("INSERT INTO packs(user_id,book_id,request_id,result) VALUES(?,?,?,?)", uid, bid, key, string(b))
	if e != nil {
		fail(w, 500, "保存卡包失败")
		return
	}
	if e = tx.Commit(); e != nil {
		fail(w, 500, "保存卡包失败，请重试")
		return
	}
	out(w, 200, result)
}
func stringID(v int64) string { b, _ := json.Marshal(v); return string(b) }

var socialWeights = map[string]int64{"N": 860, "R": 80, "SR": 30, "SSR": 20, "UR": 7, "LR": 3}

func weightedRarity(total int64, counts map[string]int) (string, error) {
	n, e := rand.Int(rand.Reader, big.NewInt(total))
	if e != nil {
		return "", e
	}
	cursor := n.Int64()
	rarity := "N"
	for _, name := range []string{"N", "R", "SR", "SSR", "UR", "LR"} {
		if counts != nil && counts[name] == 0 {
			continue
		}
		cursor -= socialWeights[name]
		if cursor < 0 {
			rarity = name
			break
		}
	}
	return rarity, nil
}

func dropCard(pool []Word, j int) (Word, []Word) {
	card := pool[j]
	rest := make([]Word, 0, len(pool)-1)
	rest = append(rest, pool[:j]...)
	rest = append(rest, pool[j+1:]...)
	return card, rest
}

func clipText(value string, min, max int) (string, bool) {
	value = strings.TrimSpace(value)
	n := utf8.RuneCountInString(value)
	return value, n >= min && n <= max
}

func createCard(w http.ResponseWriter, r *http.Request, uid int64) {
	const maxImage = 2 << 20
	r.Body = http.MaxBytesReader(w, r.Body, maxImage+(10<<20)+65536)
	if e := r.ParseMultipartForm(maxImage); e != nil {
		fail(w, 400, "提交数据过大，请缩小本次上传内容")
		return
	}
	if r.FormValue("agreed") != "1" {
		fail(w, 400, "请先阅读并同意《卡片发布协议》")
		return
	}
	title, ok := clipText(r.FormValue("title"), 1, 10)
	text := strings.TrimSpace(r.FormValue("body"))
	if !ok || text == "" {
		fail(w, 400, "卡名需要 1–10 个字，正文不能为空")
		return
	}
	var e error
	var bookID int64
	var category, reason string
	share := 0
	applying := strings.TrimSpace(r.FormValue("newCategory")) != ""
	if applying {
		var okName, okReason bool
		category, okName = clipText(r.FormValue("newCategory"), 2, 8)
		reason, okReason = clipText(r.FormValue("reason"), 1, 80)
		if !okName || !okReason {
			fail(w, 400, "分类名 2–8 个字，申请理由 1–80 个字")
			return
		}
		var exists int
		db.QueryRow("SELECT COUNT(*) FROM books WHERE name=? AND kind='social'", category).Scan(&exists)
		if exists > 0 {
			fail(w, 409, "这个分类已经存在，直接选择它就好")
			return
		}
		db.QueryRow("SELECT COUNT(*) FROM category_requests WHERE name=? AND status='pending'", category).Scan(&exists)
		if exists > 0 {
			fail(w, 409, "这个分类正在等待审核")
			return
		}
	} else {
		if bookID, e = strconv.ParseInt(r.FormValue("bookId"), 10, 64); e != nil {
			fail(w, 400, "请选择已开放的分类")
			return
		}
		var kind string
		if e = db.QueryRow("SELECT kind,name FROM books WHERE id=?", bookID).Scan(&kind, &category); e != nil || kind != "social" {
			fail(w, 400, "请选择已开放的分类")
			return
		}
		if category == "社交" && r.FormValue("shareProfile") == "1" {
			share = 1
		}
	}
	var image []byte
	var mime string
	file, _, fileErr := r.FormFile("file")
	if fileErr == nil {
		defer file.Close()
		image, e = io.ReadAll(io.LimitReader(file, maxImage+1))
		if e != nil {
			fail(w, 400, "图片读取失败")
			return
		}
		if len(image) == 0 || len(image) > maxImage {
			fail(w, 400, "图片需小于 2MB")
			return
		}
		mime = imageType(image)
		if mime == "" {
			fail(w, 400, "请上传 PNG、JPEG、WEBP 或 GIF")
			return
		}
	}
	var total int64
	for _, weight := range socialWeights {
		total += weight
	}
	rarity, e := weightedRarity(total, nil)
	if e != nil {
		fail(w, 500, "等级生成失败")
		return
	}
	city, account := "", ""
	if !applying && category == "城市" {
		city = r.FormValue("cityCode")
		if _, e = regionPath(db, city); e != nil {
			fail(w, 400, "请选择有效的省、市、区县、乡镇或村庄")
			return
		}
	}
	if share == 1 {
		var valid bool
		account, valid = clipText(r.FormValue("socialAccount"), 0, 80)
		if !valid {
			fail(w, 400, "社交账号最多 80 个字")
			return
		}
	}
	if applying {
		var imageArg any
		var mimeArg any
		if len(image) > 0 {
			imageArg, mimeArg = image, mime
		}
		res, e := db.Exec("INSERT INTO category_requests(user_id,name,reason,status,card_title,card_body,card_image,card_mime,card_rarity) VALUES(?,?,?,'pending',?,?,?,?,?)", uid, category, reason, title, text, imageArg, mimeArg, rarity)
		if e != nil {
			fail(w, 500, "提交失败")
			return
		}
		requestID, _ := res.LastInsertId()
		out(w, 200, map[string]any{"requestId": requestID, "status": "pending", "rarity": rarity})
		return
	}
	tx, e := db.Begin()
	if e != nil {
		fail(w, 500, "提交失败")
		return
	}
	defer tx.Rollback()
	id, e := insertPendingCard(tx, bookID, uid, title, category, text, share, image, mime, rarity, city, account)
	if e != nil {
		var mysqlError *mysql.MySQLError
		if errors.As(e, &mysqlError) && mysqlError.Number == 1062 {
			fail(w, 409, "这个分类里已经有同名卡片")
		} else {
			log.Printf("创建卡片失败: %v", e)
			fail(w, 500, "提交卡片失败，请稍后重试")
		}
		return
	}
	if e = tx.Commit(); e != nil {
		fail(w, 500, "提交失败")
		return
	}
	out(w, 200, map[string]any{"id": id, "status": "pending", "rarity": rarity})
}

func insertPendingCard(tx *sql.Tx, bookID, uid int64, title, category, text string, share int, image []byte, mime, rarity, city, account string) (int64, error) {
	var id int64
	if e := tx.QueryRow("SELECT next_id FROM card_id_sequence WHERE id=1 FOR UPDATE").Scan(&id); e != nil {
		return 0, e
	}
	if _, e := tx.Exec("UPDATE card_id_sequence SET next_id=next_id+1 WHERE id=1"); e != nil {
		return 0, e
	}
	var imageData any
	if len(image) > 0 {
		imageData = image
	}
	cityPath := ""
	if city != "" {
		var err error
		cityPath, err = regionPath(tx, city)
		if err != nil {
			return 0, err
		}
	}
	_, e := tx.Exec("INSERT INTO words(id,book_id,word,phonetic,meaning,example,translation,rarity,status,author_id,share_profile,image_data,image_mime,agreed_at,city_code,city_path,social_account) VALUES(?,?,?,?,?,'','',?,'pending',?,?,?,?,NOW(),?,?,?)", id, bookID, title, category, text, rarity, uid, share, imageData, mime, city, cityPath, account)
	return id, e
}

func serveRequestImage(w http.ResponseWriter, r *http.Request, uid int64, admin bool) {
	id := strings.TrimPrefix(r.URL.Path, "/api/request-image/")
	var mime string
	var data []byte
	var owner int64
	e := db.QueryRow("SELECT IFNULL(card_mime,''),card_image,user_id FROM category_requests WHERE id=? AND card_image IS NOT NULL", id).Scan(&mime, &data, &owner)
	if e != nil || len(data) == 0 || mime == "" || (!admin && owner != uid) {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", mime)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "private, max-age=3600")
	w.Write(data)
}

func serveCardImage(w http.ResponseWriter, r *http.Request, uid int64, admin bool) {
	id := strings.TrimPrefix(r.URL.Path, "/api/card-image/")
	var mime, status string
	var data []byte
	var authorID sql.NullInt64
	e := db.QueryRow("SELECT image_mime,image_data,status,author_id FROM words WHERE id=? AND image_data IS NOT NULL", id).Scan(&mime, &data, &status, &authorID)
	if e != nil || len(data) == 0 || mime == "" {
		http.NotFound(w, r)
		return
	}
	if status != "approved" && !admin && (!authorID.Valid || authorID.Int64 != uid) {
		http.NotFound(w, r)
		return
	}
	serveCachedImage(w, r, data, mime, status == "approved")
}

func serveCardAuthor(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimPrefix(r.URL.Path, "/api/card-author/")
	var authorID int64
	e := db.QueryRow("SELECT author_id FROM words WHERE id=? AND status='approved' AND share_profile=1 AND author_id IS NOT NULL", id).Scan(&authorID)
	if e != nil {
		http.NotFound(w, r)
		return
	}
	serveAvatar(w, authorID)
}

func createCategoryRequest(w http.ResponseWriter, r *http.Request, uid int64) {
	var v struct {
		Name   string `json:"name"`
		Reason string `json:"reason"`
	}
	if !body(w, r, &v) {
		return
	}
	name, ok := clipText(v.Name, 2, 8)
	reason, okReason := clipText(v.Reason, 1, 80)
	if !ok || !okReason {
		fail(w, 400, "分类名 2–8 字，理由 1–80 字")
		return
	}
	var exists int
	db.QueryRow("SELECT COUNT(*) FROM books WHERE name=?", name).Scan(&exists)
	if exists > 0 {
		fail(w, 409, "这个分类已经存在")
		return
	}
	db.QueryRow("SELECT COUNT(*) FROM category_requests WHERE name=? AND status='pending'", name).Scan(&exists)
	if exists > 0 {
		fail(w, 409, "这个分类正在等待审核")
		return
	}
	if _, e := db.Exec("INSERT INTO category_requests(user_id,name,reason,status) VALUES(?,?,?,'pending')", uid, name, reason); e != nil {
		fail(w, 500, "提交失败")
		return
	}
	out(w, 200, map[string]string{"status": "pending"})
}

func saveCardNote(w http.ResponseWriter, r *http.Request, uid int64, name string) {
	var v struct {
		ID      int64  `json:"id"`
		Message string `json:"message"`
	}
	if !body(w, r, &v) {
		return
	}
	message, ok := clipText(v.Message, 1, 80)
	if !ok {
		fail(w, 400, "留言需要 1–80 个字")
		return
	}
	res, e := db.Exec("UPDATE words SET first_note=? WHERE id=? AND first_user_id=? AND status='approved' AND first_note=''", message, v.ID, uid)
	if e != nil {
		fail(w, 500, "留言失败")
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		fail(w, 403, "只有第一个刷到这张卡的人可以留一次言")
		return
	}
	out(w, 200, map[string]any{"firstNote": message, "firstFinder": name, "mineFirst": true})
}

func adminQueue(w http.ResponseWriter) {
	categories := []map[string]any{}
	rows, e := db.Query("SELECT r.id,r.name,r.reason,u.username,r.card_title,r.card_body,IF(r.card_image IS NULL,0,1) FROM category_requests r JOIN users u ON u.id=r.user_id WHERE r.status='pending' ORDER BY r.id")
	if e != nil {
		fail(w, 500, "读取审核列表失败")
		return
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		var name, reason, user, cardTitle, cardBody string
		var hasImage int
		if e = rows.Scan(&id, &name, &reason, &user, &cardTitle, &cardBody, &hasImage); e != nil {
			fail(w, 500, "读取审核列表失败")
			return
		}
		item := map[string]any{"id": id, "name": name, "reason": reason, "user": user, "cardTitle": cardTitle, "cardBody": cardBody}
		if hasImage == 1 {
			item["cardImage"] = fmt.Sprintf("/api/request-image/%d", id)
		}
		categories = append(categories, item)
	}
	cards := []map[string]any{}
	cardRows, e := db.Query("SELECT w.id,w.word,w.meaning,b.name,u.username,w.share_profile,IF(w.image_data IS NULL,0,1),w.rarity FROM words w JOIN books b ON b.id=w.book_id JOIN users u ON u.id=w.author_id WHERE w.status='pending' ORDER BY w.id")
	if e != nil {
		fail(w, 500, "读取审核列表失败")
		return
	}
	defer cardRows.Close()
	for cardRows.Next() {
		var id int64
		var title, body, category, user, rarity string
		var share int
		var hasImage int
		if e = cardRows.Scan(&id, &title, &body, &category, &user, &share, &hasImage, &rarity); e != nil {
			fail(w, 500, "读取审核列表失败")
			return
		}
		item := map[string]any{"id": id, "title": title, "body": body, "category": category, "user": user, "rarity": rarity, "shareProfile": share == 1}
		if hasImage == 1 {
			item["image"] = fmt.Sprintf("/api/card-image/%d", id)
		}
		cards = append(cards, item)
	}
	out(w, 200, map[string]any{"categories": categories, "cards": cards})
}

func reviewCategory(w http.ResponseWriter, r *http.Request) {
	var v struct {
		ID     int64  `json:"id"`
		Action string `json:"action"`
	}
	if !body(w, r, &v) {
		return
	}
	if v.Action != "approve" && v.Action != "reject" {
		fail(w, 400, "请选择通过或拒绝")
		return
	}
	tx, e := db.Begin()
	if e != nil {
		fail(w, 500, "审核失败")
		return
	}
	defer tx.Rollback()
	var name, reason, status, cardTitle, cardBody, cardMime, cardRarity string
	var cardImage []byte
	var requester int64
	if e = tx.QueryRow("SELECT name,reason,status,user_id,card_title,card_body,card_image,IFNULL(card_mime,''),card_rarity FROM category_requests WHERE id=? FOR UPDATE", v.ID).Scan(&name, &reason, &status, &requester, &cardTitle, &cardBody, &cardImage, &cardMime, &cardRarity); e != nil || status != "pending" {
		fail(w, 404, "没有这条待审核分类")
		return
	}
	if v.Action == "reject" {
		if _, e = tx.Exec("UPDATE category_requests SET status='rejected' WHERE id=?", v.ID); e != nil {
			fail(w, 500, "审核失败")
			return
		}
		tx.Commit()
		out(w, 200, map[string]string{"status": "rejected"})
		return
	}
	var bookID int64
	if e = tx.QueryRow("SELECT COALESCE(MAX(id),112)+1 FROM books").Scan(&bookID); e != nil {
		fail(w, 500, "审核失败")
		return
	}
	code := fmt.Sprintf("C%d", bookID)
	if _, e = tx.Exec("INSERT INTO books(id,name,code,description,kind) VALUES(?,?,?,?, 'social')", bookID, name, code, reason); e != nil {
		fail(w, 409, "这个分类已经存在")
		return
	}
	file, config := socialMascot(name, bookID)
	data, e := mascotFiles.ReadFile("mascots/" + file)
	if e != nil {
		fail(w, 500, "审核失败")
		return
	}
	if _, e = tx.Exec("INSERT INTO book_animations(book_id,image_data,mime_type,config) VALUES(?,?,'image/png',?)", bookID, data, config); e != nil {
		fail(w, 500, "审核失败")
		return
	}
	if cardTitle != "" {
		if _, e = insertPendingCard(tx, bookID, requester, cardTitle, name, cardBody, 0, cardImage, cardMime, cardRarity, "", ""); e != nil {
			fail(w, 500, "审核失败")
			return
		}
	}
	if _, e = tx.Exec("UPDATE category_requests SET status='approved' WHERE id=?", v.ID); e != nil {
		fail(w, 500, "审核失败")
		return
	}
	if e = tx.Commit(); e != nil {
		fail(w, 500, "审核失败")
		return
	}
	out(w, 200, map[string]any{"status": "approved", "bookId": bookID})
}

func reviewCard(w http.ResponseWriter, r *http.Request) {
	var v struct {
		ID     int64  `json:"id"`
		Action string `json:"action"`
		Rarity string `json:"rarity"`
	}
	if !body(w, r, &v) {
		return
	}
	if v.Action == "reject" {
		res, e := db.Exec("UPDATE words SET status='rejected' WHERE id=? AND status='pending'", v.ID)
		if e != nil {
			fail(w, 500, "审核失败")
			return
		}
		if n, _ := res.RowsAffected(); n == 0 {
			fail(w, 404, "没有这张待审核卡片")
			return
		}
		out(w, 200, map[string]string{"status": "rejected"})
		return
	}
	if v.Action != "approve" {
		fail(w, 400, "请选择通过或拒绝")
		return
	}
	tx, e := db.Begin()
	if e != nil {
		fail(w, 500, "审核失败")
		return
	}
	defer tx.Rollback()
	var authorID sql.NullInt64
	var status string
	if e = tx.QueryRow("SELECT author_id,status FROM words WHERE id=? FOR UPDATE", v.ID).Scan(&authorID, &status); e != nil || status != "pending" {
		fail(w, 404, "没有这张待审核卡片")
		return
	}
	res, e := tx.Exec("UPDATE words SET status='approved' WHERE id=? AND status='pending'", v.ID)
	if e != nil {
		fail(w, 500, "审核失败")
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		fail(w, 404, "没有这张待审核卡片")
		return
	}
	if e = grantPublishReward(tx, v.ID, authorID); e != nil {
		fail(w, 500, "发放发布奖励失败")
		return
	}
	if e = tx.Commit(); e != nil {
		fail(w, 500, "审核失败")
		return
	}
	out(w, 200, map[string]any{"status": "approved", "publishReward": publishReward})
}

func main() {
	dsn := os.Getenv("MYSQL_DSN")
	if dsn == "" {
		dsn = "wordprism:wordprism_local@tcp(127.0.0.1:3307)/wordprism?charset=utf8mb4&parseTime=true"
	}
	var e error
	db, e = sql.Open("mysql", dsn)
	if e != nil {
		log.Fatal(e)
	}
	db.SetMaxOpenConns(10)
	db.SetConnMaxLifetime(3 * time.Minute)
	if e = db.Ping(); e != nil {
		log.Fatal("MySQL 连接失败: ", e)
	}
	if e = migrate(); e != nil {
		log.Fatal(e)
	}
	if e = setupRewards(); e != nil {
		log.Fatal(e)
	}
	root := os.Getenv("WEB_ROOT")
	if root == "" {
		root = ".."
	}
	root, _ = filepath.Abs(root)
	webRoot = root
	if e = fillAvatars(); e != nil {
		log.Fatal(e)
	}
	http.HandleFunc("/api/", api)
	http.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		p := filepath.Clean(r.URL.Path)
		if p != "/" && p != "/index.html" && p != "/cards.html" && p != "/admin.html" && !strings.HasPrefix(p, "/src/") && !strings.HasPrefix(p, "/assets/") {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-cache")
		if strings.HasPrefix(p, "/assets/") {
			w.Header().Set("Cache-Control", "public, max-age=86400, stale-while-revalidate=604800")
		}
		http.FileServer(http.Dir(root)).ServeHTTP(w, r)
	})
	addr := os.Getenv("ADDR")
	if addr == "" {
		addr = "127.0.0.1:4180"
	}
	log.Print("Word Prism ready: http://", addr)
	s := &http.Server{Addr: addr, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 20 * time.Second, IdleTimeout: 60 * time.Second}
	log.Fatal(s.ListenAndServe())
}
