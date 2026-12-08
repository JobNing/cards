package main

import (
	"database/sql"
	"embed"
	_ "embed"
	"encoding/json"
	"fmt"
)

//go:embed seed.json
var seed []byte

//go:embed mascots/*.png
var mascotFiles embed.FS

func migrate() error {
	for _, q := range []string{
		`CREATE TABLE IF NOT EXISTS users(id BIGINT PRIMARY KEY AUTO_INCREMENT,username VARCHAR(32) NOT NULL UNIQUE,password_hash VARCHAR(100) NOT NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
		`CREATE TABLE IF NOT EXISTS sessions(token_hash CHAR(64) PRIMARY KEY,user_id BIGINT NOT NULL,expires_at DATETIME NOT NULL,FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE) ENGINE=InnoDB`,
		`CREATE TABLE IF NOT EXISTS books(id BIGINT PRIMARY KEY,name VARCHAR(100) NOT NULL,code VARCHAR(32) NOT NULL UNIQUE,description TEXT NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
		`CREATE TABLE IF NOT EXISTS book_animations(book_id BIGINT PRIMARY KEY,image_data MEDIUMBLOB NOT NULL,mime_type VARCHAR(40) NOT NULL,config JSON NOT NULL,FOREIGN KEY(book_id) REFERENCES books(id)) ENGINE=InnoDB`,
		`CREATE TABLE IF NOT EXISTS schema_migrations(version VARCHAR(50) PRIMARY KEY) ENGINE=InnoDB`,
		`CREATE TABLE IF NOT EXISTS words(id BIGINT PRIMARY KEY,book_id BIGINT NOT NULL,word VARCHAR(100) NOT NULL,phonetic VARCHAR(100) NOT NULL,meaning TEXT NOT NULL,example TEXT NOT NULL,translation TEXT NOT NULL,rarity VARCHAR(16) NOT NULL,UNIQUE KEY book_word(book_id,word),FOREIGN KEY(book_id) REFERENCES books(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
		`CREATE TABLE IF NOT EXISTS collections(user_id BIGINT NOT NULL,word_id BIGINT NOT NULL,quantity INT NOT NULL DEFAULT 1,PRIMARY KEY(user_id,word_id),FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,FOREIGN KEY(word_id) REFERENCES words(id)) ENGINE=InnoDB`,
		`CREATE TABLE IF NOT EXISTS packs(id BIGINT PRIMARY KEY AUTO_INCREMENT,user_id BIGINT NOT NULL,book_id BIGINT NOT NULL,request_id VARCHAR(64) NOT NULL,result JSON NOT NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,UNIQUE KEY request_once(user_id,request_id),FOREIGN KEY(user_id) REFERENCES users(id),FOREIGN KEY(book_id) REFERENCES books(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
	} {
		if _, e := db.Exec(q); e != nil {
			return e
		}
	}
	var data struct {
		Books []Book `json:"books"`
		Words []Word `json:"words"`
	}
	if e := json.Unmarshal(seed, &data); e != nil {
		return e
	}
	tx, e := db.Begin()
	if e != nil {
		return e
	}
	defer tx.Rollback()
	for _, b := range data.Books {
		if _, e = tx.Exec("INSERT IGNORE INTO books(id,name,code,description) VALUES(?,?,?,?)", b.ID, b.Name, b.Code, b.Description); e != nil {
			return e
		}
	}
	var cardsCleared int
	if e = tx.QueryRow("SELECT COUNT(*) FROM schema_migrations WHERE version='card-data-cleared'").Scan(&cardsCleared); e != nil {
		return e
	}
	if cardsCleared == 0 {
		for _, w := range data.Words {
			if _, e = tx.Exec("INSERT IGNORE INTO words(id,book_id,word,phonetic,meaning,example,translation,rarity) VALUES(?,?,?,?,?,?,?,?)", w.ID, w.BookID, w.Word, w.Phonetic, w.Meaning, w.Example, w.Translation, w.Rarity); e != nil {
				return e
			}
		}
	}

	var version int
	if e = tx.QueryRow("SELECT COUNT(*) FROM schema_migrations WHERE version='v3-word-tiers'").Scan(&version); e != nil {
		return e
	}
	if version == 0 {
		if _, e = tx.Exec("UPDATE words SET rarity=CASE rarity WHEN 'common' THEN 'N' WHEN 'rare' THEN 'R' WHEN 'holo' THEN 'SR' WHEN 'ultra' THEN 'SSR' WHEN 'secret' THEN 'LR' ELSE rarity END"); e != nil {
			return e
		}
		if _, e = tx.Exec("UPDATE words SET rarity='UR' WHERE id IN (111,211) AND book_id IN (1,2)"); e != nil {
			return e
		}
		if _, e = tx.Exec("INSERT INTO schema_migrations(version) VALUES('v3-word-tiers')"); e != nil {
			return e
		}
	}

	if e = tx.QueryRow("SELECT COUNT(*) FROM schema_migrations WHERE version='v4-sample-ssr'").Scan(&version); e != nil {
		return e
	}
	if version == 0 {
		if _, e = tx.Exec("UPDATE words SET rarity='SSR' WHERE id IN (110,210) AND book_id IN (1,2)"); e != nil {
			return e
		}
		if _, e = tx.Exec("INSERT INTO schema_migrations(version) VALUES('v4-sample-ssr')"); e != nil {
			return e
		}
	}
	configs := []struct {
		ID           int
		File, Config string
	}{
		{1, "primary.png", `{"name":"棱镜星灵","image":"/api/book-animation/1","motion":"float","duration":3.8,"eyeLeft":{"x":37.5,"y":45.5,"size":7.4},"eyeRight":{"x":54.5,"y":44.5,"size":7.4},"mouth":{"x":46.2,"y":52.5,"width":7.2},"sweat":{"x":63,"y":34,"width":6.2}}`},
		{2, "cet4.png", `{"name":"星环学者","image":"/api/book-animation/2","motion":"orbit","duration":5.2,"eyeLeft":{"x":39,"y":49.5,"size":7.4},"eyeRight":{"x":54,"y":48.5,"size":7.4},"mouth":{"x":46.8,"y":56.8,"width":6.8},"sweat":{"x":63,"y":34,"width":6.2}}`},
		{3, "sprout.png", `{"name": "芽芽", "image": "/api/book-animation/3", "motion": "float", "duration": 4.2, "eyeLeft": {"x": 38, "y": 50, "size": 7}, "eyeRight": {"x": 55, "y": 49, "size": 7}, "mouth": {"x": 47, "y": 57, "width": 7}, "sweat": {"x": 63, "y": 34, "width": 6}}`},
		{4, "amethyst.png", `{"name": "紫晶精灵", "image": "/api/book-animation/4", "motion": "orbit", "duration": 4.6, "eyeLeft": {"x": 38, "y": 50, "size": 7}, "eyeRight": {"x": 55, "y": 49, "size": 7}, "mouth": {"x": 47, "y": 57, "width": 7}, "sweat": {"x": 63, "y": 34, "width": 6}}`},
		{5, "ripple.png", `{"name": "潮汐精灵", "image": "/api/book-animation/5", "motion": "float", "duration": 5.0, "eyeLeft": {"x": 38, "y": 50, "size": 7}, "eyeRight": {"x": 55, "y": 49, "size": 7}, "mouth": {"x": 47, "y": 57, "width": 7}, "sweat": {"x": 63, "y": 34, "width": 6}}`},
	}
	mascots := []struct{ File, Name string }{
		{"primary.png", "棱镜星灵"},
		{"cet4.png", "星环学者"},
		{"sprout.png", "芽芽"},
		{"amethyst.png", "紫晶精灵"},
		{"ripple.png", "潮汐精灵"},
	}
	for id := 6; id <= 20; id++ {
		mascot := mascots[(id-1)%len(mascots)]
		motion := "float"
		if id%2 == 0 {
			motion = "orbit"
		}
		configs = append(configs, struct {
			ID           int
			File, Config string
		}{
			ID:   id,
			File: mascot.File,
			Config: fmt.Sprintf(`{"name":%q,"image":"/api/book-animation/%d","motion":%q,"duration":%.1f,"eyeLeft":{"x":38,"y":50,"size":7},"eyeRight":{"x":55,"y":49,"size":7},"mouth":{"x":47,"y":57,"width":7},"sweat":{"x":63,"y":34,"width":6}}`,
				mascot.Name, id, motion, 3.6+float64(id%5)*0.4),
		})
	}
	for _, c := range configs {
		data, e := mascotFiles.ReadFile("mascots/" + c.File)
		if e != nil {
			return e
		}
		if _, e = tx.Exec("INSERT IGNORE INTO book_animations(book_id,image_data,mime_type,config) VALUES(?,?,'image/png',?)", c.ID, data, c.Config); e != nil {
			return e
		}
	}
	if e = migrateSocial(tx); e != nil {
		return e
	}
	if e = migrateProfile(tx); e != nil {
		return e
	}
	if e = migrateCategorySet(tx); e != nil {
		return e
	}
	if e = seedCities(tx); e != nil {
		return e
	}
	if e = migrateCardPost(tx); e != nil {
		return e
	}
	if e = seedRegions(tx); e != nil {
		return e
	}
	if e = seedSystemCards(tx); e != nil {
		return e
	}
	if e = addColumn(tx, "collections", "updated_at", "TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP"); e != nil {
		return e
	}
	if e = migrateBoard(tx); e != nil {
		return e
	}
	if e = migratePhone(tx); e != nil {
		return e
	}
	if e = migrateHomepage(tx); e != nil {
		return e
	}
	return tx.Commit()
}

func migrateCardPost(tx *sql.Tx) error {
	for _, col := range []struct{ name, def string }{
		{"city_code", "VARCHAR(8) NOT NULL DEFAULT '' "},
		{"social_account", "VARCHAR(80) NOT NULL DEFAULT '' "},
		{"share_profile", "TINYINT NOT NULL DEFAULT 0"},
		{"image_data", "MEDIUMBLOB NULL"},
		{"image_mime", "VARCHAR(40) NULL"},
		{"agreed_at", "DATETIME NULL"},
	} {
		if e := addColumn(tx, "words", col.name, col.def); e != nil {
			return e
		}
	}
	for _, col := range []struct{ name, def string }{
		{"card_rarity", "VARCHAR(4) NOT NULL DEFAULT 'N'"},
		{"card_title", "VARCHAR(40) NOT NULL DEFAULT ''"},
		{"card_body", "VARCHAR(320) NOT NULL DEFAULT ''"},
		{"card_image", "MEDIUMBLOB NULL"},
		{"card_mime", "VARCHAR(40) NULL"},
	} {
		if e := addColumn(tx, "category_requests", col.name, col.def); e != nil {
			return e
		}
	}
	for _, field := range []struct{ table, column, definition string }{
		{"words", "meaning", "LONGTEXT NOT NULL"},
		{"category_requests", "card_body", "LONGTEXT NOT NULL DEFAULT ('')"},
	} {
		var kind string
		if err := tx.QueryRow("SELECT DATA_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?", field.table, field.column).Scan(&kind); err != nil {
			return err
		}
		if kind != "longtext" {
			if _, err := tx.Exec(fmt.Sprintf("ALTER TABLE %s MODIFY COLUMN %s %s", field.table, field.column, field.definition)); err != nil {
				return err
			}
		}
	}
	return nil
}

func migrateCategorySet(tx *sql.Tx) error {
	if e := addColumn(tx, "books", "sort_order", "INT NOT NULL DEFAULT 100"); e != nil {
		return e
	}
	if _, e := tx.Exec("UPDATE books SET kind='retired' WHERE kind='social' AND name NOT IN ('社交','知识','城市','愿望','留言')"); e != nil {
		return e
	}
	for _, item := range []struct {
		name  string
		order int
	}{{"社交", 1}, {"知识", 2}, {"城市", 3}, {"愿望", 4}, {"留言", 5}} {
		if _, e := tx.Exec("UPDATE books SET sort_order=? WHERE kind='social' AND name=?", item.order, item.name); e != nil {
			return e
		}
	}
	return nil
}

func migrateProfile(tx *sql.Tx) error {
	for _, col := range []struct{ name, def string }{
		{"nickname", "VARCHAR(32) NOT NULL DEFAULT ''"},
		{"bio", "VARCHAR(160) NOT NULL DEFAULT ''"},
		{"avatar", "MEDIUMTEXT NULL"},
		{"avatar_blob", "MEDIUMBLOB NULL"},
		{"avatar_mime", "VARCHAR(40) NOT NULL DEFAULT 'image/svg+xml'"},
		{"avatar_rev", "INT NOT NULL DEFAULT 1"},
	} {
		if e := addColumn(tx, "users", col.name, col.def); e != nil {
			return e
		}
	}
	_, e := tx.Exec("UPDATE users SET nickname=username WHERE nickname=''")
	return e
}

func addColumn(tx rewardDB, table, column, definition string) error {
	var n int
	if e := tx.QueryRow("SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?", table, column).Scan(&n); e != nil {
		return e
	}
	if n > 0 {
		return nil
	}
	_, e := tx.Exec(fmt.Sprintf("ALTER TABLE %s ADD COLUMN %s %s", table, column, definition))
	return e
}

func migrateSocial(tx *sql.Tx) error {
	if _, e := tx.Exec(`CREATE TABLE IF NOT EXISTS category_requests(
		id BIGINT PRIMARY KEY AUTO_INCREMENT,
		user_id BIGINT NOT NULL,
		name VARCHAR(24) NOT NULL,
		reason VARCHAR(120) NOT NULL,
		status VARCHAR(16) NOT NULL,
		created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		FOREIGN KEY(user_id) REFERENCES users(id)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`); e != nil {
		return e
	}
	var version int
	if e := tx.QueryRow("SELECT COUNT(*) FROM schema_migrations WHERE version='v5-social'").Scan(&version); e != nil {
		return e
	}
	if version > 0 {
		return repairSocialBooks(tx)
	}
	for _, col := range []struct{ table, name, def string }{
		{"users", "is_admin", "TINYINT NOT NULL DEFAULT 0"},
		{"books", "kind", "VARCHAR(16) NOT NULL DEFAULT 'word'"},
		{"words", "status", "VARCHAR(16) NOT NULL DEFAULT 'approved'"},
		{"words", "author_id", "BIGINT NULL"},
		{"words", "first_user_id", "BIGINT NULL"},
		{"words", "first_note", "VARCHAR(280) NOT NULL DEFAULT ''"},
	} {
		if e := addColumn(tx, col.table, col.name, col.def); e != nil {
			return e
		}
	}
	if e := repairSocialBooks(tx); e != nil {
		return e
	}
	_, e := tx.Exec("INSERT INTO schema_migrations(version) VALUES('v5-social')")
	return e
}

func repairSocialBooks(tx *sql.Tx) error {
	for _, book := range socialBooks() {
		var exists int
		if e := tx.QueryRow("SELECT COUNT(*) FROM books WHERE id=?", book.ID).Scan(&exists); e != nil {
			return e
		}
		if exists > 0 {
			continue
		}
		cards, e := socialCardLines(book.Cards)
		if e != nil {
			return fmt.Errorf("%s: %w", book.Name, e)
		}
		if _, e = tx.Exec("INSERT INTO books(id,name,code,description,kind) VALUES(?,?,?,?, 'social')", book.ID, book.Name, book.Code, book.Description); e != nil {
			return e
		}
		for i, card := range cards {
			id := 200000 + book.ID*100 + i
			if _, e = tx.Exec("INSERT INTO words(id,book_id,word,phonetic,meaning,example,translation,rarity,status) VALUES(?,?,?,?,?,?,?,?, 'approved')", id, book.ID, card[0], book.Name, card[1], "", "", socialRarity(i)); e != nil {
				return e
			}
		}
	}
	return refreshSocialMascots(tx)
}

func socialMascot(name string, bookID int64) (string, string) {
	type rig struct {
		file, motion           string
		duration               float64
		lx, ly, rx, ry, size   float64
		mx, my, mw, sx, sy, sw float64
	}
	presets := map[string]rig{
		"社交": {"social.png", "float", 4.2, 41, 40, 55, 39.5, 7.2, 45, 52, 10, 68, 28, 5.5},
		"知识": {"know.png", "orbit", 4.8, 36, 38, 50, 36, 6.4, 40, 50, 9, 64, 24, 5.5},
		"城市": {"city.png", "float", 4.4, 39, 28, 53, 27.5, 7, 43, 40, 9, 66, 18, 5.5},
		"愿望": {"wish.png", "orbit", 5.0, 41, 40, 55, 39.5, 7, 45, 52, 9, 68, 24, 5.5},
		"留言": {"note.png", "float", 4.0, 36, 54, 54, 53.5, 6.8, 42, 66, 11, 70, 36, 5.5},
	}
	item, ok := presets[name]
	if !ok {
		files := []string{"social.png", "know.png", "city.png", "wish.png", "note.png"}
		item = rig{files[int(bookID)%len(files)], "float", 4.2, 40, 34, 54, 33.5, 6.6, 46, 44, 7.2, 66, 26, 5.5}
	}
	config := fmt.Sprintf(`{"name":%q,"image":"/api/book-animation/%d?v=3","motion":%q,"duration":%.1f,"eyeLeft":{"x":%.1f,"y":%.1f,"size":%.1f},"eyeRight":{"x":%.1f,"y":%.1f,"size":%.1f},"mouth":{"x":%.1f,"y":%.1f,"width":%.1f},"sweat":{"x":%.1f,"y":%.1f,"width":%.1f}}`,
		name, bookID, item.motion, item.duration, item.lx, item.ly, item.size, item.rx, item.ry, item.size, item.mx, item.my, item.mw, item.sx, item.sy, item.sw)
	return item.file, config
}

func refreshSocialMascots(tx *sql.Tx) error {
	for _, book := range socialBooks() {
		file, config := socialMascot(book.Name, int64(book.ID))
		data, e := mascotFiles.ReadFile("mascots/" + file)
		if e != nil {
			return e
		}
		res, e := tx.Exec("UPDATE book_animations SET image_data=?, mime_type='image/png', config=? WHERE book_id=?", data, config, book.ID)
		if e != nil {
			return e
		}
		n, e := res.RowsAffected()
		if e != nil {
			return e
		}
		if n == 0 {
			if _, e = tx.Exec("INSERT IGNORE INTO book_animations(book_id,image_data,mime_type,config) VALUES(?,?,'image/png',?)", book.ID, data, config); e != nil {
				return e
			}
		}
	}
	return nil
}
