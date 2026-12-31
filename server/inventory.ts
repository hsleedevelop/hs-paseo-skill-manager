import { createHash } from "node:crypto";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import type { Kind, Provider, Source, Tab } from "../shared/skills.ts";
import { parseSkill, type Frontmatter } from "./frontmatter.ts";
import type { Roots } from "./paths.ts";

export type FoundPlace = { tab: Tab; callName: string; source: Source; plugin: string | null; enabled: boolean };
export type FoundSkill = {
  id: string;
  kind: Kind;
  name: string;
  /** The real file, after links. */
  path: string;
  description: string;
  hash: string;
  parsed: Frontmatter;
  userOnly: boolean;
  installedAt: number | null;
  installedKnown: boolean;
  places: FoundPlace[];
};
export type Inventory = { skills: FoundSkill[]; tabs: Tab[]; routerDir: string | null; settings: ClaudeSettings };
export type ClaudeSettings = { env?: Record<string, string>; enabledPlugins?: Record<string, boolean>; pluginConfigs?: Record<string, { options?: Record<string, unknown> }> };

/** `named`: called by the name in its frontmatter, as Claude Code does for plugin skills. */
type Candidate = FoundPlace & { file: string; installedAt?: number; named?: boolean; kind?: Kind };

async function json<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as T;
  } catch {
    return null;
  }
}

const list = (dir: string) => readdir(dir).catch(() => [] as string[]);
const exists = (path: string) => stat(path).then(() => true, () => false);
const dateOf = (value: string | number | undefined) => {
  const time = value === undefined ? NaN : new Date(value).getTime();
  return Number.isFinite(time) ? time : undefined;
};

/** The skill folders directly inside `dir`. */
async function skillsIn(dir: string): Promise<string[]> {
  const files = (await list(dir)).map((name) => join(dir, name, "SKILL.md"));
  const found = await Promise.all(files.map(exists));
  return files.filter((_, index) => found[index]);
}

/** A plugin's skills: the paths it declares, else its `skills` folder, else a SKILL.md at its root. */
async function pluginSkills(root: string, declared: unknown): Promise<string[]> {
  const paths = (Array.isArray(declared) ? declared : [declared]).filter((path): path is string => typeof path === "string");
  const files: string[] = [];
  for (const path of paths.length > 0 ? paths : ["skills"]) {
    const dir = resolve(root, path);
    if (await exists(join(dir, "SKILL.md"))) files.push(join(dir, "SKILL.md"));
    else files.push(...(await skillsIn(dir)));
  }
  if (files.length === 0 && (await exists(join(root, "SKILL.md")))) files.push(join(root, "SKILL.md"));
  return files;
}

/**
 * A plugin's commands: the files and folders it declares instead of its `commands` folder. In an object
 * the key is the name, and an entry with inline `content` has no file to show.
 */
async function pluginCommands(root: string, declared: unknown): Promise<{ name: string; file: string }[]> {
  if (declared && typeof declared === "object" && !Array.isArray(declared)) {
    return Object.entries(declared).flatMap(([name, entry]) => (typeof entry?.source === "string" ? [{ name, file: resolve(root, entry.source) }] : []));
  }
  const paths = (Array.isArray(declared) ? declared : [declared]).filter((path): path is string => typeof path === "string");
  const files = await Promise.all((paths.length > 0 ? paths : ["commands"]).map(async (path) => {
    const full = resolve(root, path);
    return full.endsWith(".md") ? [full] : (await list(full)).filter((name) => name.endsWith(".md")).map((name) => join(full, name));
  }));
  return files.flat().map((file) => ({ name: basename(file, ".md"), file }));
}

type Manifest = { name?: string; skills?: unknown; commands?: unknown };
const manifestOf = (root: string, folder: string) => json<Manifest>(join(root, folder, "plugin.json"));

async function newest(dirs: string[]): Promise<string | null> {
  const times = await Promise.all(dirs.map((dir) => stat(dir).then((info) => (info.isDirectory() ? info.mtimeMs : -1), () => -1)));
  const best = times.indexOf(Math.max(...times));
  return best >= 0 && times[best]! >= 0 ? dirs[best]! : null;
}

