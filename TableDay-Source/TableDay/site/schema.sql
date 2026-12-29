-- 正式版資料庫（Cloudflare D1 / SQLite）。程式第一次執行時會自動建立，無須手動匯入。
-- 每筆業務資料一列，data 為唯一來源，其餘欄位由資料庫自動產生，供查詢與報表使用。
-- archived=1 表示三個月前且已結清的資料，平常不載入，仍可依月份調閱或重新開啟。

-- 帳本版本。每次寫入都比對 revision，同時操作時不會互相覆蓋。
CREATE TABLE IF NOT EXISTS ledger(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL,secret TEXT NOT NULL,created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT NOT NULL CHECK(json_valid(value)));

CREATE TABLE IF NOT EXISTS members(id TEXT PRIMARY KEY,pos INTEGER NOT NULL,data TEXT NOT NULL CHECK(json_valid(data)),
  user TEXT GENERATED ALWAYS AS (json_extract(data,'$.user')) VIRTUAL,
  name TEXT GENERATED ALWAYS AS (json_extract(data,'$.name')) VIRTUAL,
  role TEXT GENERATED ALWAYS AS (json_extract(data,'$.role')) VIRTUAL);
CREATE UNIQUE INDEX IF NOT EXISTS members_user ON members(user);

CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,pos INTEGER NOT NULL,archived INTEGER NOT NULL DEFAULT 0,data TEXT NOT NULL CHECK(json_valid(data)),
  date TEXT GENERATED ALWAYS AS (json_extract(data,'$.date')) VIRTUAL,
  title TEXT GENERATED ALWAYS AS (json_extract(data,'$.title')) VIRTUAL,
  fee INTEGER GENERATED ALWAYS AS (json_extract(data,'$.fee')) VIRTUAL);
CREATE INDEX IF NOT EXISTS events_date ON events(date);

CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,pos INTEGER NOT NULL,archived INTEGER NOT NULL DEFAULT 0,data TEXT NOT NULL CHECK(json_valid(data)),
  date TEXT GENERATED ALWAYS AS (json_extract(data,'$.date')) VIRTUAL,
  shop TEXT GENERATED ALWAYS AS (json_extract(data,'$.shop')) VIRTUAL,
  total INTEGER GENERATED ALWAYS AS (json_extract(data,'$.total')) VIRTUAL);

CREATE TABLE IF NOT EXISTS claims(id TEXT PRIMARY KEY,pos INTEGER NOT NULL,archived INTEGER NOT NULL DEFAULT 0,data TEXT NOT NULL CHECK(json_valid(data)),
  author TEXT GENERATED ALWAYS AS (json_extract(data,'$.author')) VIRTUAL,
  state TEXT GENERATED ALWAYS AS (json_extract(data,'$.state')) VIRTUAL,
  amount INTEGER GENERATED ALWAYS AS (json_extract(data,'$.amount')) VIRTUAL);

CREATE TABLE IF NOT EXISTS proposals(id TEXT PRIMARY KEY,pos INTEGER NOT NULL,archived INTEGER NOT NULL DEFAULT 0,data TEXT NOT NULL CHECK(json_valid(data)),
  author TEXT GENERATED ALWAYS AS (json_extract(data,'$.author')) VIRTUAL,
  state TEXT GENERATED ALWAYS AS (json_extract(data,'$.state')) VIRTUAL);

CREATE TABLE IF NOT EXISTS expenses(id TEXT PRIMARY KEY,pos INTEGER NOT NULL,data TEXT NOT NULL CHECK(json_valid(data)),
  date TEXT GENERATED ALWAYS AS (json_extract(data,'$.date')) VIRTUAL,
  cat INTEGER GENERATED ALWAYS AS (json_extract(data,'$.cat')) VIRTUAL,
  amount INTEGER GENERATED ALWAYS AS (json_extract(data,'$.amount')) VIRTUAL);

CREATE TABLE IF NOT EXISTS wishes(id TEXT PRIMARY KEY,pos INTEGER NOT NULL,data TEXT NOT NULL CHECK(json_valid(data)),
  state TEXT GENERATED ALWAYS AS (json_extract(data,'$.state')) VIRTUAL);
CREATE TABLE IF NOT EXISTS diner_aliases(id TEXT PRIMARY KEY,pos INTEGER NOT NULL,data TEXT NOT NULL CHECK(json_valid(data)));
CREATE TABLE IF NOT EXISTS reminders(id TEXT PRIMARY KEY,pos INTEGER NOT NULL,data TEXT NOT NULL CHECK(json_valid(data)));
CREATE TABLE IF NOT EXISTS role_history(id TEXT PRIMARY KEY,pos INTEGER NOT NULL,data TEXT NOT NULL CHECK(json_valid(data)));

-- 登入帳號。member_id 對應 members.id，屋主固定為 owner。只存再次雜湊後的結果，不存密碼。
CREATE TABLE IF NOT EXISTS accounts(member_id TEXT PRIMARY KEY,username TEXT UNIQUE COLLATE NOCASE,salt TEXT,hash TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended')),created INTEGER NOT NULL,last_login INTEGER,password_changed INTEGER);
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,member_id TEXT NOT NULL,created INTEGER NOT NULL,seen INTEGER NOT NULL,expires INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_member ON sessions(member_id);
-- 屋主產生的一次性啟用與重設密碼連結
CREATE TABLE IF NOT EXISTS tokens(hash TEXT PRIMARY KEY,member_id TEXT NOT NULL,expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS throttle(key TEXT PRIMARY KEY,count INTEGER NOT NULL,until INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT,at INTEGER NOT NULL,actor_id TEXT NOT NULL,actor_name TEXT NOT NULL,action TEXT NOT NULL,target TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS audit_at ON audit(at);

-- LINE push deduplication is operational, separate from ledger backups/restores. Only digests, UUIDs and timestamps are stored.
CREATE TABLE IF NOT EXISTS line_reminder_deliveries(recipient TEXT PRIMARY KEY,member_hash TEXT NOT NULL,retry_key TEXT NOT NULL,fingerprint TEXT NOT NULL,
  started INTEGER NOT NULL,attempted INTEGER NOT NULL,status TEXT NOT NULL CHECK(status IN ('sending','retry','accepted','rejected')),lease TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS line_reminder_member ON line_reminder_deliveries(member_hash,attempted);

-- LINE webhook delivery receipts: operational only, not part of ledger exports.
-- Payload contains only the prepared reply, never either LINE token or raw incoming text.
CREATE TABLE IF NOT EXISTS line_webhook_receipts(event_id TEXT PRIMARY KEY,source_hash TEXT NOT NULL,actor_id TEXT,
  occurred INTEGER NOT NULL,created INTEGER NOT NULL,expires INTEGER NOT NULL,updated INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','sending','accepted','unknown','rejected','expired','cancelled','legacy')),
  payload TEXT,attempts INTEGER NOT NULL DEFAULT 0,lease TEXT,lease_until INTEGER NOT NULL DEFAULT 0,http INTEGER,request_id TEXT);
CREATE INDEX IF NOT EXISTS line_webhook_reply_expiry ON line_webhook_receipts(expires) WHERE payload IS NOT NULL;
CREATE INDEX IF NOT EXISTS line_webhook_pending_actor ON line_webhook_receipts(actor_id) WHERE payload IS NOT NULL;
CREATE INDEX IF NOT EXISTS line_webhook_receipt_age ON line_webhook_receipts(occurred);
