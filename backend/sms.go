package main

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"

	dysmsapi "github.com/aliyun/alibaba-cloud-sdk-go/services/dysmsapi"
	"golang.org/x/crypto/bcrypt"
)

var phonePattern = func() func(string) bool {
	ok := func(phone string) bool {
		if len(phone) != 11 || phone[0] != '1' || phone[1] < '3' || phone[1] > '9' {
			return false
		}
		for _, c := range phone {
			if c < '0' || c > '9' {
				return false
			}
		}
		return true
	}
	return ok
}()

var (
	smsMu    sync.Mutex
	smsSends = map[string][]time.Time{}
)

func migratePhone(tx *sql.Tx) error {
	if e := addColumn(tx, "users", "phone", "VARCHAR(11) NULL"); e != nil {
		return e
	}
	var n int
	if e := tx.QueryRow("SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='users' AND INDEX_NAME='users_phone'").Scan(&n); e != nil {
		return e
	}
	if n == 0 {
		if _, e := tx.Exec("CREATE UNIQUE INDEX users_phone ON users(phone)"); e != nil {
			return e
		}
	}
	_, e := tx.Exec(`CREATE TABLE IF NOT EXISTS sms_codes(
		phone VARCHAR(11) PRIMARY KEY,
		code CHAR(4) NOT NULL,
		expires_at DATETIME NOT NULL,
		sent_at DATETIME NOT NULL,
		attempts INT NOT NULL DEFAULT 0
	) ENGINE=InnoDB`)
	if e != nil {
		return e
	}
	_, e = tx.Exec(`CREATE TABLE IF NOT EXISTS phone_tickets(
		token_hash CHAR(64) PRIMARY KEY,
		phone VARCHAR(11) NOT NULL,
		expires_at DATETIME NOT NULL
	) ENGINE=InnoDB`)
	if e != nil {
		return e
	}
	for _, col := range []struct{ name, def string }{
		{"purpose", "VARCHAR(16) NOT NULL DEFAULT 'register'"},
		{"password_hash", "VARCHAR(100) NULL"},
		{"avatar", "MEDIUMTEXT NULL"},
		{"avatar_blob", "MEDIUMBLOB NULL"},
		{"avatar_mime", "VARCHAR(40) NULL"},
	} {
		if e = addColumn(tx, "phone_tickets", col.name, col.def); e != nil {
			return e
		}
	}
	return nil
}

func clientIP(r *http.Request) string {
	host := r.RemoteAddr
	if i := strings.LastIndex(host, ":"); i > 0 {
		host = host[:i]
	}
	return host
}

func allowSMS(ip string) bool {
	smsMu.Lock()
	defer smsMu.Unlock()
	now := time.Now()
	recent := []time.Time{}
	for _, t := range smsSends[ip] {
		if now.Sub(t) < 10*time.Minute {
			recent = append(recent, t)
		}
	}
	if len(recent) >= 8 {
		smsSends[ip] = recent
		return false
	}
	smsSends[ip] = append(recent, now)
	return true
}

func aliyunKeys() (string, string, error) {
	ak := strings.TrimSpace(aliyunAccessKeyID)
	sk := strings.TrimSpace(aliyunAccessKeySecret)
	if ak == "" || sk == "" {
		return "", "", fmt.Errorf("请在 backend/config.go 配置阿里云 AK 和 SK")
	}
	return ak, sk, nil
}

func sendAliyunCode(phone, code string) error {
	ak, sk, err := aliyunKeys()
	if err != nil {
		log.Print("短信密钥不可用")
		return fmt.Errorf("短信服务还没配好")
	}
	client, err := dysmsapi.NewClientWithAccessKey("cn-hangzhou", ak, sk)
	if err != nil {
		return err
	}
	request := dysmsapi.CreateSendSmsRequest()
	request.Scheme = "https"
	request.PhoneNumbers = phone
	request.SignName = "挥翼科技"
	request.TemplateCode = "SMS_498510245"
	request.TemplateParam = fmt.Sprintf(`{"code":"%s"}`, code)
	res, err := client.SendSms(request)
	if err != nil {
		return err
	}
	if res.Code != "OK" {
		log.Printf("短信发送被拒绝: %s", res.Code)
		return fmt.Errorf("短信没有发出去")
	}
	return nil
}

