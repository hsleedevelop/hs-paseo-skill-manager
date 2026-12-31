import type { Provider } from "../shared/skills.ts";

export type Event = { id: string; provider: Provider; kind: "call" | "read"; name: string; path: string | null; at: number; session: string };

const parse = (line: string): any => {
  try {
    return JSON.parse(line);
  } catch {
    return null; // Cut short by a write in progress.
  }
};
const textOf = (content: unknown): string =>
  typeof content === "string" ? content
  : Array.isArray(content) ? content.map((part) => (part?.type === "text" && typeof part.text === "string" ? part.text : "")).join("")
  : "";

/**
 * Claude Code: the model's Skill calls, and skills and plugin commands run as `/name`. A typed
 * `plugin:name` always counts: what follows it depends on whether a hook answers the command. A bare
 * name counts only when a skill's body follows it, which leaves out built-in commands. That rule comes
 * from the hs-dev band plugin. A resumed session repeats old lines in a new
 * file, sometimes under a new uuid, so an id is the call's own or its time and name.
 */
export class ClaudeReader {
  events: Event[] = [];
  /** The names Claude Code last listed to the model. */
  listing: { at: number; names: string[] } | null = null;
  private typed: { name: string; id: string; at: number; session: string } | null = null;
  /** A typed name at the end of the text so far, whose next line decides. */
  get pending() {
    return this.typed !== null;
  }

  line(line: string): void {
    const isCall = line.includes('"Skill"') && line.includes('"tool_use"');
    const isUser = line.includes('"type":"user"') && (this.typed !== null || line.includes("<command-name>"));
    const isListing = line.includes('"skill_listing"');
    if (!isCall && !isUser && !isListing) return;
    const row = parse(line);
    const at = Date.parse(row?.timestamp ?? "");
    if (!row || Number.isNaN(at)) return;
    const session = String(row.sessionId ?? "");
    if (row.type === "assistant" && Array.isArray(row.message?.content)) {
      for (const part of row.message.content) {
        if (part?.type === "tool_use" && part.name === "Skill" && typeof part.input?.skill === "string") {
          this.events.push({ id: `claude:${part.id}`, provider: "claude", kind: "call", name: part.input.skill.replace(/^\//, ""), path: null, at, session });
        }
      }
    } else if (row.type === "attachment" && row.attachment?.type === "skill_listing" && row.attachment.isInitial && Array.isArray(row.attachment.names)) {
      if (at > (this.listing?.at ?? 0)) this.listing = { at, names: row.attachment.names };
    } else if (row.type === "user") {
      const body = textOf(row.message?.content);
      if (this.typed && row.isMeta && body.startsWith("Base directory for this skill")) {
        this.events.push({ id: `claude:${this.typed.id}`, provider: "claude", kind: "call", name: this.typed.name, path: null, at: this.typed.at, session: this.typed.session });
      }
      // A prompt that quotes an earlier session has the tag further in.
      const name = row.isMeta || !/^\s*<command-/.test(body) ? undefined : /<command-name>\/([^<\s]+)<\/command-name>/.exec(body)?.[1];
      const typed = name ? { name, id: `typed:${at}:${name}`, at, session } : null;
      this.typed = typed?.name.includes(":") ? null : typed;
      if (typed && !this.typed) this.events.push({ id: `claude:${typed.id}`, provider: "claude", kind: "call", name: typed.name, path: null, at, session });
    }
  }
}

const SKILL_PATH = /((?:~|\$HOME|\/)[^\s"'\\]*?\/([\w.:-]+)\/SKILL\.md)/g;

/**
 * Codex: a skill the person named (`$name`) arrives as a `<skill>` message. Otherwise the model just
 * opens SKILL.md with a shell command, which is counted once per session.
 */
export function codexLine(line: string, session: string, home: string): Event[] {
  if (!line.includes("SKILL.md") && !line.includes("<skill>")) return [];
  const row = parse(line);
  const at = Date.parse(row?.timestamp ?? "");
  const item = row?.payload;
  if (!item || Number.isNaN(at)) return [];
  if (item.type === "message" && item.role === "user" && Array.isArray(item.content)) {
    return item.content.flatMap((part: { text?: string }): Event[] => {
      const match = /^\s*<skill>\s*<name>([^<]+)<\/name>\s*(?:<path>([^<]+)<\/path>)?/.exec(part.text ?? "");
      if (!match) return [];
      return [{ id: `codex:${at}:${match[1]}`, provider: "codex", kind: "call", name: match[1]!.trim(), path: match[2]?.trim() ?? null, at, session }];
    });
  }
  if (!["function_call", "custom_tool_call", "local_shell_call"].includes(item.type) || item.name === "apply_patch") return [];
  const seen = new Map<string, Event>();
  for (const [, raw, name] of JSON.stringify(item).matchAll(SKILL_PATH)) {
    const path = raw!.replace(/^(?:~|\$HOME)(?=\/)/, home);
    seen.set(path, { id: `codex-read:${session}:${path}`, provider: "codex", kind: "read", name: name!, path, at, session });
  }
  return [...seen.values()];
}

/** Cursor: like Codex, it opens SKILL.md. Its lines have no time, but the prompts carry one. */
export class CursorReader {
  events: Event[] = [];
  private at: number;
  private session: string;
  private home: string;
  constructor(session: string, fallback: number, home: string) {
    this.session = session;
    this.at = fallback;
    this.home = home;
  }

  line(line: string): void {
    const stamp = /<timestamp>(?:[A-Za-z]+, )?([A-Za-z]+ \d+, \d{4}), (\d+:\d+ [AP]M) \(UTC([+-]\d+)(?::(\d+))?\)<\/timestamp>/.exec(line);
    if (stamp) {
      const sign = stamp[3]!.startsWith("-") ? "-" : "+";
      const offset = `${sign}${stamp[3]!.slice(1).padStart(2, "0")}${stamp[4] ?? "00"}`;
      const at = Date.parse(`${stamp[1]} ${stamp[2]} GMT${offset}`);
      if (!Number.isNaN(at)) this.at = at;
    }
    if (!line.includes("SKILL.md")) return;
    const row = parse(line);
    for (const part of Array.isArray(row?.message?.content) ? row.message.content : []) {
      const file = part?.type === "tool_use" && part.name === "Read" ? part.input?.path : null;
      const name = typeof file === "string" ? /\/([\w.:-]+)\/SKILL\.md$/.exec(file)?.[1] : undefined;
      if (!name) continue;
      const path = file.replace(/^~(?=\/)/, this.home);
      this.events.push({ id: `cursor-read:${this.session}:${path}`, provider: "cursor", kind: "read", name, path, at: this.at, session: this.session });
    }
  }
}
