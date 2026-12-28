import type { Selection } from "./select.ts";

/** What the screen shows: the chosen tab, sort, filters and search, and the open skill's row. */
export type SkillView = { selection: Selection; openKey: string | null };

const START: SkillView = {
  selection: { tab: "shared", query: "", sort: "calls30", ascending: false, use: "all", source: "all", disabled: false },
  openKey: null,
};

/**
 * Kept outside the screen, per host, until the app closes. Paseo makes a new screen each time the
 * person comes back and can keep the old one hidden, so every copy reads the same view from here.
 */
const views = new Map<string, SkillView>();
const listeners = new Set<() => void>();

export const readView = (hostId: string): SkillView => views.get(hostId) ?? START;

export function updateView(hostId: string, change: (view: SkillView) => Partial<SkillView>): void {
  const view = readView(hostId);
  views.set(hostId, { ...view, ...change(view) });
  for (const listener of listeners) listener();
}

export function subscribeView(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
