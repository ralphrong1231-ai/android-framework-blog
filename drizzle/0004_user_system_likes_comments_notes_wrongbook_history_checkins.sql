ALTER TABLE users ADD COLUMN nickname TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE users ADD COLUMN avatar TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE mock_records ADD COLUMN user_id INTEGER;
--> statement-breakpoint
CREATE TABLE article_likes (user_id INTEGER NOT NULL, article_id INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (user_id, article_id));
--> statement-breakpoint
CREATE TABLE comments (id INTEGER PRIMARY KEY AUTOINCREMENT, article_id INTEGER NOT NULL, user_id INTEGER NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE kp_notes (user_id INTEGER NOT NULL, kp_key TEXT NOT NULL, module_id INTEGER NOT NULL, body TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (user_id, kp_key));
--> statement-breakpoint
CREATE TABLE wrong_book (user_id INTEGER NOT NULL, kp_key TEXT NOT NULL, module_id INTEGER NOT NULL, wrong_count INTEGER NOT NULL DEFAULT 1, last_wrong_at INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (user_id, kp_key));
--> statement-breakpoint
CREATE TABLE reading_history (user_id INTEGER NOT NULL, item_key TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', module_id INTEGER, kp_index INTEGER, article_id INTEGER, updated_at INTEGER NOT NULL, PRIMARY KEY (user_id, item_key));
--> statement-breakpoint
CREATE TABLE checkins (user_id INTEGER NOT NULL, date TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (user_id, date));
