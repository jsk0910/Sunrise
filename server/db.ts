import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

const path = process.env.DB_PATH?.trim() || "data/sunrise.db";
mkdirSync(dirname(path), { recursive: true });

export const db = new DatabaseSync(path);
db.exec(`
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  token TEXT UNIQUE NOT NULL,
  nickname TEXT NOT NULL,
  sun INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,            -- solo | private | public
  owner_id TEXT NOT NULL,
  buy_mode TEXT NOT NULL DEFAULT 'anyone', -- anyone | owner
  status TEXT NOT NULL DEFAULT 'active',   -- active | archived
  state TEXT NOT NULL,           -- JSON: vault,total,counts,clickLevel,...
  created_at INTEGER NOT NULL,
  finished_at INTEGER
);
CREATE TABLE IF NOT EXISTS members (
  room_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  contrib REAL NOT NULL DEFAULT 0,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (room_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_members_user ON members(user_id);
CREATE TABLE IF NOT EXISTS wishes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  text TEXT NOT NULL,
  vis TEXT NOT NULL,             -- room | private
  hidden INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_wishes_room ON wishes(room_id);
CREATE INDEX IF NOT EXISTS idx_wishes_user ON wishes(user_id, created_at);
CREATE TABLE IF NOT EXISTS cosmetics (
  user_id TEXT PRIMARY KEY,
  owned TEXT NOT NULL DEFAULT '["basic"]',
  equipped TEXT NOT NULL DEFAULT 'basic'
);
`);

// 마이그레이션: 계정당 1회 튜토리얼 완료 표시
if (!(db.prepare("PRAGMA table_info(users)").all() as { name: string }[]).some((c) => c.name === "tutorial_done")) {
  db.exec("ALTER TABLE users ADD COLUMN tutorial_done INTEGER NOT NULL DEFAULT 0");
}
