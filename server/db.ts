import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

/**
 * Calls stay here after the agents delete their transcripts. Only names and times are kept: no
 * prompt, no reply and no tool output.
 */
export function openDatabase(file: string): DatabaseSync {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      kind TEXT NOT NULL,          -- 'call' or 'read'
      name TEXT NOT NULL,
      path TEXT,
      at INTEGER NOT NULL,
      session TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS events_session ON events (session, at);
    CREATE TABLE IF NOT EXISTS picks (
      id TEXT PRIMARY KEY,
      session TEXT NOT NULL,
      cwd TEXT NOT NULL,
      kind TEXT NOT NULL,          -- 'suggest' or 'brief'
      at INTEGER NOT NULL,
      skill TEXT,                  -- null when nothing was picked; the row still ends the last turn
      reason TEXT,
      attached INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS picks_session ON picks (session, kind, at);
    CREATE TABLE IF NOT EXISTS files (
      key TEXT PRIMARY KEY,
      size INTEGER NOT NULL,
      mtime INTEGER NOT NULL,
      offset INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS summaries (
      hash TEXT NOT NULL,
      lang TEXT NOT NULL,
      version INTEGER NOT NULL,
      summary TEXT NOT NULL,
      triggers TEXT NOT NULL,
      examples TEXT NOT NULL,
      model TEXT NOT NULL,
      at INTEGER NOT NULL,
      PRIMARY KEY (hash, lang, version)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS categories (
      key TEXT NOT NULL,           -- hash of the skill's name and description
      version INTEGER NOT NULL,
      categories TEXT NOT NULL,
      at INTEGER NOT NULL,
      PRIMARY KEY (key, version)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
  `);
  return db;
}