func randomCode() (string, error) {
	var n [2]byte
	if _, err := rand.Read(n[:]); err != nil {
		return "", err
	}
	value := int(n[0])<<8 | int(n[1])
	return fmt.Sprintf("%04d", value%9000+1000), nil
}

func phoneState(phone string) (exists bool, disabled bool, err error) {
	var flag int
	err = db.QueryRow("SELECT disabled FROM users WHERE phone=?", phone).Scan(&flag)
	if err == sql.ErrNoRows {
		return false, false, nil
	}
	if err != nil {
		return false, false, err
	}
	return true, flag == 1, nil
}

func sendSMS(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Phone   string `json:"phone"`
		Purpose string `json:"purpose"`
	}
	if !body(w, r, &input) {
		return
	}
	phone := strings.TrimSpace(input.Phone)
	if !phonePattern(phone) {
		fail(w, 400, "请输入正确的手机号")
		return
	}
	if input.Purpose != "register" && input.Purpose != "reset" {
		fail(w, 400, "请从注册或忘记密码获取验证码")
		return
	}
	if !allowSMS(clientIP(r)) {
		fail(w, 429, "验证码发送过于频繁，请稍后重试")
		return
	}
	exists, disabled, err := phoneState(phone)
	if err != nil {
		fail(w, 500, "验证码发送失败")
		return
	}
	if disabled {
		fail(w, 403, "这个手机号无法使用")
		return
	}
	if input.Purpose == "register" && exists {
		fail(w, 409, "这个手机号已经注册")
		return
	}
	if input.Purpose == "reset" && !exists {
		fail(w, 400, "这个手机号还没有注册")
		return
	}
	var sent time.Time
	err = db.QueryRow("SELECT sent_at FROM sms_codes WHERE phone=?", phone).Scan(&sent)
	if err == nil && time.Since(sent) < time.Minute {
		fail(w, 429, "验证码发送过于频繁，请稍后重试")
		return
	}
	if err != nil && err != sql.ErrNoRows {
		fail(w, 500, "验证码发送失败")
		return
	}
	code, err := randomCode()
	if err != nil {
		fail(w, 500, "验证码发送失败")
		return
	}
	if err = sendAliyunCode(phone, code); err != nil {
		fail(w, 502, "验证码发送失败，请稍后再试")
		return
	}
	_, err = db.Exec(`INSERT INTO sms_codes(phone,code,expires_at,sent_at,attempts) VALUES(?,?,DATE_ADD(NOW(),INTERVAL 5 MINUTE),NOW(),0)
		ON DUPLICATE KEY UPDATE code=VALUES(code),expires_at=VALUES(expires_at),sent_at=VALUES(sent_at),attempts=0`, phone, code)
	if err != nil {
		fail(w, 500, "验证码发送失败")
		return
	}
	out(w, 200, map[string]bool{"ok": true})
}

func takeCode(phone, code string) bool {
	var stored string
	var attempts int
	err := db.QueryRow("SELECT code,attempts FROM sms_codes WHERE phone=? AND expires_at>NOW()", phone).Scan(&stored, &attempts)
	if err != nil || attempts >= 5 || len(stored) != len(code) || subtle.ConstantTimeCompare([]byte(stored), []byte(code)) != 1 {
		db.Exec("UPDATE sms_codes SET attempts=attempts+1 WHERE phone=?", phone)
		return false
	}
	db.Exec("DELETE FROM sms_codes WHERE phone=?", phone)
	return true
}

func issueTicket(phone, purpose string) (string, error) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	token := hex.EncodeToString(raw)
	sum := sha256.Sum256([]byte(token))
	db.Exec("DELETE FROM phone_tickets WHERE phone=?", phone)
	_, err := db.Exec("INSERT INTO phone_tickets(token_hash,phone,purpose,expires_at) VALUES(?,?,?,DATE_ADD(NOW(),INTERVAL 30 MINUTE))", hex.EncodeToString(sum[:]), phone, purpose)
	return token, err
}

