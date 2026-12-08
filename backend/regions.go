package main

import (
	"bytes"
	"compress/gzip"
	"database/sql"
	_ "embed"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
)

// Five levels from modood/Administrative-divisions-of-China, pinned to 2023 data.
//
//go:embed regions/regions.jsonl.gz
var regionSeed []byte

type regionRecord struct {
	Code   string `json:"code"`
	Name   string `json:"name"`
	Parent string `json:"parent"`
	Level  int    `json:"level"`
}

func seedRegions(tx *sql.Tx) error {
	if _, err := tx.Exec(`CREATE TABLE IF NOT EXISTS regions(code VARCHAR(12) PRIMARY KEY,name VARCHAR(80) NOT NULL,parent_code VARCHAR(12) NOT NULL,level TINYINT NOT NULL,KEY region_parent(parent_code,code)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`); err != nil {
		return err
	}
	if err := addColumn(tx, "words", "city_path", "VARCHAR(300) NOT NULL DEFAULT ''"); err != nil {
		return err
	}
	var width int
	if err := tx.QueryRow("SELECT CHARACTER_MAXIMUM_LENGTH FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='words' AND COLUMN_NAME='city_code'").Scan(&width); err != nil {
		return err
	}
	if width < 12 {
		if _, err := tx.Exec("ALTER TABLE words MODIFY COLUMN city_code VARCHAR(12) NOT NULL DEFAULT ''"); err != nil {
			return err
		}
	}
	reader, err := gzip.NewReader(bytes.NewReader(regionSeed))
	if err != nil {
		return err
	}
	defer reader.Close()
	decoder := json.NewDecoder(reader)
	var metadata struct {
		Commit string `json:"commit"`
		Total  int    `json:"total"`
	}
	if err = decoder.Decode(&metadata); err != nil {
		return err
	}
	if len(metadata.Commit) < 12 || metadata.Total < 1 {
		return fmt.Errorf("地区数据版本信息无效")
	}
	version := "regions-five-level-" + metadata.Commit[:12]
	var done int
	if err = tx.QueryRow("SELECT COUNT(*) FROM schema_migrations WHERE version=?", version).Scan(&done); err != nil || done > 0 {
		return err
	}
	log.Printf("正在导入五级地区数据：%d 条", metadata.Total)
	const batchSize = 500
	args := make([]any, 0, batchSize*4)
	flush := func() error {
		if len(args) == 0 {
			return nil
		}
		values := strings.TrimSuffix(strings.Repeat("(?,?,?,?),", len(args)/4), ",")
		_, e := tx.Exec("INSERT INTO regions(code,name,parent_code,level) VALUES "+values+" ON DUPLICATE KEY UPDATE name=VALUES(name),parent_code=VALUES(parent_code),level=VALUES(level)", args...)
		args = args[:0]
		return e
	}
	count := 0
	for {
		var item regionRecord
		err = decoder.Decode(&item)
		if err == io.EOF {
			break
		}
		if err != nil {
			return err
		}
		if !validRegionCode(item.Code) || item.Level < 1 || item.Level > 5 || item.Name == "" {
			return fmt.Errorf("无效地区数据 %s", item.Code)
		}
		args = append(args, item.Code, item.Name, item.Parent, item.Level)
		count++
		if len(args) == batchSize*4 {
			if err = flush(); err != nil {
				return err
			}
		}
	}
	if err = flush(); err != nil {
		return err
	}
	if count != metadata.Total {
		return fmt.Errorf("地区数据条数不匹配：%d/%d", count, metadata.Total)
	}
	if _, err = tx.Exec("INSERT INTO schema_migrations(version) VALUES(?)", version); err != nil {
		return err
	}
	log.Printf("五级地区数据导入完成：%d 条", count)
	return nil
}

func validRegionCode(code string) bool {
	switch len(code) {
	case 2, 4, 6, 9, 12:
	default:
		return false
	}
	for _, c := range code {
		if c < '0' || c > '9' {
			return false
		}
	}
	return true
}

func regionPath(q rewardDB, code string) (string, error) {
	if !validRegionCode(code) {
		return "", fmt.Errorf("无效地区编号")
	}
	names := []string{}
	for code != "" && len(names) < 5 {
		var name, parent string
		if err := q.QueryRow("SELECT name,parent_code FROM regions WHERE code=?", code).Scan(&name, &parent); err != nil {
			return "", err
		}
		if len(code) == 12 {
			name = shortRegionName(name)
		}
		names = append(names, name)
		code = parent
	}
	if code != "" {
		return "", fmt.Errorf("地区层级无效")
	}
	for i, j := 0, len(names)-1; i < j; i, j = i+1, j-1 {
		names[i], names[j] = names[j], names[i]
	}
	return strings.Join(names, " / "), nil
}

func serveRegions(w http.ResponseWriter, r *http.Request) {
	parent := r.URL.Query().Get("parent")
	if parent != "" && !validRegionCode(parent) {
		fail(w, 400, "地区编号无效")
		return
	}
	if parent != "" {
		var exists int
		if err := db.QueryRow("SELECT COUNT(*) FROM regions WHERE code=?", parent).Scan(&exists); err != nil {
			fail(w, 500, "读取地区失败")
			return
		}
		if exists == 0 {
			fail(w, 404, "地区不存在")
			return
		}
	}
	rows, err := db.Query("SELECT code,name,parent_code,level,EXISTS(SELECT 1 FROM regions child WHERE child.parent_code=regions.code) FROM regions WHERE parent_code=? ORDER BY code", parent)
	if err != nil {
		fail(w, 500, "读取地区失败")
		return
	}
	defer rows.Close()
	type option struct {
		regionRecord
		HasChildren bool `json:"hasChildren"`
	}
	items := []option{}
	for rows.Next() {
		var item option
		if err = rows.Scan(&item.Code, &item.Name, &item.Parent, &item.Level, &item.HasChildren); err != nil {
			fail(w, 500, "读取地区失败")
			return
		}
		if item.Level == 5 {
			item.Name = shortRegionName(item.Name)
		}
		items = append(items, item)
	}
	if rows.Err() != nil {
		fail(w, 500, "读取地区失败")
		return
	}
	w.Header().Set("Cache-Control", "public, max-age=3600")
	out(w, 200, items)
}
