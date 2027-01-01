import type { DatabaseSync } from "node:sqlite";
import { providers, type Pick, type Provider, type Skill, type SkillDetail, type JobState, type Usage } from "../shared/skills.ts";
import { categoryKey, type Categorizer } from "./categorize.ts";
import { originalExample, originalTriggers } from "./frontmatter.ts";
import type { Ingest } from "./ingest.ts";
import { readInventory, type FoundSkill, type Inventory } from "./inventory.ts";
import { matcher } from "./match.ts";
import type { Roots } from "./paths.ts";
import { promptsBefore, readRouter, readTranscript, type RouterInfo } from "./router.ts";
import type { PickRow } from "./router-log.ts";
import { PROMPT_VERSION, type Generated, type SkillText } from "./summary-prompt.ts";

const DAY = 86_400_000;
const INVENTORY_MS = 30_000;
const BATCH = 6;
const PARALLEL = 2;
const MAX_BODY_CHARS = 40_000;
const RECENT_PICKS = 20;
/** One prompt can bring a row of each kind, seconds apart. A later row is the next prompt. */
const SAME_PROMPT_MS = 15_000;

type StoredSummary = { hash: string; summary: string; triggers: string; examples: string };
type EventCount = { provider: Provider; kind: "call" | "read"; name: string; path: string | null; n: number; recent: number; last: number };
type Read = Inventory & { router: RouterInfo | null; at: number };
type Ask = (skills: readonly SkillText[], lang: string, model: string, signal: AbortSignal) => Promise<Map<string, Generated>>;

const noUsage = (): Usage => ({ calls: 0, calls30: 0, reads: 0, lastAt: null });

export class SkillLibrary {
  private db: DatabaseSync;
  private roots: Roots;
  private ingest: Ingest;
  private ask: Ask;
  private categorizer: Categorizer;
  private model: () => Promise<string>;
  private current: Promise<Read> | null = null;
  private summaries: JobState = { running: false, done: 0, failed: 0, total: 0, error: null };
  private abort: AbortController | null = null;

  constructor(options: { db: DatabaseSync; roots: Roots; ingest: Ingest; ask: Ask; categorizer: Categorizer; model: () => Promise<string> }) {
    this.db = options.db;
    this.roots = options.roots;
    this.ingest = options.ingest;
    this.ask = options.ask;
    this.categorizer = options.categorizer;
    this.model = options.model;
  }

  private async read(fresh = false): Promise<Read> {
    const known = await this.current?.catch(() => null);
    if (known && !fresh && Date.now() - known.at < INVENTORY_MS) return known;
    this.current = readInventory(this.roots).then(async (inventory) => ({ ...inventory, router: await readRouter(inventory.routerDir, inventory.settings), at: Date.now() }));
    return this.current;
  }

  refresh() {
    this.current = null;
    return this.ingest.start();
  }

  /** The names Claude Code lists that have no file here are its own. */
  private builtin(skills: readonly FoundSkill[]): Set<string> {
    const row = this.db.prepare("SELECT value FROM meta WHERE key = 'listing'").get() as { value: string } | undefined;
    if (!row) return new Set();
    const mine = new Set(skills.flatMap(({ places }) => places.filter(({ tab }) => tab === "claude").map(({ callName }) => callName)));
    return new Set((JSON.parse(row.value) as { names: string[] }).names.filter((name) => !name.includes(":") && !mine.has(name)));
  }

  private stored(lang: string): Map<string, StoredSummary> {
    const rows = this.db.prepare("SELECT hash, summary, triggers, examples FROM summaries WHERE lang = ? AND version = ?").all(lang, PROMPT_VERSION) as StoredSummary[];
    return new Map(rows.map((row) => [row.hash, row]));
  }

  /** hs-router's picks by skill id, newest first, with what happened before the next decision. */
  private picks(skills: readonly FoundSkill[]): Map<string, (Pick & { session: string; cwd: string })[]> {
    const match = matcher(skills, "claude", this.builtin(skills));
    const rows = this.db.prepare("SELECT id, session, cwd, kind, at, skill, reason, attached FROM picks ORDER BY session, at").all() as (Omit<PickRow, "attached"> & { attached: number })[];
    const calls = new Map<string, { at: number; id: string }[]>();
    for (const call of this.db.prepare("SELECT session, at, name FROM events WHERE provider = 'claude' AND kind = 'call'").all() as { session: string; at: number; name: string }[]) {
      const id = match(call.name)?.id;
      if (id) calls.set(call.session, [...(calls.get(call.session) ?? []), { at: call.at, id }]);
    }
    const result = new Map<string, (Pick & { session: string; cwd: string })[]>();
    rows.forEach((row, index) => {
      const id = row.skill && match(row.skill)?.id;
      if (!id) return;
      let next = index + 1;
      while (rows[next]?.session === row.session && rows[next]!.at - row.at < SAME_PROMPT_MS) next++;
      const end = rows[next]?.session === row.session ? rows[next]!.at : Infinity;
      const called = calls.get(row.session)?.some((call) => call.id === id && call.at >= row.at && call.at < end);
      const pick = { id: row.id, at: row.at, kind: row.kind, reason: row.reason, outcome: called ? "called" as const : row.attached ? "attached" as const : "ignored" as const, session: row.session, cwd: row.cwd };
      result.set(id, [...(result.get(id) ?? []), pick]);
    });
    for (const list of result.values()) list.sort((a, b) => b.at - a.at);
    return result;
  }

