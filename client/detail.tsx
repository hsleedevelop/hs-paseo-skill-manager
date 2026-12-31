import { useTranslation } from "@getpaseo/plugin/client";
import { copyText, Markdown, useToast } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Text, View } from "react-native";
import type { Skill, SkillDetail, TextBlock } from "../shared/skills";
import { usePickPrompts, useSkillDetail, type Summaries } from "./data";
import { formatDate, installedKey, usageParts } from "./format";
import { messages } from "./messages";
import { Body, Button, errorText, KindBadge, Notice, Section, Tag, wrapRow, type Colors } from "./ui";

export function DetailPane({ skill, callName, lang, summaries, colors }: { skill: Skill; callName: string; lang: string | null; summaries: Summaries; colors: Colors }) {
  const { t, locale } = useTranslation(messages);
  const toast = useToast();
  const detail = useSkillDetail(skill.id, lang);
  const [showBody, setShowBody] = useState(false);
  const data = detail.data;
  const file = data?.path.split(/[\\/]/).at(-1) ?? "";
  const copy = (path: string) => copyText(path).then(() => toast.show(t("copied")), (error: unknown) => toast.error(errorText(error)));
  return (
    <View style={{ gap: 20 }}>
      <View style={{ gap: 6 }}>
        <Text accessibilityRole="header" selectable style={{ color: colors.foreground, fontSize: 18, fontWeight: "600" }}>{callName}</Text>
        <View style={wrapRow}>
          <KindBadge kind={skill.kind} text={t(skill.kind)} colors={colors} />
          {skill.userOnly && <Tag text={t("userOnly")} colors={colors} />}
          {skill.installedAt !== null && <Notice text={t(installedKey(skill), { date: formatDate(skill.installedAt, locale) })} colors={colors} />}
        </View>
        {data && (
          <View style={wrapRow}>
            <Text selectable style={{ color: colors.foregroundMuted, fontSize: 12, flexShrink: 1 }}>{data.path}</Text>
            <Button title={t("copyPath")} icon="Copy" colors={colors} onPress={() => void copy(data.path)} />
          </View>
        )}
      </View>
      {detail.isPending && <Notice text={t("loading")} colors={colors} />}
      {detail.error && <Notice text={errorText(detail.error)} colors={colors} tone="danger" />}
      {data && (
        <>
          <Section title={t("summary")} colors={colors} trailing={data.summary && <Tag text={t("generated")} colors={colors} />}>
            {data.summary ? <Body colors={colors}>{data.summary}</Body> : (
              <View style={wrapRow}>
                <Button title={t("summarizeOne")} icon="Sparkles" primary colors={colors} disabled={summaries.state?.running || !lang} onPress={() => summaries.start({ ids: [skill.id], lang: lang! })} />
              </View>
            )}
          </Section>
          <Section title={t("description")} colors={colors}><Body colors={colors}>{data.description}</Body></Section>
          <Block title={t("triggers")} empty={t("noTriggers", { file })} block={data.triggers} colors={colors} />
          <Block title={t("examples")} empty={t("noExamples", { file })} block={data.examples} colors={colors} />
          <Section title={t("usage")} colors={colors}>
            {skill.places.map((place) => (
              <View key={`${place.tab}:${place.callName}`} style={wrapRow}>
                <Text style={{ color: colors.foreground, fontSize: 13, minWidth: 56 }}>{t(place.tab)}</Text>
                <Notice text={[place.callName, ...usageParts(place.usage, t), place.usage.lastAt ? t("lastUsed", { date: formatDate(place.usage.lastAt, locale) }) : ""].filter(Boolean).join(" · ")} colors={colors} />
                {!place.enabled && <Tag text={t("disabled")} colors={colors} tone="warning" />}
              </View>
            ))}
          </Section>
          {data.router && <RouterSection router={data.router} skill={skill} colors={colors} />}
          <Section title={file} colors={colors}>
            <View style={wrapRow}><Button title={t(showBody ? "hideDocument" : "showDocument", { file })} icon="FileText" colors={colors} onPress={() => setShowBody(!showBody)} /></View>
            {showBody && <Markdown>{data.body}</Markdown>}
            {showBody && data.bodyCut && <Notice text={t("cut")} colors={colors} />}
          </Section>
        </>
      )}
    </View>
  );
}