func ticketHash(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

type openTicket struct {
	hash     string
	phone    string
	purpose  string
	password string
	avatar   string
	mime     string
	blob     []byte
}

func loadTicket(token string) (openTicket, error) {
	var item openTicket
	if len(token) < 32 {
		return item, sql.ErrNoRows
	}
	item.hash = ticketHash(token)
	err := db.QueryRow("SELECT phone,purpose,IFNULL(password_hash,''),IFNULL(avatar,''),IFNULL(avatar_mime,''),avatar_blob FROM phone_tickets WHERE token_hash=? AND expires_at>NOW()", item.hash).Scan(&item.phone, &item.purpose, &item.password, &item.avatar, &item.mime, &item.blob)
	return item, err
}

func phoneNickname(phone string) string {
	return phone[:3] + "****" + phone[7:]
}

func randomSeed() (string, error) {
	raw := make([]byte, 16)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	return hex.EncodeToString(raw), nil
}

func verifyPhone(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Phone   string `json:"phone"`
		Code    string `json:"code"`
		Purpose string `json:"purpose"`
	}
	if !body(w, r, &input) {
		return
	}
	phone := strings.TrimSpace(input.Phone)
	code := strings.TrimSpace(input.Code)
	if input.Purpose != "register" && input.Purpose != "reset" {
		fail(w, 400, "请从注册或忘记密码继续")
		return
	}
	if !phonePattern(phone) || len(code) != 4 {
		fail(w, 400, "请输入手机号和 4 位验证码")
		return
	}
	exists, disabled, err := phoneState(phone)
	if err != nil {
		fail(w, 500, "验证失败")
		return
	}
	if disabled {
		fail(w, 403, "这个手机号无法使用")
		return
	}
	if input.Purpose == "register" && exists {
		fail(w, 409, "这个手机号已经注册")
		return
	}
	if input.Purpose == "reset" && !exists {
		fail(w, 400, "这个手机号还没有注册")
		return
	}
	if !takeCode(phone, code) {
		fail(w, 400, "验证码错误或已过期")
		return
	}
	token, err := issueTicket(phone, input.Purpose)
	if err != nil {
		fail(w, 500, "验证失败")
		return
	}
	out(w, 200, map[string]any{"ticket": token, "purpose": input.Purpose})
}

func setPhonePassword(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Ticket   string `json:"ticket"`
		Password string `json:"password"`
	}
	if !body(w, r, &input) {
		return
	}
	if len(input.Password) < 8 || len(input.Password) > 72 {
		fail(w, 400, "密码需 8–72 字节")
		return
	}
	item, err := loadTicket(input.Ticket)
	if err != nil {
		fail(w, 400, "验证已过期，请重新获取验证码")
		return
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(input.Password), bcrypt.DefaultCost)
	if err != nil {
		fail(w, 500, "设置密码失败")
		return
	}
	if item.purpose == "reset" {
		res, e := db.Exec("UPDATE users SET password_hash=? WHERE phone=? AND disabled=0", string(hash), item.phone)
		if e != nil {
			fail(w, 500, "重置密码失败")
			return
		}
		n, _ := res.RowsAffected()
		db.Exec("DELETE FROM phone_tickets WHERE token_hash=?", item.hash)
		if n == 0 {
			fail(w, 400, "这个手机号还没有注册")
			return
		}
		out(w, 200, map[string]bool{"reset": true})
		return
	}
	if item.purpose != "register" {
		fail(w, 400, "请先完成手机号验证")
		return
	}
	seed, err := randomSeed()
	if err != nil {
		fail(w, 500, "头像生成失败")
		return
	}
	avatar, err := renderAvatar(seed)
	if err != nil {
		fail(w, 500, "头像生成失败")
		return
	}
	_, err = db.Exec("UPDATE phone_tickets SET password_hash=?, avatar=?, avatar_blob=NULL, avatar_mime=NULL, expires_at=DATE_ADD(NOW(),INTERVAL 30 MINUTE) WHERE token_hash=?", string(hash), avatar, item.hash)
	if err != nil {
		fail(w, 500, "设置密码失败")
		return
	}
	out(w, 200, map[string]string{"avatar": avatar})
}

