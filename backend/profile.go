package main

import (
	"bytes"
	"io"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"
)

func updateProfile(w http.ResponseWriter, r *http.Request, uid int64) {
	var v struct {
		Nickname string `json:"nickname"`
		Bio      string `json:"bio"`
	}
	if !body(w, r, &v) {
		return
	}
	nickname := strings.TrimSpace(v.Nickname)
	if n := utf8.RuneCountInString(nickname); n < 1 || n > 16 {
		fail(w, 400, "昵称需 1–16 字")
		return
	}
	bio := strings.TrimSpace(v.Bio)
	if utf8.RuneCountInString(bio) > 80 {
		fail(w, 400, "简介最多 80 字")
		return
	}
	if _, e := db.Exec("UPDATE users SET nickname=?, bio=? WHERE id=?", nickname, bio, uid); e != nil {
		fail(w, 500, "保存资料失败")
		return
	}
	payload, e := publicUser(uid)
	if e != nil {
		fail(w, 500, "读取用户资料失败")
		return
	}
	out(w, 200, payload)
}

func profileOverview(w http.ResponseWriter, uid int64) {
	stats := map[string]int{}
	var joined, nickname string
	var collected, copies, packs, approved, pending, firsts int
	if e := db.QueryRow(`SELECT DATE_FORMAT(u.created_at,'%Y-%m-%d'),
		IFNULL(NULLIF(u.nickname,''),u.username),
		(SELECT COUNT(*) FROM collections WHERE user_id=u.id),
		(SELECT IFNULL(SUM(quantity),0) FROM collections WHERE user_id=u.id),
		(SELECT COUNT(*) FROM packs WHERE user_id=u.id),
		(SELECT COUNT(*) FROM words WHERE author_id=u.id AND status='approved'),
		(SELECT COUNT(*) FROM words WHERE author_id=u.id AND status='pending'),
		(SELECT COUNT(*) FROM words WHERE first_user_id=u.id AND status='approved')
		FROM users u WHERE u.id=?`, uid).Scan(&joined, &nickname, &collected, &copies, &packs, &approved, &pending, &firsts); e != nil {
		fail(w, 500, "读取个人主页失败")
		return
	}
	stats["collected"], stats["copies"], stats["packs"] = collected, copies, packs
	stats["approved"], stats["pending"], stats["firsts"] = approved, pending, firsts
	list := func(query string) ([]map[string]any, error) {
		rows, e := db.Query(query, uid)
		if e != nil {
			return nil, e
		}
		defer rows.Close()
		items := []map[string]any{}
		for rows.Next() {
			var id int64
			var title, body, category, status, rarity, note, phonetic, author, authorBio, finder, city, account string
			var image, share int
			if e = rows.Scan(&id, &title, &body, &category, &status, &rarity, &image, &note, &phonetic, &author, &authorBio, &share, &finder, &city, &account); e != nil {
				return nil, e
			}
			item := map[string]any{"id": id, "title": title, "body": body, "category": category, "status": status, "rarity": rarity, "note": note, "phonetic": phonetic, "author": author, "authorBio": authorBio, "shareProfile": share == 1, "firstFinder": finder, "city": shortRegionPath(city), "socialAccount": account}
			if image == 1 {
				item["image"] = "/api/card-image/" + strconv.FormatInt(id, 10)
			}
			items = append(items, item)
		}
		return items, rows.Err()
	}
	const columns = `SELECT w.id,w.word,w.meaning,b.name,w.status,w.rarity,IF(w.image_data IS NULL,0,1),w.first_note,w.phonetic,
		CASE WHEN au.id IS NULL THEN '广场' WHEN w.share_profile=1 THEN IFNULL(NULLIF(au.nickname,''),au.username) ELSE '未公开' END,
		CASE WHEN w.share_profile=1 THEN IFNULL(au.bio,'') ELSE '' END,
		IFNULL(w.share_profile,0),
		IFNULL(NULLIF(fu.nickname,''),IFNULL(fu.username,'')), COALESCE(NULLIF(w.city_path,''),(SELECT name FROM cities WHERE code=w.city_code),''), IF(w.share_profile=1,w.social_account,'')
		FROM words w JOIN books b ON b.id=w.book_id
		LEFT JOIN users au ON au.id=w.author_id LEFT JOIN users fu ON fu.id=w.first_user_id `
	created, e := list(columns + "WHERE w.author_id=? ORDER BY w.id DESC LIMIT 60")
	if e != nil {
		fail(w, 500, "读取我创建的卡失败")
		return
	}
	found, e := list(columns + "WHERE w.first_user_id=? AND w.status='approved' ORDER BY w.id DESC LIMIT 60")
	if e != nil {
		fail(w, 500, "读取首位发现失败")
		return
	}
	rows, e := db.Query("SELECT id,card_title,card_body,name,status,card_rarity,IF(card_image IS NULL,0,1) FROM category_requests WHERE user_id=? AND card_title<>'' AND status<>'approved' ORDER BY id DESC LIMIT 30", uid)
	if e != nil {
		fail(w, 500, "读取分类申请失败")
		return
	}
	defer rows.Close()
	requests := []map[string]any{}
	for rows.Next() {
		var id int64
		var title, body, category, status, rarity string
		var image int
		if e = rows.Scan(&id, &title, &body, &category, &status, &rarity, &image); e != nil {
			fail(w, 500, "读取分类申请失败")
			return
		}
		item := map[string]any{"id": "request-" + strconv.FormatInt(id, 10), "title": title, "body": body, "category": category, "status": status, "rarity": rarity, "note": "", "phonetic": category, "author": nickname, "firstFinder": "", "newCategory": true}
		if image == 1 {
			item["image"] = "/api/request-image/" + strconv.FormatInt(id, 10)
		}
		requests = append(requests, item)
	}
	created = append(requests, created...)
	out(w, 200, map[string]any{"joined": joined, "stats": stats, "created": created, "firsts": found})
}

