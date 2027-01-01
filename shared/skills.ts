import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/** `shared` is `~/.agents/skills`; the others are the agent providers this plugin can read. */
export const tabs = ["shared", "claude", "codex", "cursor"] as const;
export type Tab = (typeof tabs)[number];
export const providers = ["claude", "codex", "cursor"] as const;
export type Provider = (typeof providers)[number];

/** Where the skill came from: the person's folder, a plugin, a claude.ai account, or the tool itself. */
export const sources = ["user", "plugin", "account", "builtin"] as const;
export type Source = (typeof sources)[number];

/** A folder with a SKILL.md, or a plugin's `commands/<name>.md`. */
export const kinds = ["skill", "command"] as const;
export type Kind = (typeof kinds)[number];

/** The situations the picker above the composer sorts by, in the order it shows them. */
export const categories = ["explain", "plan", "build", "fix", "review", "tune", "organize", "results", "media", "research", "delegate", "ship", "control", "setup"] as const;
export type Category = (typeof categories)[number];

export const usageSchema = z.object({
  /** Times the model called the skill or the person ran it by name. */
  calls: z.number(),
  calls30: z.number(),
  /** Sessions in which SKILL.md was opened. An estimate: editing or browsing the file counts too. */
  reads: z.number(),
  lastAt: z.number().nullable(),
});
export type Usage = z.infer<typeof usageSchema>;

export const placeSchema = z.object({
  tab: z.enum(tabs),
  /** The name it is called by there, such as `mattpocock:tdd`. */
  callName: z.string(),
  source: z.enum(sources),
  plugin: z.string().nullable(),
  /** False when the plugin that brings it is turned off. */
  enabled: z.boolean(),
  usage: usageSchema,
});
export type Place = z.infer<typeof placeSchema>;

export const skillSchema = z.object({
  id: z.string(),
  kind: z.enum(kinds),
  name: z.string(),
  description: z.string(),
  /** The generated one-line summary in the requested language. */
  summary: z.string().nullable(),
  /** The situations it is for, best fit first. Null until it is sorted. */
  categories: z.array(z.enum(categories)).nullable(),
  /** Only the person can run it (`disable-model-invocation: true`). */
  userOnly: z.boolean(),
  installedAt: z.number().nullable(),
  /** False when the date is only the folder's creation time. */
  installedKnown: z.boolean(),
  places: z.array(placeSchema),
  /** How often hs-router picked it, and how often it then ran before the next prompt. */
  router: z.object({ picks: z.number(), followed: z.number() }).nullable(),
});
export type Skill = z.infer<typeof skillSchema>;

export const scanSchema = z.object({ running: z.boolean(), done: z.number(), total: z.number(), finishedAt: z.number().nullable(), error: z.string().nullable() });
export type Scan = z.infer<typeof scanSchema>;

const lang = z.string().regex(/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/);
const skillId = z.string().regex(/^[0-9a-f]{16}$/);

export const listSkills = defineRpc({
  name: "skills.list",
  input: z.object({ lang }),
  output: z.object({
    skills: z.array(skillSchema),
    tabs: z.array(z.enum(tabs)),
    /** Recorded names with no file on this host: built in, renamed or removed. */
    unmatched: z.array(z.object({ provider: z.enum(providers), name: z.string(), calls: z.number(), lastAt: z.number() })),
    /** The oldest recorded call, so a low count can be read against it. */
    since: z.record(z.string(), z.number()),
    scan: scanSchema,
  }),
});

const textBlock = z.object({ origin: z.enum(["original", "generated"]), items: z.array(z.string()) });
export type TextBlock = z.infer<typeof textBlock>;

export const pickSchema = z.object({
  id: z.string(),
  at: z.number(),
  /** `suggest` reads every skill's description; `brief` picks from the catalog for a long prompt. */
  kind: z.enum(["suggest", "brief"]),
  reason: z.string().nullable(),
  outcome: z.enum(["called", "attached", "ignored"]),
});
export type Pick = z.infer<typeof pickSchema>;

export const skillDetail = defineRpc({
  name: "skills.detail",
  input: z.object({ id: skillId, lang }),
  output: z.object({
    path: z.string(),
    body: z.string(),
    bodyCut: z.boolean(),
    description: z.string(),
    summary: z.string().nullable(),
    triggers: textBlock.nullable(),
    examples: textBlock.nullable(),
    router: z.object({
      excluded: z.boolean(),
      briefOn: z.boolean(),
      briefMinChars: z.number(),
      /** A pick by description sends SKILL.md along, which the log does not record per pick. */
      attaches: z.boolean(),
      catalog: z.array(z.object({ signal: z.string(), role: z.enum(["default", "alternative"]), when: z.string().nullable(), call: z.string().nullable() })),
      picks: z.array(pickSchema),
    }).nullable(),
  }),
});
export type SkillDetail = z.output<typeof skillDetail.output>;

/** The skill a name in Claude's records means, such as the one another plugin asks this one to open. */
export const findSkill = defineRpc({
  name: "skills.find",
  input: z.object({ name: z.string().min(1).max(200) }),
  output: z.object({ id: z.string().nullable() }),
});

/** Reads the opening of the prompts from Claude's transcripts. They are never stored by the plugin. */
export const pickPrompts = defineRpc({
  name: "router.prompts",
  input: z.object({ ids: z.array(z.string()).max(30) }),
  output: z.object({ prompts: z.record(z.string(), z.string().nullable()) }),
});

export const refreshSkills = defineRpc({ name: "skills.refresh", input: z.object({}), output: scanSchema });

const jobState = z.object({ running: z.boolean(), done: z.number(), failed: z.number(), total: z.number(), error: z.string().nullable() });
export type JobState = z.infer<typeof jobState>;
export const startSummaries = defineRpc({ name: "summaries.start", input: z.object({ ids: z.array(skillId).min(1).max(2000), lang }), output: jobState });
export const getSummaries = defineRpc({ name: "summaries.state", input: z.object({}), output: jobState });
export const stopSummaries = defineRpc({ name: "summaries.stop", input: z.object({}), output: jobState });

/** Sends the names and descriptions of these skills to Claude to sort them into `categories`. */
export const startCategories = defineRpc({ name: "categories.start", input: z.object({ ids: z.array(skillId).min(1).max(2000) }), output: jobState });
export const getCategories = defineRpc({ name: "categories.state", input: z.object({}), output: jobState });
