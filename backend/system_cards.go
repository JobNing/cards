package main

import (
	"database/sql"
	_ "embed"
	"encoding/json"
	"fmt"
)

// System content only: no user accounts, collections or first-finder records.
//
//go:embed system-cards.json
var systemCardSeed []byte

type systemCard struct {
	Word
	SourceID  int64  `json:"sourceId"`
	ImageData []byte `json:"imageData"`
	ImageMime string `json:"imageMime"`
}

func seedSystemCards(tx *sql.Tx) error {
	const version = "system-card-photos-v1"
	var done int
	if err := tx.QueryRow("SELECT COUNT(*) FROM schema_migrations WHERE version=?", version).Scan(&done); err != nil || done > 0 {
		return err
	}
	var cards []systemCard
	if err := json.Unmarshal(systemCardSeed, &cards); err != nil {
		return err
	}
	for _, c := range cards {
		if len(c.ImageData) == 0 || c.ImageMime != "image/jpeg" {
			return fmt.Errorf("系统卡片 %d 缺少照片", c.SourceID)
		}
		// Match by category and title; never reuse IDs from another database.
		if _, err := tx.Exec(`INSERT INTO words(id,book_id,word,phonetic,meaning,example,translation,rarity,status,image_data,image_mime)
			SELECT ?,?,?,?,?,?,?,?,'approved',?,? FROM DUAL
			WHERE NOT EXISTS (SELECT 1 FROM words WHERE book_id=? AND word=?)`,
			10000000+c.SourceID, c.BookID, c.Word.Word, c.Phonetic, c.Meaning, c.Example, c.Translation, c.Rarity, c.ImageData, c.ImageMime, c.BookID, c.Word.Word); err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE words SET image_data=?,image_mime=?
			WHERE book_id=? AND word=? AND author_id IS NULL AND (image_data IS NULL OR OCTET_LENGTH(image_data)=0)`,
			c.ImageData, c.ImageMime, c.BookID, c.Word.Word); err != nil {
			return err
		}
	}
	// Legacy system cards retain their text, IDs and collection relationships.
	// Give any remaining text-only system cards a category photo as well.
	for _, bookID := range []int64{101, 102, 111, 112, 113} {
		for _, c := range cards {
			if c.BookID != bookID {
				continue
			}
			if _, err := tx.Exec(`UPDATE words SET image_data=?,image_mime=? WHERE book_id=? AND author_id IS NULL AND (image_data IS NULL OR OCTET_LENGTH(image_data)=0)`, c.ImageData, c.ImageMime, bookID); err != nil {
				return err
			}
			break
		}
	}
	_, err := tx.Exec("INSERT INTO schema_migrations(version) VALUES(?)", version)
	return err
}
