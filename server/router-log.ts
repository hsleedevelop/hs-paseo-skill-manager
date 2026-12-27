export type PickRow = { id: string; session: string; cwd: string; kind: "suggest" | "brief"; at: number; skill: string | null; reason: string | null; attached: boolean };

/**
 * The skill decisions in one hs-router log. Rows without a pick are kept, because the next decision
 * marks where the turn of the last one ended.
 */
export function pickRows(text: string): PickRow[] {
  const rows: PickRow[] = [];
  for (const line of text.split("\n")) {
    if (!line.includes('"kind":"skill"') && !line.includes('"kind":"brief"')) continue;
    let row: Record<string, unknown>;
    try {
      row = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    const at = Date.parse(String(row.ts));
    if (Number.isNaN(at)) continue;
    const kind = row.kind === "skill" ? "suggest" : "brief";
    const session = String(row.session ?? "");
    rows.push({
      id: `${session}:${kind}:${at}`, session, cwd: String(row.cwd ?? ""), kind, at,
      skill: typeof row.skill === "string" ? row.skill.replace(/^\//, "") : null,
      reason: typeof row.reason === "string" ? row.reason : null,
      attached: row.attached === true,
    });
  }
  return rows;
}

export type CatalogRow = { skill: string; signal: string; role: "default" | "alternative"; when: string | null; call: string | null };

const plain = (cell: string) => cell.replace(/`/g, "").trim();
const NAME = /`\/([\w:.-]+)`/;

/**
 * The tables in prompt-rec's catalog.md: a row's default skill, and the alternatives it names as
 * "condition → `/skill`" in its last column.
 */
export function parseCatalog(markdown: string): CatalogRow[] {
  const rows: CatalogRow[] = [];
  for (const line of markdown.split("\n")) {
    if (!line.startsWith("|")) continue;
    const cells = line.split(/(?<!\\)\|/).slice(1, -1).map((cell) => cell.trim());
    const skill = NAME.exec(cells[1] ?? "")?.[1];
    if (!skill) continue;
    const signal = plain(cells[0]!);
    rows.push({ skill, signal, role: "default", when: null, call: plain(cells[2] ?? "") || null });
    for (const [, when, name, call] of (cells.at(-1) ?? "").matchAll(/([^→]*?)\s*→\s*`\/([\w:.-]+)`(?:\s*\(([^)]*)\))?[^→.]*?(?:\.|$)/g)) {
      rows.push({ skill: name!, signal, role: "alternative", when: plain(when!).replace(/^[.\s]+/, "") || null, call: call ? plain(call) : null });
    }
  }
  return rows;
}
