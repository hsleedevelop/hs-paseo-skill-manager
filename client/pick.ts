import { categories, type Category, type Provider, type Skill } from "../shared/skills.ts";
import { rowsOf, selectRows, type Row } from "./select.ts";

/**
 * The skills an agent can run, most used in the last 30 days first. With a query, those whose name
 * has it come before those that only mention it. Two entries of one name are one choice, and Claude
 * Code runs the command. In a category, the skills it fits best come first.
 */
export function pickRows(skills: readonly Skill[], provider: Provider, query: string, category: Category | null = null): Row[] {
  const rows = selectRows(rowsOf(skills, provider), { query, sort: "calls30", ascending: false, use: "all", source: "all", disabled: false });
  const byName = new Map<string, Row>();
  for (const row of rows) {
    if (!byName.has(row.place.callName) || row.skill.kind === "command") byName.set(row.place.callName, row);
  }
  const inCategory = (place: number) => [...byName.values()].filter(({ skill }) => skill.categories?.[place] === category);
  const unique = category ? [...inCategory(0), ...inCategory(1)] : [...byName.values()];
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return unique;
  const named = ({ place }: Row) => words.every((word) => place.callName.toLowerCase().includes(word));
  return [...unique.filter(named), ...unique.filter((row) => !named(row))];
}

/** The categories that have a skill here, with how many. */
export function categoryCounts(rows: readonly Row[]): { category: Category; count: number }[] {
  return categories.map((category) => ({ category, count: rows.filter(({ skill }) => skill.categories?.includes(category)).length })).filter(({ count }) => count > 0);
}

/**
 * The draft with the command in front, where agents look for it, and the text already typed as its
 * arguments. A command already in front is replaced; a path such as `/tmp/x` is text.
 */
export function commandDraft(callName: string, draft: string): string {
  return `/${callName} ${draft.replace(/^\s*\/[^\s/]*(?=\s|$)/, "").trimStart()}`;
}
