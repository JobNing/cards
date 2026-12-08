package main

import (
	"database/sql"
	"net/http"
	"strings"
	"unicode/utf8"
)

var bugProducts = []string{"寄语 · 社交抽卡", "创业计划", "小游戏", "其他"}

func migrateBoard(tx *sql.Tx) error {
	_, err := tx.Exec(`CREATE TABLE IF NOT EXISTS studio_notes(
		id BIGINT PRIMARY KEY AUTO_INCREMENT,
		kind VARCHAR(8) NOT NULL,
		user_id BIGINT NOT NULL,
		product VARCHAR(40) NOT NULL DEFAULT '',
		body TEXT NOT NULL,
		created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		KEY kind_id(kind, id),
		FOREIGN KEY(user_id) REFERENCES users(id)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`)
	return err
}

func listNotes(w http.ResponseWriter, kind string) {
	rows, err := db.Query(`SELECT n.id, IFNULL(NULLIF(u.nickname,''), u.username), n.product, n.body, DATE_FORMAT(n.created_at, '%Y.%m.%d %H:%i')
		FROM studio_notes n JOIN users u ON u.id=n.user_id
		WHERE n.kind=? ORDER BY n.id DESC LIMIT 80`, kind)
	if err != nil {
		fail(w, 500, "读取失败")
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	for rows.Next() {
		var id int64
		var author, product, body, created string
		if err = rows.Scan(&id, &author, &product, &body, &created); err != nil {
			fail(w, 500, "读取失败")
			return
		}
		items = append(items, map[string]any{"id": id, "author": author, "product": product, "body": body, "createdAt": created})
	}
	if err = rows.Err(); err != nil {
		fail(w, 500, "读取失败")
		return
	}
	out(w, 200, map[string]any{"items": items, "products": bugProducts})
}

func cleanNote(raw string, max int) (string, string) {
	text := strings.TrimSpace(strings.ReplaceAll(strings.ReplaceAll(raw, "\r\n", "\n"), "\r", "\n"))
	if text == "" {
		return "", "请先写一点内容"
	}
	if utf8.RuneCountInString(text) > max {
		return "", "内容太长了"
	}
	for _, r := range text {
		if r < 32 && r != '\n' && r != '\t' {
			return "", "内容里有无法显示的字符"
		}
	}
	return text, ""
}

func postNote(w http.ResponseWriter, r *http.Request, uid int64, kind string) {
	var input struct {
		Product string `json:"product"`
		Body    string `json:"body"`
	}
	if !body(w, r, &input) {
		return
	}
	limit := 400
	product := ""
	if kind == "bug" {
		limit = 500
		product = strings.TrimSpace(input.Product)
		ok := false
		for _, name := range bugProducts {
			if product == name {
				ok = true
				break
			}
		}
		if !ok {
			fail(w, 400, "请选择要反馈的产品")
			return
		}
	}
	text, reason := cleanNote(input.Body, limit)
	if reason != "" {
		fail(w, 400, reason)
		return
	}
	var recent int
	if err := db.QueryRow("SELECT COUNT(*) FROM studio_notes WHERE user_id=? AND kind=? AND created_at>DATE_SUB(NOW(), INTERVAL 1 HOUR)", uid, kind).Scan(&recent); err != nil {
		fail(w, 500, "发布失败")
		return
	}
	if recent >= 8 {
		fail(w, 429, "这一小时发得有点多，稍后再写")
		return
	}
	if _, err := db.Exec("INSERT INTO studio_notes(kind,user_id,product,body) VALUES(?,?,?,?)", kind, uid, product, text); err != nil {
		fail(w, 500, "发布失败")
		return
	}
	listNotes(w, kind)
}
