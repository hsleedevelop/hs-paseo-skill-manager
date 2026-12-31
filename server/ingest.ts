import { open, readdir, readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import { zstdDecompress } from "node:zlib";
import type { Scan } from "../shared/skills.ts";
import type { Roots } from "./paths.ts";
import { pickRows } from "./router-log.ts";
import { ClaudeReader, codexLine, CursorReader, type Event } from "./transcripts.ts";

const CHUNK = 4 * 1024 * 1024;
/** Raise it when ClaudeReader finds more than before, so transcripts already read are read again. */
const CLAUDE_READER = "2";
const unzstd = promisify(zstdDecompress);
type Kind = "claude" | "codex" | "cursor" | "router";
type LogFile = { path: string; key: string; kind: Kind };

async function walk(dir: string, accept: (path: string) => boolean): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const nested = await Promise.all(entries.map((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path, accept) : Promise.resolve(accept(path) ? [path] : []);
  }));
  return nested.flat();
}

/** hs-router writes under $HOME/.claude whatever CLAUDE_CONFIG_DIR says. */
export const routerLogDir = (roots: Roots) => join(roots.home, ".claude", "delegation-router");

async function logFiles(roots: Roots): Promise<LogFile[]> {
  const jsonl = (path: string) => path.endsWith(".jsonl");
  const [claude, codex, archived, cursor, router] = await Promise.all([
    walk(join(roots.claude, "projects"), jsonl),
    walk(join(roots.codex, "sessions"), (path) => /\.jsonl(\.zst)?$/.test(path)),
    walk(join(roots.codex, "archived_sessions"), (path) => /\.jsonl(\.zst)?$/.test(path)),
    walk(join(roots.cursor, "projects"), (path) => jsonl(path) && path.includes("/agent-transcripts/")),
    walk(routerLogDir(roots), jsonl),
  ]);
  return [
    ...router.map((path): LogFile => ({ path, key: path, kind: "router" })),
    ...claude.map((path): LogFile => ({ path, key: path, kind: "claude" })),
    // Codex moves a finished session to another folder and compresses it.
    ...[...codex, ...archived].map((path): LogFile => ({ path, key: `codex:${basename(path)}`, kind: "codex" })),
    ...cursor.map((path): LogFile => ({ path, key: path, kind: "cursor" })),
  ];
}

/** Calls `line` for each whole line from `offset`. Returns the offset after the last one. */
async function readLines(path: string, offset: number, line: (text: string, start: number) => void): Promise<number> {
  const file = await open(path, "r");
  try {
    let rest: Buffer = Buffer.alloc(0);
    let start = offset;
    for (;;) {
      const chunk = Buffer.allocUnsafe(CHUNK);
      const { bytesRead } = await file.read(chunk, 0, CHUNK, start + rest.length);
      if (bytesRead === 0) return start;
      const text = rest.length > 0 ? Buffer.concat([rest, chunk.subarray(0, bytesRead)]) : chunk.subarray(0, bytesRead);
      let from = 0;
      for (let end = text.indexOf(10, rest.length); end >= 0; end = text.indexOf(10, from)) {
        line(text.toString("utf8", from, end), start + from);
        from = end + 1;
      }
      rest = Buffer.from(text.subarray(from));
      start += from;
    }
  } finally {
    await file.close();
  }
}

/** Reads what the agents and hs-router wrote since the last time, in the background. */
export class Ingest {
  scan: Scan = { running: false, done: 0, total: 0, finishedAt: null, error: null };
  private stopped = false;
  private db: DatabaseSync;
  private roots: Roots;

  constructor(db: DatabaseSync, roots: Roots) {
    this.db = db;
    this.roots = roots;
  }

  stop(): void {
    this.stopped = true;
  }

  start(): Scan {
    if (!this.scan.running && !this.stopped) {
      this.scan = { ...this.scan, running: true, done: 0, total: 0, error: null };
      this.run().then(
        () => { this.scan = { ...this.scan, running: false, finishedAt: Date.now() }; },
        (error: unknown) => {
          if (!this.stopped) console.error("[hs-skill-manager] Reading usage failed", error);
          this.scan = { ...this.scan, running: false, error: error instanceof Error ? error.message : String(error) };
        },
      );
    }
    return this.scan;
  }