  async list(lang: string) {
    const { skills, tabs, router } = await this.read();
    const counts = this.db.prepare(`
      SELECT provider, kind, name, path, count(*) AS n, sum(at >= ?) AS recent, max(at) AS last
      FROM events GROUP BY provider, kind, name, path
    `).all(Date.now() - 30 * DAY) as EventCount[];
    const builtin = this.builtin(skills);
    const match = Object.fromEntries(providers.map((provider) => [provider, matcher(skills, provider, provider === "claude" ? builtin : undefined)])) as Record<Provider, ReturnType<typeof matcher>>;
    const usage = new Map<string, Usage>();
    const unmatched = new Map<string, { provider: Provider; name: string; calls: number; lastAt: number }>();
    for (const row of counts) {
      if (!tabs.includes(row.provider)) continue;
      const skill = match[row.provider](row.name, row.path);
      if (!skill) {
        if (row.kind !== "call") continue;
        const key = `${row.provider}:${row.name}`;
        const before = unmatched.get(key);
        unmatched.set(key, { provider: row.provider, name: row.name, calls: (before?.calls ?? 0) + row.n, lastAt: Math.max(before?.lastAt ?? 0, row.last) });
        continue;
      }
      // The shared tab adds up every provider.
      for (const key of [`${row.provider}:${skill.id}`, `shared:${skill.id}`]) {
        const total = usage.get(key) ?? noUsage();
        if (row.kind === "read") total.reads += row.n;
        else {
          total.calls += row.n;
          total.calls30 += row.recent;
          total.lastAt = Math.max(total.lastAt ?? 0, row.last);
        }
        usage.set(key, total);
      }
    }
    const since = this.db.prepare("SELECT provider, min(at) AS at FROM events GROUP BY provider").all() as { provider: string; at: number }[];
    const summaries = this.stored(lang);
    const sorted = this.categorizer.stored();
    const picks = router ? this.picks(skills) : null;
    return {
      skills: skills.map((skill): Skill => {
        const mine = picks?.get(skill.id) ?? [];
        return {
          id: skill.id, kind: skill.kind, name: skill.name, description: skill.description, summary: summaries.get(skill.hash)?.summary ?? null,
          categories: sorted.get(categoryKey(skill)) ?? null, userOnly: skill.userOnly, installedAt: skill.installedAt, installedKnown: skill.installedKnown,
          places: skill.places.map((place) => ({ ...place, usage: usage.get(`${place.tab}:${skill.id}`) ?? noUsage() })),
          router: picks && skill.places.some(({ tab }) => tab === "claude") ? { picks: mine.length, followed: mine.filter(({ outcome }) => outcome !== "ignored").length } : null,
        };
      }),
      tabs,
      unmatched: [...unmatched.values()].sort((a, b) => b.calls - a.calls),
      since: Object.fromEntries(since.map(({ provider, at }) => [provider, at])),
      scan: this.ingest.scan,
    };
  }

  async find(name: string): Promise<{ id: string | null }> {
    const { skills } = await this.read();
    return { id: matcher(skills, "claude", this.builtin(skills))(name)?.id ?? null };
  }