func signupAvatar(w http.ResponseWriter, r *http.Request) {
	if strings.Contains(r.Header.Get("Content-Type"), "multipart/form-data") {
		uploadSignupAvatar(w, r)
		return
	}
	var input struct {
		Ticket string `json:"ticket"`
	}
	if !body(w, r, &input) {
		return
	}
	item, err := loadTicket(input.Ticket)
	if err != nil || item.purpose != "register" || item.password == "" {
		fail(w, 400, "请先设置密码")
		return
	}
	seed, err := randomSeed()
	if err != nil {
		fail(w, 500, "头像生成失败")
		return
	}
	avatar, err := renderAvatar(seed)
	if err != nil {
		fail(w, 500, "头像生成失败")
		return
	}
	_, err = db.Exec("UPDATE phone_tickets SET avatar=?, avatar_blob=NULL, avatar_mime=NULL, expires_at=DATE_ADD(NOW(),INTERVAL 30 MINUTE) WHERE token_hash=?", avatar, item.hash)
	if err != nil {
		fail(w, 500, "头像生成失败")
		return
	}
	out(w, 200, map[string]string{"avatar": avatar})
}

func uploadSignupAvatar(w http.ResponseWriter, r *http.Request) {
	const maxAvatar = 2 << 20
	r.Body = http.MaxBytesReader(w, r.Body, maxAvatar+8192)
	if e := r.ParseMultipartForm(maxAvatar); e != nil {
		fail(w, 400, "头像需小于 2MB")
		return
	}
	item, err := loadTicket(r.FormValue("ticket"))
	if err != nil || item.purpose != "register" || item.password == "" {
		fail(w, 400, "请先设置密码")
		return
	}
	file, _, e := r.FormFile("file")
	if e != nil {
		fail(w, 400, "请选择一张图片")
		return
	}
	defer file.Close()
	data, e := io.ReadAll(io.LimitReader(file, maxAvatar+1))
	if e != nil || len(data) == 0 || len(data) > maxAvatar {
		fail(w, 400, "头像需小于 2MB")
		return
	}
	mime := imageType(data)
	if mime == "" {
		fail(w, 400, "请上传 PNG、JPEG、WEBP 或 GIF")
		return
	}
	_, e = db.Exec("UPDATE phone_tickets SET avatar_blob=?, avatar_mime=?, expires_at=DATE_ADD(NOW(),INTERVAL 30 MINUTE) WHERE token_hash=?", data, mime, item.hash)
	if e != nil {
		fail(w, 500, "保存头像失败")
		return
	}
	out(w, 200, map[string]bool{"ok": true})
}

func finishPhoneSignup(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Ticket string `json:"ticket"`
		Invite string `json:"invite"`
	}
	if !body(w, r, &input) {
		return
	}
	item, err := loadTicket(input.Ticket)
	if err != nil || item.purpose != "register" || item.password == "" || !validAvatar(item.avatar) {
		fail(w, 400, "请先设置密码并确认头像")
		return
	}
	invite := strings.TrimSpace(input.Invite)
	if len(invite) > 64 {
		fail(w, 400, "邀请链接无效")
		return
	}
	var taken int
	if e := db.QueryRow("SELECT COUNT(*) FROM users WHERE username=? OR phone=?", item.phone, item.phone).Scan(&taken); e != nil {
		fail(w, 500, "注册失败")
		return
	}
	if taken > 0 {
		fail(w, 409, "这个手机号已经注册")
		return
	}
	id, err := registerUser(item.phone, item.password, phoneNickname(item.phone), "", item.avatar, invite)
	if err == sql.ErrNoRows {
		fail(w, 400, "邀请链接无效")
		return
	}
	if err != nil {
		fail(w, 409, "这个手机号已经注册")
		return
	}
	if _, e := db.Exec("UPDATE users SET phone=? WHERE id=?", item.phone, id); e != nil {
		fail(w, 500, "注册失败")
		return
	}
	if len(item.blob) > 0 && item.mime != "" {
		if _, e := db.Exec("UPDATE users SET avatar_blob=?, avatar_mime=? WHERE id=?", item.blob, item.mime, id); e != nil {
			fail(w, 500, "保存头像失败")
			return
		}
	}
	db.Exec("DELETE FROM phone_tickets WHERE token_hash=?", item.hash)
	if e := session(w, id); e != nil {
		fail(w, 500, "登录失败")
		return
	}
	payload, e := publicUser(id)
	if e != nil {
		fail(w, 500, "登录失败")
		return
	}
	out(w, 200, map[string]any{"user": payload})
}
