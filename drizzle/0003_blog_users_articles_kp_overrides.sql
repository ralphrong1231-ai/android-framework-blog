CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user', disabled INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE articles (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, category TEXT NOT NULL DEFAULT '未分类', tags TEXT NOT NULL DEFAULT '[]', summary TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'draft', source_url TEXT NOT NULL DEFAULT '', author TEXT NOT NULL DEFAULT 'Suzuki', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE kp_overrides (key TEXT PRIMARY KEY, module_id INTEGER NOT NULL, question TEXT NOT NULL DEFAULT '', answer TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT '', keywords TEXT NOT NULL DEFAULT '', extra TEXT NOT NULL DEFAULT '', is_real INTEGER NOT NULL DEFAULT 0, deleted INTEGER NOT NULL DEFAULT 0, is_custom INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE deep_cache (key TEXT PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'json', content TEXT NOT NULL, updated_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE favorites (user_id INTEGER NOT NULL, item_key TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (user_id, item_key));
--> statement-breakpoint
CREATE TABLE user_progress (user_id INTEGER NOT NULL, key TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY (user_id, key));
--> statement-breakpoint
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '');