  async detail(id: string, lang: string): Promise<SkillDetail> {
    const { skills, router } = await this.read();
    const skill = skills.find((candidate) => candidate.id === id);
    if (!skill) throw new Error("This skill is no longer installed.");
    const saved = this.stored(lang).get(skill.hash);
    const block = (original: string[], generated: string | undefined) => {
      if (original.length > 0) return { origin: "original" as const, items: original };
      const items = generated ? (JSON.parse(generated) as string[]) : [];
      return items.length > 0 ? { origin: "generated" as const, items } : null;
    };
    const example = originalExample(skill.parsed);
    const names = skill.places.filter(({ tab }) => tab === "claude").map(({ callName }) => callName);
    return {
      path: skill.path,
      body: skill.parsed.body.slice(0, MAX_BODY_CHARS),
      bodyCut: skill.parsed.body.length > MAX_BODY_CHARS,
      description: skill.description,
      summary: saved?.summary ?? null,
      triggers: block(originalTriggers(skill.parsed), saved?.triggers),
      examples: block(example ? [example] : [], saved?.examples),
      router: router && names.length > 0 ? {
        excluded: names.some((name) => router.excluded.has(name)),
        briefOn: router.briefOn,
        briefMinChars: router.briefMinChars,
        attaches: router.attaches,
        catalog: router.catalog.filter((row) => names.includes(row.skill)).map(({ signal, role, when, call }) => ({ signal, role, when, call })),
        picks: (this.picks(skills).get(id) ?? []).slice(0, RECENT_PICKS).map(({ session: _session, cwd: _cwd, ...pick }) => pick),
      } : null,
    };
  }

  async prompts(ids: readonly string[]): Promise<Record<string, string | null>> {
    const find = this.db.prepare("SELECT id, session, cwd, at FROM picks WHERE id = ?");
    const rows = ids.flatMap((id) => (find.get(id) as { id: string; session: string; cwd: string; at: number } | undefined) ?? []);
    const result: Record<string, string | null> = {};
    for (const [session, group] of Map.groupBy(rows, (row) => row.session)) {
      const text = await readTranscript(this.roots, group[0]!.cwd, session);
      const found = text === null ? [] : promptsBefore(text, group.map(({ at }) => at));
      group.forEach((row, index) => { result[row.id] = found[index] ?? null; });
    }
    return result;
  }

  categoryState = () => this.categorizer.state;

  async startCategories(ids: readonly string[]): Promise<JobState> {
    const { skills } = await this.read(true);
    const wanted = new Set(ids);
    return this.categorizer.start(skills.filter(({ id }) => wanted.has(id)).map(({ id, name, description, places }) => ({ id, name, description, callName: places[0]?.callName ?? name })));
  }

  summaryState = () => this.summaries;

  stopSummaries(): JobState {
    this.abort?.abort();
    return this.summaries;
  }

  async startSummaries(ids: readonly string[], lang: string): Promise<JobState> {
    if (this.summaries.running) return this.summaries;
    this.summaries = { running: true, done: 0, failed: 0, total: 0, error: null };
    const abort = new AbortController();
    this.abort = abort;
    try {
      const { skills } = await this.read(true);
      const wanted = new Set(ids);
      const saved = this.stored(lang);
      // The same file installed twice needs one summary.
      const queue = [...new Map(skills.filter((skill) => wanted.has(skill.id) && !saved.has(skill.hash)).map((skill) => [skill.hash, skill])).values()];
      this.summaries.total = queue.length;
      const model = await this.model();
      const batches = Array.from({ length: Math.ceil(queue.length / BATCH) }, (_, index) => queue.slice(index * BATCH, (index + 1) * BATCH));
      void Promise.all(Array.from({ length: PARALLEL }, () => this.work(batches, lang, model, abort))).finally(() => {
        this.summaries = { ...this.summaries, running: false };
      });
    } catch (error) {
      this.summaries = { ...this.summaries, running: false };
      throw error;
    }
    return this.summaries;
  }

  private async work(batches: FoundSkill[][], lang: string, model: string, abort: AbortController): Promise<void> {
    for (let batch = batches.shift(); batch && !abort.signal.aborted; batch = batches.shift()) {
      try {
        const written = await this.ask(batch.map((skill) => ({
          id: skill.id, kind: skill.kind, name: skill.name, description: skill.description, body: skill.parsed.body,
          needs: { triggers: originalTriggers(skill.parsed).length === 0, examples: originalExample(skill.parsed) === null },
        })), lang, model, abort.signal);
        const add = this.db.prepare("INSERT OR REPLACE INTO summaries (hash, lang, version, summary, triggers, examples, model, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
        for (const skill of batch) {
          const entry = written.get(skill.id);
          if (entry) add.run(skill.hash, lang, PROMPT_VERSION, entry.summary, JSON.stringify(entry.triggers), JSON.stringify(entry.examples), model, Date.now());
        }
        this.summaries = { ...this.summaries, done: this.summaries.done + written.size, failed: this.summaries.failed + batch.length - written.size };
      } catch (error) {
        if (abort.signal.aborted) return;
        // Signed out, over a limit or no CLI: the next batch would fail the same way.
        this.summaries = { ...this.summaries, failed: this.summaries.failed + batch.length, error: error instanceof Error ? error.message : String(error) };
        abort.abort();
      }
    }
  }
}
