import assert from "node:assert/strict";
import { test } from "node:test";
import { categoryCounts, commandDraft, pickRows } from "../client/pick.ts";
import type { Place, Skill } from "../shared/skills.ts";

const make = (callName: string, calls30: number, more: Partial<Skill> = {}, place: Partial<Place> = {}): Skill => ({
  id: `${callName}-${more.kind ?? "skill"}`, kind: "skill", name: callName, description: "", summary: null, categories: null, userOnly: false, installedAt: null, installedKnown: true, router: null,
  places: [{ tab: "claude", callName, source: "user", plugin: null, enabled: true, usage: { calls: calls30, calls30, reads: 0, lastAt: null }, ...place }], ...more,
});
const skills = [
  make("video", 1, { summary: "영상을 요약합니다" }),
  make("notes", 9, { summary: "회의를 정리하고 video 링크를 답니다" }),
  make("off", 20, {}, { enabled: false }),
  make("other", 30, {}, { tab: "codex" }),
  make("p:ship", 0),
  make("p:ship", 0, { kind: "command" }),
];
const names = (query: string) => pickRows(skills, "claude", query).map(({ place }) => place.callName);

test("offers what the agent can run, most used first, one entry per name", () => {
  assert.deepEqual(names(""), ["notes", "video", "p:ship"]);
  assert.equal(pickRows(skills, "claude", "ship")[0]!.skill.kind, "command");
  assert.deepEqual(pickRows(skills, "codex", "").map(({ place }) => place.callName), ["other"]);
});

test("finds a skill by its Korean summary, and by name before mentions", () => {
  assert.deepEqual(names("영상 요약"), ["video"]);
  assert.deepEqual(names("video"), ["video", "notes"]);
});

test("a category lists its best fits first, and search stays inside it", () => {
  const sorted = [make("second", 9, { categories: ["fix", "explain"] }), make("how", 1, { categories: ["explain"] }), make("new", 5)];
  const inside = (query: string) => pickRows(sorted, "claude", query, "explain").map(({ place }) => place.callName);
  assert.deepEqual(inside(""), ["how", "second"]);
  assert.deepEqual(inside("new"), []);
  assert.deepEqual(categoryCounts(pickRows(sorted, "claude", "")), [{ category: "explain", count: 2 }, { category: "fix", count: 1 }]);
});

test("the command goes in front and keeps what was typed", () => {
  assert.equal(commandDraft("a:b", ""), "/a:b ");
  assert.equal(commandDraft("a:b", "이 영상 봐 줘"), "/a:b 이 영상 봐 줘");
  assert.equal(commandDraft("a:b", "/"), "/a:b ");
  assert.equal(commandDraft("a:b", "/old:one 인자\n둘째 줄"), "/a:b 인자\n둘째 줄");
  assert.equal(commandDraft("a:b", "/tmp/x 파일을 봐"), "/a:b /tmp/x 파일을 봐");
});
