export type Frontmatter = { fields: Record<string, string>; lists: Record<string, string[]>; body: string };

const unquote = (value: string) => {
  const text = value.trim();
  if (text.length > 1 && text.startsWith('"') && text.endsWith('"')) {
    try {
      return JSON.parse(text) as string;
    } catch {
      return text.slice(1, -1);
    }
  }
  if (text.length > 1 && text.startsWith("'") && text.endsWith("'")) return text.slice(1, -1).replaceAll("''", "'");
  return text;
};

/**
 * The part of YAML that SKILL.md files use at the top level: plain, quoted and folded strings, and
 * lists of strings. Nested maps are skipped.
 */
export function parseSkill(source: string): Frontmatter {
  const text = source.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");
  const match = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text);
  const result: Frontmatter = { fields: {}, lists: {}, body: match ? text.slice(match[0].length) : text };
  if (!match) return result;
  const lines = match[1]!.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const head = /^([A-Za-z][\w-]*):(?:[ \t]+(.*)|[ \t]*)$/.exec(lines[i]!);
    if (!head) continue;
    const key = head[1]!;
    const value = (head[2] ?? "").trim();
    const nested: string[] = [];
    while (i + 1 < lines.length && (/^\s/.test(lines[i + 1]!) || lines[i + 1] === "" || /^-\s/.test(lines[i + 1]!))) nested.push(lines[++i]!);
    if (/^[|>][+-]?\d*$/.test(value)) {
      const parts = nested.map((line) => line.trim());
      result.fields[key] = (value.startsWith("|") ? parts.join("\n") : parts.map((line) => line || "\n").join(" ")).trim();
    } else if (value === "" && nested.some((line) => /^\s*-\s+/.test(line))) {
      result.lists[key] = nested.flatMap((line) => /^\s*-\s+(.*)$/.exec(line)?.[1] ?? []).map(unquote).filter(Boolean);
    } else if (/^\[.*\]$/.test(value)) {
      result.lists[key] = value.slice(1, -1).split(",").map(unquote).filter(Boolean);
    } else if (value !== "") {
      result.fields[key] = unquote([value, ...nested.map((line) => line.trim())].filter(Boolean).join(" "));
    }
  }
  return result;
}

const TRIGGER_SENTENCE = /\b(?:use (?:this |it )?(?:skill )?(?:when|for|if|to|whenever|proactively)|triggers?\b|when the user|invoke (?:when|for))|(?:때|경우)(?:에|는|도)?[^.]*(?:사용|쓴다|호출)|(?:에|할 때) (?:사용|쓴)|트리거/i;

/** Trigger phrases the author wrote: a `triggers` list, or the description's "use when" sentences. */
export function originalTriggers(skill: Frontmatter): string[] {
  if (skill.lists.triggers?.length) return skill.lists.triggers;
  const sentences = [skill.fields.description ?? "", skill.fields.when_to_use ?? ""].join(" ").split(/(?<=[.!?。])\s+(?=[^a-z])/);
  return sentences.map((sentence) => sentence.trim()).filter((sentence) => TRIGGER_SENTENCE.test(sentence)).slice(0, 6);
}

const EXAMPLE_HEADING = /^(#{1,6})\s+.*(?:\bexamples?\b|\busage\b|예시|예제|사용법|사용 예)/i;
const MAX_EXAMPLE_CHARS = 1_600;

/** The first section whose heading promises examples or usage. */
export function originalExample(skill: Frontmatter): string | null {
  const lines = skill.body.split("\n");
  let fenced = false;
  let start = -1;
  let level = 0;
  let end = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^\s*(?:```|~~~)/.test(line)) fenced = !fenced;
    if (fenced) continue;
    if (start < 0) {
      const heading = EXAMPLE_HEADING.exec(line);
      if (heading) {
        start = i + 1;
        level = heading[1]!.length;
      }
    } else if ((/^(#{1,6})\s/.exec(line)?.[1]?.length ?? 7) <= level) {
      end = i;
      break;
    }
  }
  if (start < 0) return null;
  let text = lines.slice(start, end).join("\n").trim();
  if (text.length > MAX_EXAMPLE_CHARS) {
    text = text.slice(0, text.lastIndexOf("\n", MAX_EXAMPLE_CHARS) + 1 || MAX_EXAMPLE_CHARS).trimEnd();
    if ((text.match(/^\s*```/gm)?.length ?? 0) % 2 === 1) text += "\n```";
    text += "\n\n…";
  }
  return text || null;
}
