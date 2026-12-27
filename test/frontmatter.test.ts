import assert from "node:assert/strict";
import { test } from "node:test";
import { originalExample, originalTriggers, parseSkill } from "../server/frontmatter.ts";

test("reads plain, quoted, folded and list fields", () => {
  const skill = parseSkill(`---\nname: demo\ndescription: >-\n  Does one thing.\n  Use when asked.\nquote: "a: \\"b\\""\nsingle: 'it''s'\ntriggers:\n  - one\n  - "two words"\nmetadata:\n  version: "3"\ninline: [a, "b"]\n---\n# Body\n`);
  assert.equal(skill.fields.description, "Does one thing. Use when asked.");
  assert.equal(skill.fields.quote, 'a: "b"');
  assert.equal(skill.fields.single, "it's");
  assert.deepEqual(skill.lists, { triggers: ["one", "two words"], inline: ["a", "b"] });
  assert.equal(skill.fields.version, undefined);
  assert.equal(skill.body, "# Body\n");
});

test("a file without frontmatter is all body", () => {
  assert.deepEqual(parseSkill("# Hi"), { fields: {}, lists: {}, body: "# Hi" });
});

test("triggers come from the list, else from the description's use-when sentences", () => {
  assert.deepEqual(originalTriggers(parseSkill("---\ndescription: Makes decks. Use when the user asks for slides.\n---\n")), ["Use when the user asks for slides."]);
  assert.deepEqual(originalTriggers(parseSkill("---\ndescription: 영상을 요약한다. 영상 링크를 받았을 때 사용한다.\n---\n")), ["영상 링크를 받았을 때 사용한다."]);
  assert.deepEqual(originalTriggers(parseSkill("---\ndescription: Makes decks.\n---\n")), []);
});

test("the example section ends at the next heading of its level and ignores headings in code", () => {
  const body = "# T\n## Examples\nfirst\n### Sub\n```sh\n# not a heading\n```\n## Next\nno";
  assert.equal(originalExample({ fields: {}, lists: {}, body }), "first\n### Sub\n```sh\n# not a heading\n```");
  assert.equal(originalExample({ fields: {}, lists: {}, body: "# T\ntext" }), null);
});

test("a long example is cut with its code fence closed", () => {
  const text = originalExample({ fields: {}, lists: {}, body: `## Usage\n\`\`\`\n${"line\n".repeat(900)}\`\`\`` })!;
  assert.ok(text.length < 1_700);
  assert.equal(text.match(/^```/gm)!.length % 2, 0);
});
