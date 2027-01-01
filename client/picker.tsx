import { useAgent, useTranslation, type PluginClientContext, type PluginComposerPillItemProps, type PluginComposerPillPopoverProps, type PluginHostProps } from "@getpaseo/plugin/client";
import { ComposerPill, Icon, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useMemo, useState } from "react";
import { PixelRatio, Pressable, Text, useWindowDimensions, View } from "react-native";
import { providers, type Category, type Provider } from "../shared/skills";
import { useCategories, useSkillList, useSummaryLanguage } from "./data";
import { messages } from "./messages";
import { categoryCounts, commandDraft, pickRows } from "./pick";
import { RowList } from "./row-list";
import type { Row } from "./select";
import { Button, Chip, errorText, KindBadge, Notice, wrapRow, type Colors } from "./ui";

/** Every row is the same height: padding, the name and two lines of summary. */
const ROW_PADDING = 14;
const ROW_TEXT = 56;
/** Under the search box. Paseo allows a popover 440. */
const BODY_HEIGHT = 390;

const providerOf = (name: string | undefined): Provider | null => providers.find((provider) => provider === name) ?? null;

/** The button above the composer that finds a skill by what it is for and writes its `/name` into the draft. */
export function createSkillPill(composers: PluginClientContext["composers"]) {
  function SkillPicker({ agentId, close, theme, layout }: PluginComposerPillPopoverProps) {
    const { colors } = theme;
    const { t } = useTranslation(messages);
    const toast = useToast();
    const provider = providerOf(useAgent(agentId, (agent) => agent.provider) ?? undefined);
    const skills = useSkillList(useSummaryLanguage());
    const job = useCategories();
    const sorting = job.state;
    const [query, setQuery] = useState("");
    const [category, setCategory] = useState<Category | null>(null);
    const { height } = useWindowDimensions();
    const all = useMemo(() => (provider ? pickRows(skills.data?.skills ?? [], provider, "") : []), [skills.data, provider]);
    const rows = useMemo(() => (provider ? pickRows(skills.data?.skills ?? [], provider, query, category) : []), [skills.data, provider, query, category]);
    const counts = useMemo(() => categoryCounts(all), [all]);
    const unsorted = useMemo(() => [...new Set(all.filter(({ skill }) => skill.categories === null).map(({ skill }) => skill.id))], [all]);
    const rowHeight = Math.ceil(ROW_PADDING + ROW_TEXT * PixelRatio.getFontScale());

    const choose = async ({ place }: Row) => {
      try {
        const [composer] = composers({ agentId });
        if (!composer) throw new Error(t("noComposer"));
        const draft = commandDraft(place.callName, composer.prompt);
        composer.setPrompt(draft);
        close();
        // The text is in already, so a refused focus is not a failure.
        await composer.focus({ selection: { start: draft.length, end: draft.length } }).catch(() => undefined);
      } catch (error) {
        toast.error(errorText(error));
      }
    };

    return (
      <View testID="hs-skill-picker" style={{ width: layout.compact ? "100%" : 420 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6, paddingHorizontal: 12, borderBottomWidth: 1, borderColor: colors.border }}>
          <Icon name="Search" size={14} color={colors.foregroundMuted} />
          <TextInput
            accessibilityLabel={t("pickSearch")}
            placeholder={t("pickSearch")}
            placeholderTextColor={colors.foregroundMuted}
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => query.trim() !== "" && rows[0] && void choose(rows[0])}
            // On a phone the keyboard would cover the list as the sheet opens.
            autoFocus={!layout.compact}
            autoCapitalize="none"
            autoCorrect={false}
            style={{ flex: 1, minWidth: 0, color: colors.foreground, fontSize: theme.fontSize?.base ?? 13, paddingVertical: 6, paddingHorizontal: 0, borderWidth: 0, outlineWidth: 0, backgroundColor: "transparent" }}
          />
        </View>
        {/* A phone's sheet keeps the height it opened with, so the list's room is there from the start. */}
        <View style={{ height: layout.compact ? height * 0.62 : BODY_HEIGHT }}>
          {counts.length > 0 && (
            <View role="radiogroup" aria-label={t("filter")} style={{ ...wrapRow, paddingVertical: 8, paddingHorizontal: 12, borderBottomWidth: 1, borderColor: colors.border }}>
              {counts.map(({ category: name, count }) => (
                <Chip key={name} title={`${t(`category_${name}`)} ${count}`} active={category === name} colors={colors} onPress={() => setCategory(category === name ? null : name)} />
              ))}
            </View>
          )}
          {skills.data && (sorting?.running || unsorted.length > 0) && (
            <View style={{ gap: 8, paddingVertical: 8, paddingHorizontal: 12, borderBottomWidth: 1, borderColor: colors.border }}>
              <Notice text={sorting?.running ? t("sorting", { done: sorting.done, total: sorting.total }) : t("sortAsk", { count: unsorted.length })} colors={colors} />
              {!sorting?.running && sorting && sorting.failed > 0 && <Notice text={t("sortFailed", { count: sorting.failed, error: sorting.error ?? "" })} colors={colors} tone="danger" />}
              {job.error && <Notice text={errorText(job.error)} colors={colors} tone="danger" />}
              {!sorting?.running && <View style={wrapRow}><Button title={t("sortStart")} icon="Tags" colors={colors} onPress={() => job.start(unsorted)} /></View>}
            </View>
          )}
          {(rows.length === 0 || skills.error) && (
            <View style={{ padding: 12 }}>
              <Notice text={skills.error ? errorText(skills.error) : t(skills.data ? "noMatch" : "loading")} colors={colors} tone={skills.error ? "danger" : "muted"} />
            </View>
          )}
          {rows.length > 0 && (
            <View style={{ flex: 1, minHeight: 0 }}>
              <RowList
                items={rows}
                rowHeight={rowHeight}
                keyOf={({ key }) => key}
                renderRow={(row) => <PickRow row={row} height={rowHeight} first={query.trim() !== "" && row === rows[0]} theme={theme} onPress={() => void choose(row)} />}
                resetOn={`${category}:${query}`}
              />
            </View>
          )}
        </View>
      </View>
    );
  }

  return function SkillPill({ agentId, openPopover }: PluginComposerPillItemProps) {
    const { t } = useTranslation(messages);
    const provider = providerOf(useAgent(agentId, (agent) => agent.provider) ?? undefined);
    // Skills of other agents are not read, so there would be nothing to choose.
    return provider && <ComposerPill icon="Blocks" label={t("title")} title={t("pickTitle")} onPress={() => openPopover(SkillPicker)} />;
  };
}

/** `first` is the row Enter chooses. */
function PickRow({ row: { skill, place }, height, first, theme, onPress }: { row: Row; height: number; first: boolean; theme: PluginHostProps["theme"]; onPress(): void }) {
  const colors: Colors = theme.colors;
  const { t } = useTranslation(messages);
  const [hovered, setHovered] = useState(false);
  const text = skill.summary ?? skill.description;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`/${place.callName}, ${text}`}
      onPress={onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={({ pressed }) => ({ height, overflow: "hidden", gap: 2, paddingVertical: ROW_PADDING / 2, paddingHorizontal: 12, backgroundColor: first || hovered || pressed ? colors.surface2 : "transparent" })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Text numberOfLines={1} style={{ color: colors.foreground, fontSize: 13, lineHeight: 18, fontWeight: "600", flexShrink: 1 }}>/{place.callName}</Text>
        {skill.kind === "command" && <KindBadge kind={skill.kind} text={t("command")} colors={colors} />}
      </View>
      <Text numberOfLines={2} style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>{text}</Text>
    </Pressable>
  );
}
