import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { ClaudeSettings } from "./inventory.ts";
import type { Roots } from "./paths.ts";
import { parseCatalog, type CatalogRow } from "./router-log.ts";

export type RouterInfo = { catalog: CatalogRow[]; excluded: Set<string>; briefOn: boolean; briefMinChars: number; attaches: boolean };

/** hs-router's catalog and the options that decide which skills it may pick. */
export async function readRouter(dir: string | null, settings: ClaudeSettings): Promise<RouterInfo | null> {
  if (!dir) return null;
  const [catalog, manifest] = await Promise.all([
    readFile(join(dir, "skills", "prompt-rec", "catalog.md"), "utf8").catch(() => ""),
    readFile(join(dir, ".claude-plugin", "plugin.json"), "utf8").then((text) => JSON.parse(text) as { userConfig?: Record<string, { default?: unknown }> }).catch(() => null),
  ]);
  const chosen = Object.entries(settings.pluginConfigs ?? {}).find(([key]) => key.startsWith("hs-router@"))?.[1].options ?? {};
  const option = (name: string) => chosen[name] ?? manifest?.userConfig?.[name]?.default;
  return {
    catalog: parseCatalog(catalog),
    excluded: new Set(String(option("neverSuggested") ?? "").split(",").map((name) => name.trim()).filter(Boolean)),
    briefOn: option("promptBrief") === true && option("briefSkill") !== false,
    briefMinChars: Number(option("briefMinChars") ?? 100),
    attaches: option("inject") !== "suggest",
  };
}

const PROMPT_CHARS = 240;

type Row = { type?: string; isMeta?: boolean; isSidechain?: boolean; timestamp?: string; message?: { content?: unknown } };

/** The last thing the person wrote before each time, cut short. `at` holds times in ms. */
export function promptsBefore(transcript: string, at: readonly number[]): (string | null)[] {
  const said: { at: number; text: string }[] = [];
  for (const line of transcript.split("\n")) {
    if (!line.includes('"type":"user"')) continue;
    let row: Row;
    try {
      row = JSON.parse(line) as Row;
    } catch {
      continue;
    }
    if (row.type !== "user" || row.isMeta || row.isSidechain) continue;
    const content = row.message?.content;
    const text = typeof content === "string" ? content
      : Array.isArray(content) ? content.map((part) => (part?.type === "text" ? String(part.text) : "")).join("\n") : "";
    const clean = text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "").trim();
    if (clean) said.push({ at: Date.parse(row.timestamp ?? ""), text: clean });
  }
  return at.map((time) => {
    const text = said.findLast((entry) => entry.at <= time)?.text.replace(/\s+/g, " ");
    return text ? (text.length > PROMPT_CHARS ? `${text.slice(0, PROMPT_CHARS)}…` : text) : null;
  });
}

/** Claude names a project's folder after its path, with every other character as a dash. */
export async function readTranscript(roots: Roots, cwd: string, session: string): Promise<string | null> {
  if (!/^[A-Za-z0-9-]+$/.test(session)) return null;
  const projects = join(roots.claude, "projects");
  const read = (folder: string) => readFile(join(projects, folder, `${session}.jsonl`), "utf8").catch(() => null);
  const direct = await read(cwd.replace(/[^A-Za-z0-9]/g, "-"));
  if (direct !== null) return direct;
  // The session moved to another folder, such as a worktree, after it started.
  for (const folder of await readdir(projects).catch(() => [])) {
    const text = await read(folder);
    if (text !== null) return text;
  }
  return null;
}
