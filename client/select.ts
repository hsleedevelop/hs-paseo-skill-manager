import type { Place, Skill, Source, Tab } from "../shared/skills.ts";

export const sorts = ["calls30", "calls", "last", "name", "installed"] as const;
export type Sort = (typeof sorts)[number];
export const uses = ["all", "used", "unused", "userOnly", "picked"] as const;
export type Use = (typeof uses)[number];
export type Selection = { tab: Tab; query: string; sort: Sort; ascending: boolean; use: Use; source: Source | "all"; disabled: boolean };
export type Row = { key: string; skill: Skill; place: Place };

/** The direction each sort starts in: names from A, everything else from the most or the latest. */
export const startsAscending = (sort: Sort) => sort === "name";

/** Drops the filters the other tab does not offer, which would hide its skills without a way back. */
export const switchTab = ({ use }: Selection, tab: Tab): Partial<Selection> => ({ tab, source: "all", use: use === "picked" && tab !== "claude" ? "all" : use });

export function rowsOf(skills: readonly Skill[], tab: Tab): Row[] {
  return skills.flatMap((skill) => skill.places.filter((place) => place.tab === tab).map((place) => ({ key: `${skill.id}:${place.callName}`, skill, place })));
}

const value = ({ skill, place }: Row, sort: Sort): number | null => ({
  calls30: place.usage.calls30, calls: place.usage.calls, last: place.usage.lastAt, installed: skill.installedAt, name: 0,
})[sort];

export function selectRows(rows: readonly Row[], { query, sort, ascending, use, source, disabled }: Omit<Selection, "tab">): Row[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const byName = (a: Row, b: Row) => a.place.callName.localeCompare(b.place.callName) || a.key.localeCompare(b.key);
  return rows
    .filter(({ skill, place }) => {
      if (!disabled && !place.enabled) return false;
      if (source !== "all" && place.source !== source) return false;
      if (use === "used" && place.usage.calls === 0) return false;
      if (use === "unused" && place.usage.calls + place.usage.reads > 0) return false;
      if (use === "userOnly" && !skill.userOnly) return false;
      if (use === "picked" && !skill.router?.picks) return false;
      const text = `${place.callName}\n${skill.description}\n${skill.summary ?? ""}`.toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => {
      if (sort === "name") return ascending ? byName(a, b) : byName(b, a);
      const [x, y] = [value(a, sort), value(b, sort)];
      // Skills without a date stay last either way.
      if (x === null || y === null) return x === y ? byName(a, b) : x === null ? 1 : -1;
      return (ascending ? x - y : y - x) || (sort === "calls30" ? b.place.usage.calls - a.place.usage.calls : 0) || b.place.usage.reads - a.place.usage.reads || byName(a, b);
    });
}
