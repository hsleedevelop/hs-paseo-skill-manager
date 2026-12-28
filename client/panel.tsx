import { useTranslation, type PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { ScrollView } from "@getpaseo/plugin/client/ui";
import { useEffect } from "react";
import { z } from "zod";
import { useFindSkill, useSkills, useSummaries, useSummaryLanguage } from "./data";
import { DetailPane } from "./detail";
import { messages } from "./messages";
import { errorText, Notice } from "./ui";

export const skillPanelParams = z.object({ name: z.string().min(1).max(200) });

/** One skill in a workspace tab, by the name Claude calls it. The next name opened reuses the tab. */
export function SkillPanel({ theme: { colors }, params: { name }, tab: { setTitle } }: PluginWorkspacePanelProps<z.infer<typeof skillPanelParams>>) {
  const { t } = useTranslation(messages);
  const lang = useSummaryLanguage();
  const skills = useSkills(lang);
  const summaries = useSummaries();
  const found = useFindSkill(name);
  useEffect(() => setTitle(name), [name, setTitle]);

  const id = found.data?.id;
  const skill = skills.data?.skills.find((candidate) => candidate.id === id);
  const error = found.error ?? skills.error;
  const missing = found.data && skills.data && !skill;
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.surface0 }} contentContainerStyle={{ padding: 16, gap: 14, maxWidth: 820 }}>
      {skill && <DetailPane key={skill.id} skill={skill} callName={name} lang={lang} summaries={summaries} colors={colors} />}
      {!skill && (error
        ? <Notice text={errorText(error)} colors={colors} tone="danger" />
        : <Notice text={missing ? t("notListed", { name }) : t("loading")} colors={colors} />)}
    </ScrollView>
  );
}