function Block({ title, empty, block, colors }: { title: string; empty: string; block: TextBlock | null; colors: Colors }) {
  const { t } = useTranslation(messages);
  return (
    <Section title={title} colors={colors} trailing={block && <Tag text={t(block.origin)} colors={colors} />}>
      {!block && <Notice text={empty} colors={colors} />}
      {/* An original example is a piece of Markdown; everything else is a list of short lines. */}
      {block?.items.length === 1 && block.items[0]!.includes("\n") ? <Markdown>{block.items[0]!}</Markdown> : block?.items.map((item) => (
        <View key={item} style={{ flexDirection: "row", gap: 7 }}>
          <Text style={{ color: colors.foregroundMuted, fontSize: 13, lineHeight: 20 }}>•</Text>
          <View style={{ flex: 1 }}><Body colors={colors}>{item}</Body></View>
        </View>
      ))}
    </Section>
  );
}

const KINDS = { suggest: "kindSuggest", brief: "kindBrief" } as const;
const OUTCOMES = { called: "outcomeCalled", attached: "outcomeAttached", ignored: "outcomeIgnored" } as const;

function RouterSection({ router, skill, colors }: { router: NonNullable<SkillDetail["router"]>; skill: Skill; colors: Colors }) {
  const { t, locale } = useTranslation(messages);
  const prompts = usePickPrompts(router.picks.map(({ id }) => id));
  return (
    <Section title={t("router")} colors={colors}>
      <Notice text={router.briefOn ? t("routerIntro", { min: router.briefMinChars }) : t("routerIntroNoBrief")} colors={colors} />
      {router.excluded && <Notice text={t("excluded")} colors={colors} tone="warning" />}
      {router.briefOn && !router.excluded && router.catalog.length === 0 && <Notice text={t("notInCatalog")} colors={colors} />}
      {router.catalog.map(({ signal, role, when }) => (
        <View key={`${role}:${signal}:${when}`} style={{ gap: 2 }}>
          <Notice text={t(role === "default" ? "catalogDefault" : "catalogAlternative")} colors={colors} />
          <Body colors={colors}>{when ? `${signal} → ${when}` : signal}</Body>
        </View>
      ))}
      <Body colors={colors}>{skill.router?.picks ? t("picks", skill.router) : t("noPicks")}</Body>
      {router.picks.length > 0 && <Notice text={`${t("recentPicks")} · ${t("promptHint")}`} colors={colors} />}
      {router.attaches && router.picks.some(({ kind, outcome }) => kind === "suggest" && outcome === "ignored") && <Notice text={t("attachHint")} colors={colors} />}
      {prompts.error && <Notice text={errorText(prompts.error)} colors={colors} tone="danger" />}
      {router.picks.map((pick) => {
        const prompt = prompts.data?.prompts[pick.id];
        return (
          <View key={pick.id} style={{ gap: 4, padding: 10, borderRadius: 8, borderWidth: 1, borderColor: colors.border }}>
            <View style={wrapRow}>
              <Notice text={formatDate(pick.at, locale, true)} colors={colors} />
              <Tag text={t(KINDS[pick.kind])} colors={colors} />
              <Tag text={t(OUTCOMES[pick.outcome])} colors={colors} tone={pick.outcome === "ignored" ? "muted" : "success"} />
            </View>
            {prompt ? <Body colors={colors}>{prompt}</Body> : <Notice text={prompts.isPending ? t("loading") : t("noPrompt")} colors={colors} />}
          </View>
        );
      })}
    </Section>
  );
}