/** `<organization>_<account>` as Claude Code names the synced folders, or null when nobody is signed in. */
async function signedInAccount(roots: Roots): Promise<string | null> {
  for (const file of [join(roots.claude, ".claude.json"), join(roots.home, ".claude.json")]) {
    const account = (await json<{ oauthAccount?: { organizationUuid?: string; accountUuid?: string } }>(file))?.oauthAccount;
    if (account?.organizationUuid && account.accountUuid) return `${account.organizationUuid}_${account.accountUuid}`;
  }
  return null;
}

/** Folders of accounts that were signed in before stay behind, and Claude Code does not use them. */
async function syncedFolder(dir: string, account: string | null): Promise<string | null> {
  if (account) return join(dir, account);
  return newest((await list(dir)).filter((name) => !name.startsWith(".")).map((name) => join(dir, name)));
}

/** The entries of a synced folder, where `name~g2` replaces `name`. Oldest first. */
async function newestCopies(dir: string | null): Promise<string[]> {
  if (!dir) return [];
  const copies = new Map<string, { name: string; generation: number }>();
  for (const name of (await list(dir)).filter((entry) => !entry.startsWith("."))) {
    const [, base, digits] = /^(.*?)(?:~g(\d+))?$/.exec(name)!;
    const generation = Number(digits ?? 1);
    if ((copies.get(base!)?.generation ?? 0) < generation) copies.set(base!, { name, generation });
  }
  return [...copies.values()].sort((a, b) => a.generation - b.generation).map(({ name }) => join(dir, name));
}

async function claudeSkills(roots: Roots, settings: ClaudeSettings): Promise<{ found: Candidate[]; routerDir: string | null }> {
  const found: Candidate[] = [];
  let routerDir: string | null = null;
  const add = (files: string[], plugin: string | null, source: Source, enabled: boolean, installedAt?: number, root?: string) => {
    for (const file of files) {
      const own = dirname(file) === root ? plugin! : basename(dirname(file));
      found.push({ tab: "claude", file, callName: plugin ? `${plugin}:${own}` : own, source, plugin, enabled, installedAt, named: plugin !== null });
    }
  };
  const addPlugin = async (root: string, plugin: string, declared: { skills?: unknown; commands?: unknown }, source: Source, enabled: boolean, installedAt?: number) => {
    add(await pluginSkills(root, declared.skills), plugin, source, enabled, installedAt, root);
    for (const { name, file } of await pluginCommands(root, declared.commands)) {
      found.push({ tab: "claude", file, kind: "command", callName: `${plugin}:${name}`, source, plugin, enabled, installedAt });
    }
  };
  add(await skillsIn(join(roots.claude, "skills")), null, "user", true);

  const installed = await json<{ plugins?: Record<string, { installPath: string; installedAt?: string; entryDeclarations?: { skills?: unknown; commands?: unknown } }[]> }>(join(roots.claude, "plugins", "installed_plugins.json"));
  for (const [key, entries] of Object.entries(installed?.plugins ?? {})) {
    const entry = entries[0];
    if (!entry) continue;
    const manifest = await manifestOf(entry.installPath, ".claude-plugin");
    const plugin = manifest?.name ?? key.split("@")[0]!;
    const enabled = settings.enabledPlugins?.[key] === true;
    if (plugin === "hs-router" && enabled) routerDir = entry.installPath;
    const declared = { skills: entry.entryDeclarations?.skills ?? manifest?.skills, commands: entry.entryDeclarations?.commands ?? manifest?.commands };
    await addPlugin(entry.installPath, plugin, declared, "plugin", enabled, dateOf(entry.installedAt));
  }

  // Checkouts loaded straight from a folder. The variable usually lives in settings.json, which the
  // daemon's own environment does not have.
  const folders = (settings.env?.CLAUDE_CODE_PLUGIN_DIRS ?? roots.pluginDirs).split(":").filter(Boolean);
  for (const folder of folders) {
    const root = folder.replace(/^~(?=\/)|^\$HOME(?=\/)/, roots.home);
    const manifest = await manifestOf(root, ".claude-plugin");
    if (!manifest) continue;
    const plugin = manifest.name ?? basename(root);
    if (plugin === "hs-router") routerDir = root;
    await addPlugin(root, plugin, manifest, "plugin", true);
  }

  // A plugin can also sit in the skills folder itself, where Superset puts its own.
  for (const name of await list(join(roots.claude, "skills"))) {
    const root = join(roots.claude, "skills", name);
    const manifest = await manifestOf(root, ".claude-plugin");
    if (manifest?.name && !(await exists(join(root, "SKILL.md")))) await addPlugin(root, manifest.name, manifest, "plugin", true);
  }

  // What the signed-in claude.ai account brings: plugins, and skills Claude Code calls `anthropic-skills:…`.
  const account = await signedInAccount(roots);
  const plugins = await syncedFolder(join(roots.claude, "plugins", "synced"), account);
  const byName = new Map<string, { root: string; manifest: Manifest }>();
  for (const root of await newestCopies(plugins)) {
    const manifest = await manifestOf(root, ".claude-plugin");
    if (manifest?.name) byName.set(manifest.name, { root, manifest });
  }
  for (const [plugin, { root, manifest }] of byName) {
    await addPlugin(root, plugin, manifest, "account", settings.enabledPlugins?.[`${plugin}@synced`] !== false);
  }
  const accountSkills = (await newestCopies(await syncedFolder(join(roots.claude, "skills", "synced"), account))).map((root) => join(root, "SKILL.md"));
  const present = await Promise.all(accountSkills.map(exists));
  add(accountSkills.filter((_, index) => present[index]), "anthropic-skills", "account", true);
  return { found, routerDir };
}

