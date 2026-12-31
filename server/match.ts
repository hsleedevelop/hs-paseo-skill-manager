import type { Provider } from "../shared/skills.ts";
import type { FoundSkill } from "./inventory.ts";

/**
 * Finds the skill a recorded name means. A path wins, then the exact name. A bare name also means
 * the one plugin skill that ends in it, as with `grilling` from before it moved to a plugin, unless
 * `builtin` says the agent ships that name itself. A prefixed name is never guessed: the same last
 * part in two plugins is two skills. When a plugin has a command and a skill of one name, Claude Code
 * runs the command. A bare name never means a command, since built-in ones such as `/doctor` share it.
 */
export function matcher(skills: readonly FoundSkill[], provider: Provider, builtin: ReadonlySet<string> = new Set()) {
  const byPath = new Map<string, FoundSkill>();
  const byName = new Map<string, FoundSkill>();
  const byTail = new Map<string, Set<FoundSkill>>();
  const rank = { user: 0, account: 1, plugin: 2, builtin: 3 } as const;
  const entries = skills
    .flatMap((skill) => skill.places.filter(({ tab }) => tab === provider).map((place) => ({ skill, place })))
    .sort((a, b) => Number(b.place.enabled) - Number(a.place.enabled) || rank[a.place.source] - rank[b.place.source] || Number(b.skill.kind === "command") - Number(a.skill.kind === "command"));
  for (const { skill, place } of entries) {
    byPath.set(skill.path, skill);
    if (!byName.has(place.callName)) byName.set(place.callName, skill);
    if (skill.kind === "command") continue;
    const tail = place.callName.split(":").at(-1)!;
    byTail.set(tail, (byTail.get(tail) ?? new Set()).add(skill));
  }
  return (name: string, path: string | null = null): FoundSkill | null => {
    const exact = (path && byPath.get(path)) || byName.get(name);
    if (exact) return exact;
    if (name.includes(":") || builtin.has(name)) return null;
    const tails = byTail.get(name);
    return tails?.size === 1 ? [...tails][0]! : null;
  };
}
