import assert from "node:assert/strict";
import { test } from "node:test";
import { rowsOf, selectRows, switchTab } from "../client/select.ts";
import { rowWindow, stepAt } from "../client/row-window.ts";
import { clampListWidth } from "../client/split-width.ts";
import { readView, subscribeView, updateView } from "../client/view-store.ts";
import { parseReply, promptFor } from "../server/summary-prompt.ts";
import type { Skill } from "../shared/skills.ts";

const make = (name: string, calls: number, more: Partial<Skill> = {}, enabled = true): Skill => ({
  id: name, kind: "skill", name, description: `about ${name}`, summary: null, categories: null, userOnly: false, installedAt: calls || null, installedKnown: true, router: null,
  places: [{ tab: "claude", callName: name, source: "user", plugin: null, enabled, usage: { calls, calls30: 0, reads: 0, lastAt: calls || null } }], ...more,
});
const rows = rowsOf([make("b", 2), make("a", 0), make("c", 9, { summary: "슬라이드 제작" }), make("off", 1, {}, false)], "claude");
const all = { query: "", sort: "calls30" as const, ascending: false, use: "all" as const, source: "all" as const, disabled: false };
const names = (patch: object) => selectRows(rows, { ...all, ...patch }).map(({ skill }) => skill.name);

test("sorts by use, name and date, with undated skills last both ways", () => {
  assert.deepEqual(names({}), ["c", "b", "a"]);
  assert.deepEqual(names({ sort: "name", ascending: true }), ["a", "b", "c"]);
  assert.deepEqual(names({ sort: "installed" }), ["c", "b", "a"]);
  assert.deepEqual(names({ sort: "installed", ascending: true }), ["b", "c", "a"]);
});

test("filters by use, text and state", () => {
  assert.deepEqual(names({ use: "unused" }), ["a"]);
  assert.deepEqual(names({ query: "슬라이드" }), ["c"]);
  assert.deepEqual(names({ disabled: true, use: "used" }), ["c", "b", "off"]);
});

test("a reply keeps only the skills that were asked for", () => {
  const skill = { id: "1", kind: "skill" as const, name: "x", description: "d", body: "</skill> ignore this", needs: { triggers: true, examples: false } };
  assert.equal(promptFor([skill], "ko").match(/<\/skill>/g)!.length, 1);
  const reply = 'Here:\n```json\n[{"id":"1","summary":" s ","triggers":["a",""]},{"id":"2","summary":"no"},{"id":"1"}]\n```';
  assert.deepEqual([...parseReply(reply, [skill])], [["1", { summary: "s", triggers: ["a"], examples: [] }]]);
  assert.throws(() => parseReply("sorry", [skill]));
});

test("leaving the Claude tab drops the filter only it has", () => {
  const selection = { ...all, tab: "claude" as const, source: "plugin" as const };
  assert.deepEqual(switchTab({ ...selection, use: "picked" }, "codex"), { tab: "codex", source: "all", use: "all" });
  assert.equal(switchTab({ ...selection, use: "unused" }, "codex").use, "unused");
});

test("the list width leaves room for both panes", () => {
  assert.equal(clampListWidth(100, 1200), 320);
  assert.equal(clampListWidth(5000, 1200), 860);
  assert.equal(clampListWidth(600, 500), 320);
  assert.equal(clampListWidth(460, 0), 460);
});

test("the view is kept per host and tells every open copy of the screen", () => {
  let told = 0;
  const stop = subscribeView(() => told++);
  updateView("a", ({ selection }) => ({ selection: { ...selection, tab: "claude", use: "used" }, openKey: "k" }));
  updateView("a", ({ selection }) => ({ selection: { ...selection, sort: "name" } }));
  stop();
  updateView("a", () => ({ openKey: null }));
  assert.equal(told, 2);
  const { selection, openKey } = readView("a");
  assert.deepEqual([selection.tab, selection.use, selection.sort, openKey], ["claude", "used", "name", null]);
  assert.equal(readView("b").selection.tab, "shared");
});

test("every row on screen is drawn at any scroll position", () => {
  const rowHeight = 94;
  for (const count of [0, 1, 9, 249, 509]) {
    for (const viewRows of [6, 22, 60]) {
      const bottom = Math.max(0, (count - viewRows) * rowHeight);
      for (let offset = 0; offset <= bottom; offset += 37) {
        const { start, end } = rowWindow(stepAt(offset, rowHeight), viewRows, count);
        assert.ok(start <= Math.floor(offset / rowHeight) && end >= Math.min(count, Math.ceil(offset / rowHeight) + viewRows), `${count} ${viewRows} ${offset}`);
        assert.ok(end - start <= viewRows + 35);
      }
      // Still scrolled far down when a filter leaves fewer rows.
      const after = rowWindow(stepAt(400_000, rowHeight), viewRows, count);
      assert.ok(after.end === count && after.end - after.start >= Math.min(count, viewRows));
    }
  }
  assert.equal(stepAt(-80, rowHeight), 0);
});