func changePassword(w http.ResponseWriter, r *http.Request, uid int64) {
	var v struct {
		CurrentPassword string `json:"currentPassword"`
		NewPassword     string `json:"newPassword"`
	}
	if !body(w, r, &v) {
		return
	}
	if len(v.NewPassword) < 8 || len(v.NewPassword) > 72 {
		fail(w, 400, "新密码需 8–72 字节")
		return
	}
	var hash string
	if e := db.QueryRow("SELECT password_hash FROM users WHERE id=?", uid).Scan(&hash); e != nil {
		fail(w, 500, "修改密码失败")
		return
	}
	if bcrypt.CompareHashAndPassword([]byte(hash), []byte(v.CurrentPassword)) != nil {
		fail(w, 401, "原密码不正确")
		return
	}
	next, e := bcrypt.GenerateFromPassword([]byte(v.NewPassword), bcrypt.DefaultCost)
	if e != nil {
		fail(w, 500, "修改密码失败")
		return
	}
	if _, e = db.Exec("UPDATE users SET password_hash=? WHERE id=?", string(next), uid); e != nil {
		fail(w, 500, "修改密码失败")
		return
	}
	out(w, 200, map[string]bool{"ok": true})
}

func uploadAvatar(w http.ResponseWriter, r *http.Request, uid int64) {
	const maxAvatar = 2 << 20
	r.Body = http.MaxBytesReader(w, r.Body, maxAvatar+8192)
	if e := r.ParseMultipartForm(maxAvatar); e != nil {
		fail(w, 400, "头像需小于 2MB")
		return
	}
	file, _, e := r.FormFile("file")
	if e != nil {
		fail(w, 400, "请选择一张图片")
		return
	}
	defer file.Close()
	data, e := io.ReadAll(io.LimitReader(file, maxAvatar+1))
	if e != nil {
		fail(w, 400, "头像读取失败")
		return
	}
	if len(data) == 0 || len(data) > maxAvatar {
		fail(w, 400, "头像需小于 2MB")
		return
	}
	mime := imageType(data)
	if mime == "" {
		fail(w, 400, "请上传 PNG、JPEG、WEBP 或 GIF")
		return
	}
	if _, e = db.Exec("UPDATE users SET avatar_blob=?, avatar_mime=?, avatar_rev=avatar_rev+1 WHERE id=?", data, mime, uid); e != nil {
		fail(w, 500, "保存头像失败")
		return
	}
	payload, e := publicUser(uid)
	if e != nil {
		fail(w, 500, "读取用户资料失败")
		return
	}
	out(w, 200, payload)
}

func imageType(data []byte) string {
	if len(data) >= 8 && bytes.Equal(data[:8], []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'}) {
		return "image/png"
	}
	if len(data) >= 3 && data[0] == 0xFF && data[1] == 0xD8 && data[2] == 0xFF {
		return "image/jpeg"
	}
	if len(data) >= 6 && (bytes.HasPrefix(data, []byte("GIF87a")) || bytes.HasPrefix(data, []byte("GIF89a"))) {
		return "image/gif"
	}
	if len(data) >= 12 && bytes.Equal(data[:4], []byte("RIFF")) && bytes.Equal(data[8:12], []byte("WEBP")) {
		return "image/webp"
	}
	return ""
}
