import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const skillSettings = defineSettings({
  id: "hs-skill-manager",
  scope: "host",
  version: 1,
  schema: z.object({
    /** Language of the summaries; `auto` follows the Paseo app. */
    language: z.enum(["auto", "ko", "en", "ja", "zh-CN"]).default("auto"),
    /** Passed to `claude --model`. */
    model: z.enum(["haiku", "sonnet", "opus"]).default("haiku"),
  }),
});
export type SkillSettings = z.output<typeof skillSettings.schema>;

/** Kept on each device, because it depends on the size of its screen. */
export const layoutSettings = defineSettings({
  id: "hs-skill-manager-layout",
  scope: "device",
  version: 1,
  schema: z.object({ listWidth: z.number().int().min(200).max(4000).default(460) }),
});
