package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os/exec"
	"strings"
	"time"
)

var webRoot string

const avatarScript = `import { avatarSvg } from './src/avatar.js';
let raw = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) raw += chunk;
const seeds = JSON.parse(raw);
const out = {};
for (const seed of seeds) out[seed] = avatarSvg(seed);
process.stdout.write(JSON.stringify(out));
`

func renderAvatar(seed string) (string, error) {
	all, err := renderAvatars([]string{seed})
	if err != nil {
		return "", err
	}
	svg := all[seed]
	if !validAvatar(svg) {
		return "", fmt.Errorf("头像生成结果无效")
	}
	return svg, nil
}

func renderAvatars(seeds []string) (map[string]string, error) {
	if len(seeds) == 0 {
		return map[string]string{}, nil
	}
	payload, err := json.Marshal(seeds)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "node", "--input-type=module", "-e", avatarScript)
	cmd.Dir = webRoot
	cmd.Stdin = bytes.NewReader(payload)
	out, err := cmd.Output()
	if err != nil {
		if ee, ok := err.(*exec.ExitError); ok {
			return nil, fmt.Errorf("生成头像失败: %s", strings.TrimSpace(string(ee.Stderr)))
		}
		return nil, err
	}
	result := map[string]string{}
	if err = json.Unmarshal(out, &result); err != nil {
		return nil, err
	}
	return result, nil
}

func validAvatar(svg string) bool {
	s := strings.TrimSpace(svg)
	lower := strings.ToLower(s)
	return strings.HasPrefix(s, "<svg") && strings.HasSuffix(s, "</svg>") && !strings.Contains(lower, "<script") && len(s) <= 100000
}

func fillAvatars() error {
	rows, err := db.Query("SELECT id, username FROM users WHERE avatar IS NULL OR avatar=''")
	if err != nil {
		return err
	}
	defer rows.Close()
	type pair struct {
		id   int64
		name string
	}
	list := []pair{}
	seeds := []string{}
	seen := map[string]bool{}
	for rows.Next() {
		var item pair
		if err = rows.Scan(&item.id, &item.name); err != nil {
			return err
		}
		list = append(list, item)
		if !seen[item.name] {
			seen[item.name] = true
			seeds = append(seeds, item.name)
		}
	}
	if err = rows.Err(); err != nil {
		return err
	}
	if len(list) == 0 {
		return nil
	}
	svgs, err := renderAvatars(seeds)
	if err != nil {
		return err
	}
	for _, item := range list {
		svg := svgs[item.name]
		if !validAvatar(svg) {
			return fmt.Errorf("用户 %s 的头像无效", item.name)
		}
		if _, err = db.Exec("UPDATE users SET avatar=? WHERE id=?", svg, item.id); err != nil {
			return err
		}
	}
	return nil
}

func publicUser(id int64) (map[string]any, error) {
	var username, nickname, bio string
	var admin, rev int
	err := db.QueryRow("SELECT username,nickname,bio,is_admin,avatar_rev FROM users WHERE id=?", id).Scan(&username, &nickname, &bio, &admin, &rev)
	if err != nil {
		return nil, err
	}
	if nickname == "" {
		nickname = username
	}
	return map[string]any{"id": id, "username": username, "nickname": nickname, "bio": bio, "avatarRev": rev, "isAdmin": admin == 1}, nil
}

func serveAvatar(w http.ResponseWriter, uid int64) {
	var svg, mime string
	var blob []byte
	err := db.QueryRow("SELECT IFNULL(avatar,''), IFNULL(avatar_mime,'image/svg+xml'), avatar_blob FROM users WHERE id=?", uid).Scan(&svg, &mime, &blob)
	if err != nil {
		http.Error(w, "找不到头像", http.StatusNotFound)
		return
	}
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "private, max-age=86400")
	if mime != "image/svg+xml" && len(blob) > 0 {
		w.Header().Set("Content-Type", mime)
		w.Write(blob)
		return
	}
	if svg == "" {
		http.Error(w, "找不到头像", http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", "image/svg+xml; charset=utf-8")
	w.Write([]byte(svg))
}
