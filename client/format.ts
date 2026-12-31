import { useTranslation } from "@getpaseo/plugin/client";
import type { Skill, Usage } from "../shared/skills";
import { messages } from "./messages";

const useMessages = () => useTranslation(messages);
type Translate = ReturnType<typeof useMessages>["t"];

export function formatDate(at: number, locale: string, time = false): string {
  return new Intl.DateTimeFormat(locale, time ? { dateStyle: "short", timeStyle: "short" } : { dateStyle: "medium" }).format(at);
}

/** The message for an install date, which for some entries is only when the folder or file was made. */
export const installedKey = ({ installedKnown, kind }: Skill) => (installedKnown ? "installed" : kind === "command" ? "fileMade" : "installedGuess");

export function usageParts(usage: Usage, t: Translate): string[] {
  const parts = usage.calls > 0 ? [t("calls30", { count: usage.calls30 }), t("callsTotal", { count: usage.calls })] : usage.reads > 0 ? [] : [t("noCalls")];
  return usage.reads > 0 ? [...parts, t("reads", { count: usage.reads })] : parts;
}