  async run(): Promise<void> {
    const files = await logFiles(this.roots);
    if (this.stopped) return;
    this.rereadClaude();
    this.scan.total = files.length;
    const known = this.db.prepare("SELECT size, mtime, offset FROM files WHERE key = ?");
    for (const file of files) {
      if (this.stopped) return;
      this.scan.done++;
      const info = await stat(file.path).catch(() => null);
      if (!info) continue;
      const before = known.get(file.key) as { size: number; mtime: number; offset: number } | undefined;
      const mtime = Math.floor(info.mtimeMs);
      if (before && before.size === info.size && before.mtime === mtime) continue;
      // A file that shrank was written anew; ids keep its rows from counting twice.
      const from = before && info.size >= before.size ? before.offset : 0;
      try {
        await this.read(file, from, mtime, info.size);
      } catch (error) {
        // One unreadable log must not hide the others. It is tried again next time.
        console.error(`[hs-skill-manager] Skipped ${file.path}`, error instanceof Error ? error.message : error);
      }
    }
  }

  /** Ids keep the calls that are already stored from counting twice. */
  private rereadClaude(): void {
    const row = this.db.prepare("SELECT value FROM meta WHERE key = 'claudeReader'").get() as { value: string } | undefined;
    if (row?.value === CLAUDE_READER) return;
    const folder = join(this.roots.claude, "projects", "/");
    this.db.prepare("DELETE FROM files WHERE substr(key, 1, length(?)) = ?").run(folder, folder);
    this.db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('claudeReader', ?)").run(CLAUDE_READER);
  }

  private async read(file: LogFile, from: number, mtime: number, size: number): Promise<void> {
    if (file.kind === "router") {
      // hs-router rewrites the whole file for each row.
      const rows = pickRows(await readFile(file.path, "utf8"));
      return this.save(file.key, size, mtime, 0, () => {
        const add = this.db.prepare("INSERT OR REPLACE INTO picks (id, session, cwd, kind, at, skill, reason, attached) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
        for (const row of rows) add.run(row.id, row.session, row.cwd, row.kind, row.at, row.skill, row.reason, row.attached ? 1 : 0);
      });
    }
    let events: Event[] = [];
    let offset = 0;
    let listing: ClaudeReader["listing"] = null;
    if (file.kind === "claude") {
      const reader = new ClaudeReader();
      let pendingAt = 0;
      offset = await readLines(file.path, from, (line, start) => {
        const waiting = reader.pending;
        reader.line(line);
        if (reader.pending && (!waiting || line.includes("<command-name>"))) pendingAt = start;
      });
      // Read the typed name again next time, together with the line that decides it.
      if (reader.pending) offset = pendingAt;
      ({ events, listing } = reader);
    } else if (file.kind === "codex") {
      const session = basename(file.path).replace(/\.jsonl(\.zst)?$/, "");
      const add = (line: string) => void events.push(...codexLine(line, session, this.roots.home));
      if (file.path.endsWith(".zst")) (await unzstd(await readFile(file.path))).toString("utf8").split("\n").forEach(add);
      else offset = await readLines(file.path, from, add);
    } else {
      const reader = new CursorReader(basename(file.path, ".jsonl"), mtime, this.roots.home);
      await readLines(file.path, 0, (line) => reader.line(line));
      events = reader.events;
    }
    this.save(file.key, size, mtime, offset, () => {
      const add = this.db.prepare("INSERT OR IGNORE INTO events (id, provider, kind, name, path, at, session) VALUES (?, ?, ?, ?, ?, ?, ?)");
      for (const event of events) add.run(event.id, event.provider, event.kind, event.name, event.path, event.at, event.session);
      if (listing) {
        const value = this.db.prepare("SELECT value FROM meta WHERE key = 'listing'").get() as { value: string } | undefined;
        if (!value || (JSON.parse(value.value) as { at: number }).at < listing.at) {
          this.db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('listing', ?)").run(JSON.stringify(listing));
        }
      }
    });
  }

  private save(key: string, size: number, mtime: number, offset: number, write: () => void): void {
    if (this.stopped) return;
    this.db.exec("BEGIN");
    try {
      write();
      this.db.prepare("INSERT OR REPLACE INTO files (key, size, mtime, offset) VALUES (?, ?, ?, ?)").run(key, size, mtime, offset);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
}