/** `[plugins."name@marketplace"]` tables of Codex's config.toml with their `enabled` value. */
export function codexPlugins(toml: string): { name: string; market: string; enabled: boolean }[] {
  const tables = toml.matchAll(/^\[plugins\."([^"@]+)@([^"]+)"\][^\n]*\n((?:(?!\[)[^\n]*(?:\n|$))*)/gm);
  return [...tables].map(([, name, market, body]) => ({ name: name!, market: market!, enabled: !/^\s*enabled\s*=\s*false/m.test(body!) }));
}

async function codexSkills(roots: Roots): Promise<Candidate[]> {
  const found: Candidate[] = [];
  const add = (files: string[], plugin: string | null, source: Source, enabled: boolean) => {
    for (const file of files) {
      const name = basename(dirname(file));
      found.push({ tab: "codex", file, callName: plugin ? `${plugin}:${name}` : name, source, plugin, enabled });
    }
  };
  add(await skillsIn(join(roots.codex, "skills")), null, "user", true);
  add(await skillsIn(join(roots.codex, "skills", ".system")), null, "builtin", true);
  const cache = join(roots.codex, "plugins", "cache");
  const configured = codexPlugins(await readFile(join(roots.codex, "config.toml"), "utf8").catch(() => ""));
  // Installed through the Codex app, which marks the folder instead of writing config.toml.
  const remote = "openai-curated-remote";
  for (const name of await list(join(cache, remote))) {
    if (await exists(join(cache, remote, name, ".codex-remote-plugin-install.json"))) configured.push({ name, market: remote, enabled: true });
  }
  for (const { name, market, enabled } of configured) {
    const dir = join(cache, market, name);
    const root = await newest((await list(dir)).filter((entry) => !entry.startsWith(".")).map((entry) => join(dir, entry)));
    if (!root) continue;
    const manifest = (await manifestOf(root, ".codex-plugin")) ?? (await manifestOf(root, ".claude-plugin"));
    add(await pluginSkills(root, manifest?.skills), manifest?.name ?? name, "plugin", enabled);
  }
  return found;
}

async function cursorSkills(roots: Roots): Promise<Candidate[]> {
  const found: Candidate[] = [];
  const add = (files: string[], plugin: string | null, source: Source) => {
    for (const file of files) found.push({ tab: "cursor", file, callName: basename(dirname(file)), source, plugin, enabled: true });
  };
  add(await skillsIn(join(roots.cursor, "skills")), null, "user");
  add(await skillsIn(join(roots.cursor, "skills-cursor")), null, "builtin");
  const cache = join(roots.cursor, "plugins", "cache", "cursor-public");
  for (const folder of await list(cache)) {
    const entries = await list(join(cache, folder));
    // The copy under a plugin's number is marked as installed; the one under its name is not.
    const root = await newest(entries.filter((name) => entries.includes(`${name}.installed`)).map((name) => join(cache, folder, name)));
    if (!root) continue;
    const manifest = await manifestOf(root, ".cursor-plugin");
    add(await pluginSkills(root, manifest?.skills), manifest?.name ?? folder, "plugin");
  }
  return found;
}

/** The providers turned on in Paseo. */
async function activeProviders(roots: Roots): Promise<Provider[]> {
  const config = await json<{ agents?: { providers?: Record<string, { enabled?: boolean }> } }>(join(roots.paseo, "config.json"));
  const set = config?.agents?.providers ?? {};
  const active: Provider[] = [];
  if (set.claude?.enabled !== false && (await exists(roots.claude))) active.push("claude");
  if (set.codex?.enabled !== false && (await exists(roots.codex))) active.push("codex");
  if (set.cursor && set.cursor.enabled !== false && (await exists(roots.cursor))) active.push("cursor");
  return active;
}

export async function readInventory(roots: Roots): Promise<Inventory> {
  const settings = (await json<ClaudeSettings>(join(roots.claude, "settings.json"))) ?? {};
  const active = await activeProviders(roots);
  const claude = active.includes("claude") ? await claudeSkills(roots, settings) : { found: [], routerDir: null };
  const shared = await skillsIn(join(roots.agents, "skills"));
  const lock = await json<{ skills?: Record<string, { installedAt?: string }> }>(join(roots.agents, ".skill-lock.json"));
  const candidates: Candidate[] = [
    ...shared.map((file): Candidate => {
      const callName = basename(dirname(file));
      return { tab: "shared", file, callName, source: "user", plugin: null, enabled: true, installedAt: dateOf(lock?.skills?.[callName]?.installedAt) };
    }),
    ...claude.found,
    ...(active.includes("codex") ? await codexSkills(roots) : []),
    ...(active.includes("cursor") ? await cursorSkills(roots) : []),
  ];
  // Codex and Cursor read the shared folder themselves; Claude Code needs a link.
  for (const tab of ["codex", "cursor"] as const) {
    if (active.includes(tab)) candidates.push(...shared.map((file): Candidate => ({ tab, file, callName: basename(dirname(file)), source: "user", plugin: null, enabled: true })));
  }

  const skills = new Map<string, FoundSkill>();
  for (const { file, installedAt, named, kind = "skill", ...place } of candidates) {
    try {
      const path = await realpath(file);
      let skill = skills.get(path);
      if (!skill) {
        const [text, folder] = await Promise.all([readFile(path, "utf8"), stat(kind === "command" ? path : dirname(path))]);
        const parsed = parseSkill(text);
        skill = {
          id: createHash("sha256").update(path).digest("hex").slice(0, 16),
          kind,
          name: place.callName.split(":").at(-1)!,
          path,
          description: parsed.fields.description ?? "",
          hash: createHash("sha256").update(text).digest("hex"),
          parsed,
          userOnly: parsed.fields["disable-model-invocation"] === "true",
          installedAt: folder.birthtimeMs || null,
          installedKnown: false,
          places: [],
        };
        skills.set(path, skill);
      }
      if (named && skill.parsed.fields.name) place.callName = `${place.plugin}:${skill.parsed.fields.name}`;
      if (installedAt !== undefined && !skill.installedKnown) Object.assign(skill, { installedAt, installedKnown: true });
      if (!skill.places.some(({ tab, callName }) => tab === place.tab && callName === place.callName)) skill.places.push(place);
    } catch {
      // Removed or unreadable since the folder was listed.
    }
  }
  return { skills: [...skills.values()], tabs: ["shared", ...active], routerDir: claude.routerDir, settings };
}
