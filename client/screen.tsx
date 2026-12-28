import { useSettings, useTranslation, type PluginScreenProps } from "@getpaseo/plugin/client";
import { FlatList, Icon, ProviderIcon, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { PixelRatio, Pressable, Text, View, type FlatList as NativeFlatList } from "react-native";
import { skillSettings } from "../shared/settings";
import type { Source, Tab } from "../shared/skills";
import { useSkills, useSummaries, useSummaryLanguage } from "./data";
import { DetailPane } from "./detail";
import { formatDate, usageParts } from "./format";
import { messages } from "./messages";
import { rowsOf, selectRows, sorts, startsAscending, switchTab, uses, type Row, type Selection } from "./select";
import { SplitView } from "./split";
import { readView, subscribeView, updateView } from "./view-store";
import { Button, Chip, errorText, IconButton, Notice, Section, Tag, wrapRow, type Colors } from "./ui";

const SORTS = { calls30: "sortCalls30", calls: "sortCalls", last: "sortLast", name: "sortName", installed: "sortInstalled" } as const;
const SOURCES = { user: "sourceUser", plugin: "sourcePlugin", account: "sourceAccount", builtin: "sourceBuiltin" } as const;
/** Every row is the same height, so the list knows its full length before it draws it. */
const ROW_PADDING = 25;
const ROW_TEXT = 69;

export function SkillScreen({ theme, layout, host }: PluginScreenProps) {
  const { colors } = theme;
  const { t, locale } = useTranslation(messages);
  const lang = useSummaryLanguage();
  const skills = useSkills(lang);
  const summaries = useSummaries();
  const { selection, openKey } = useSyncExternalStore(subscribeView, () => readView(host.id));
  const setOpenKey = (key: string | null) => updateView(host.id, () => ({ openKey: key }));
  const [showSettings, setShowSettings] = useState(false);
  const [asking, setAsking] = useState(false);
  const { tab, query, sort, ascending, use, source, disabled } = selection;
  const scroller = useRef<NativeFlatList<Row>>(null);
  const rowHeight = Math.ceil(ROW_PADDING + ROW_TEXT * PixelRatio.getFontScale());
  // Another tab, sort or filter is another list, so it starts at its first row.
  useEffect(() => scroller.current?.scrollToOffset({ offset: 0, animated: false }), [selection]);
  const set = (patch: Partial<Selection>) => {
    setAsking(false);
    updateView(host.id, (view) => ({ selection: { ...view.selection, ...patch } }));
  };

  const data = skills.data;
  const all = useMemo(() => rowsOf(data?.skills ?? [], tab), [data, tab]);
  const rows = useMemo(() => selectRows(all, selection), [all, selection]);
  const present = useMemo(() => (Object.keys(SOURCES) as Source[]).filter((name) => all.some(({ place }) => place.source === name)), [all]);
  const off = all.filter(({ place }) => !place.enabled).length;
  const open = openKey === null ? undefined : all.find(({ key }) => key === openKey);
  const missing = [...new Set(rows.filter(({ skill }) => skill.summary === null).map(({ skill }) => skill.id))];
  const running = summaries.state?.running ?? false;
  const problem = !running && summaries.state && summaries.state.failed > 0 ? summaries.state : null;
  const unmatched = data?.unmatched.filter(({ provider }) => provider === tab) ?? [];
  const since = tab === "shared" ? Math.min(...Object.values(data?.since ?? {})) : data?.since[tab];

  const header = (
    <View style={{ gap: 10, padding: 12, borderBottomWidth: 1, borderColor: colors.border }}>
      <View accessibilityRole="tablist" style={{ ...wrapRow, gap: 2 }}>
        {(data?.tabs ?? ["shared"]).map((name) => (
          <TabButton key={name} tab={name} title={t(name)} count={rowsOf(data?.skills ?? [], name).filter(({ place }) => place.enabled).length} active={tab === name} colors={colors} onPress={() => { set(switchTab(selection, name)); setOpenKey(null); }} />
        ))}
      </View>
      <View style={{ flexDirection: "row", gap: 4, alignItems: "center" }}>
        <TextInput
          accessibilityLabel={t("search")}
          placeholder={t("search")}
          placeholderTextColor={colors.foregroundMuted}
          value={query}
          onChangeText={(text) => set({ query: text })}
          autoCapitalize="none"
          autoCorrect={false}
          style={{ color: colors.foreground, backgroundColor: colors.surface0, borderColor: colors.border, borderWidth: 1, borderRadius: 8, paddingVertical: 7, paddingHorizontal: 10, fontSize: 13, flex: 1, minWidth: 0 }}
        />
        <IconButton icon="RefreshCw" label={t("refresh")} colors={colors} onPress={skills.reload} />
        <IconButton icon="Settings2" label={t("settings")} colors={colors} active={showSettings} onPress={() => setShowSettings(!showSettings)} />
      </View>
      {showSettings && <SettingsPane colors={colors} />}
      <View accessibilityLabel={t("sort")} style={wrapRow}>
        <Notice text={t("sort")} colors={colors} />
        {sorts.map((name) => (
          <Chip
            key={name}
            title={t(SORTS[name])}
            active={sort === name}
            icon={sort === name ? (ascending ? "ArrowUp" : "ArrowDown") : undefined}
            colors={colors}
            onPress={() => set(sort === name ? { ascending: !ascending } : { sort: name, ascending: startsAscending(name) })}
          />
        ))}
      </View>
      <View accessibilityLabel={t("filter")} style={wrapRow}>
        <Notice text={t("filter")} colors={colors} />
        {uses.filter((name) => name !== "picked" || tab === "claude").map((name) => <Chip key={name} title={t(name)} active={use === name} colors={colors} onPress={() => set({ use: name })} />)}
        {present.length > 1 && present.map((name) => <Chip key={name} toggle title={t(SOURCES[name])} active={source === name} colors={colors} onPress={() => set({ source: source === name ? "all" : name })} />)}
        {all.some(({ place }) => !place.enabled) && <Chip toggle title={t("showDisabled")} active={disabled} colors={colors} onPress={() => set({ disabled: !disabled })} />}
      </View>
      <View style={wrapRow}>
        <View style={{ flex: 1, minWidth: 120 }}><Notice text={data ? [t("count", { shown: rows.length, total: disabled ? all.length : all.length - off }), !disabled && off > 0 ? t("hiddenOff", { count: off }) : ""].filter(Boolean).join(" · ") : t("loading")} colors={colors} /></View>
        {running
          ? <><Notice text={t("summarizing", { done: summaries.state!.done, total: summaries.state!.total })} colors={colors} /><Button title={t("stop")} icon="Square" colors={colors} onPress={summaries.stop} /></>
          : data && <Button title={missing.length > 0 ? t("summarize", { count: missing.length }) : t("allSummarized")} icon="Sparkles" colors={colors} disabled={missing.length === 0} onPress={() => setAsking(true)} />}
      </View>
      {asking && !running && missing.length > 0 && (
        <View style={{ gap: 8, padding: 10, borderRadius: 8, backgroundColor: colors.surface2 }}>
          <Text style={{ color: colors.foreground, fontSize: 12, lineHeight: 18 }}>{t("summarizeAsk", { count: missing.length })}</Text>
          <View style={wrapRow}>
            <Button title={t("start")} primary colors={colors} onPress={() => { setAsking(false); summaries.start({ ids: missing, lang: lang! }); }} />
            <Button title={t("cancel")} colors={colors} onPress={() => setAsking(false)} />
          </View>
        </View>
      )}
      {data?.scan.running && data.scan.total > 0 && <Notice text={t("scanning", data.scan)} colors={colors} />}
      {data?.scan.error && <Notice text={t("scanFailed", { error: data.scan.error })} colors={colors} tone="danger" />}
      {problem && <Notice text={t("summaryFailed", { count: problem.failed, error: problem.error ?? "" })} colors={colors} tone="danger" />}
      {[skills.error, skills.reloadError, summaries.error].map((error, index) => error && <Notice key={index} text={errorText(error)} colors={colors} tone="danger" />)}
    </View>
  );

  const footer = data && (
    <View style={{ gap: 8, padding: 12 }}>
      {rows.length === 0 && <Notice text={t("noMatch")} colors={colors} />}
      {tab === "shared" && <Notice text={t("sharedHint")} colors={colors} />}
      {since !== undefined && Number.isFinite(since) && <Notice text={t("since", { date: formatDate(since, locale) })} colors={colors} />}
      {tab !== "claude" && <Notice text={t("readsHint")} colors={colors} />}
      {unmatched.length > 0 && <Unmatched items={unmatched} colors={colors} />}
    </View>
  );

  const list = (
    <View style={{ flex: 1 }}>
      {header}
      <FlatList
        ref={scroller}
        data={rows}
        keyExtractor={({ key }) => key}
        // Without heights the list ends after the first few dozen rows until it is scrolled.
        getItemLayout={(_rows, index) => ({ length: rowHeight, offset: rowHeight * index, index })}
        keyboardShouldPersistTaps="handled"
        style={{ flex: 1 }}
        renderItem={({ item }) => <SkillRow row={item} height={rowHeight} active={item.key === openKey} colors={colors} onPress={() => setOpenKey(item.key)} />}
        ListFooterComponent={footer || null}
      />
    </View>
  );
  const detail = (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 14, maxWidth: 820 }}>
      {layout.compact && <View style={wrapRow}><Button title={t("back")} icon="ChevronLeft" colors={colors} onPress={() => setOpenKey(null)} /></View>}
      {open ? <DetailPane key={open.key} skill={open.skill} callName={open.place.callName} lang={lang} summaries={summaries} colors={colors} /> : <Notice text={t("choose")} colors={colors} />}
    </ScrollView>
  );
  if (layout.compact) return <View style={{ flex: 1, backgroundColor: colors.surface0 }}>{open ? detail : list}</View>;
  return <SplitView list={list} detail={detail} label={t("resize")} colors={colors} />;
}

function TabButton({ tab, title, count, active, colors, onPress }: { tab: Tab; title: string; count: number; active: boolean; colors: Colors; onPress(): void }) {
  const color = active ? colors.foreground : colors.foregroundMuted;
  return (
    <Pressable
      role="tab"
      aria-label={title}
      aria-selected={active}
      onPress={onPress}
      style={{ flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 6, paddingHorizontal: 7, borderRadius: 8, backgroundColor: active ? colors.surface2 : "transparent" }}
    >
      {tab === "shared" ? <Icon name="FolderOpen" size={14} color={color} /> : <ProviderIcon provider={tab} size={14} color={color} />}
      <Text style={{ color, fontSize: 13, fontWeight: active ? "600" : "400" }}>{title}</Text>
      <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>{count}</Text>
    </Pressable>
  );
}

function SkillRow({ row: { skill, place }, height, active, colors, onPress }: { row: Row; height: number; active: boolean; colors: Colors; onPress(): void }) {
  const { t, locale } = useTranslation(messages);
  const shared = place.tab !== "shared" && skill.places.some(({ tab }) => tab === "shared");
  const date = skill.installedAt === null ? [] : [t(skill.installedKnown ? "installed" : "installedGuess", { date: formatDate(skill.installedAt, locale) })];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={place.callName}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => ({ height, overflow: "hidden", gap: 3, paddingVertical: 9, paddingHorizontal: 12, borderBottomWidth: 1, borderColor: colors.border, backgroundColor: active || pressed ? colors.surface2 : "transparent", opacity: place.enabled ? 1 : 0.6 })}
    >
      <View style={{ ...wrapRow, flexWrap: "nowrap" }}>
        <Text numberOfLines={1} style={{ color: colors.foreground, fontSize: 13, lineHeight: 18, fontWeight: "600", flexShrink: 1 }}>{place.callName}</Text>
        {shared && <Tag text={t("shared")} colors={colors} />}
        {place.source !== "user" && <Tag text={t(SOURCES[place.source])} colors={colors} />}
        {skill.userOnly && <Tag text={t("userOnly")} colors={colors} />}
        {!place.enabled && <Tag text={t("disabled")} colors={colors} tone="warning" />}
      </View>
      <Text numberOfLines={2} style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>{skill.summary ?? skill.description}</Text>
      <Text numberOfLines={1} style={{ color: colors.foregroundMuted, fontSize: 11, lineHeight: 15 }}>{[...usageParts(place.usage, t), ...date].join(" · ")}</Text>
    </Pressable>
  );
}

function Unmatched({ items, colors }: { items: { name: string; calls: number }[]; colors: Colors }) {
  const { t } = useTranslation(messages);
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <View style={wrapRow}><Button title={t("unmatched", { count: items.length })} icon={open ? "ChevronDown" : "ChevronRight"} colors={colors} onPress={() => setOpen(!open)} /></View>
      {open && <Notice text={t("unmatchedHint")} colors={colors} />}
      {open && items.map(({ name, calls }) => <Notice key={name} text={`${name} · ${t("callsTotal", { count: calls })}`} colors={colors} />)}
    </View>
  );
}

const LANGUAGES = { auto: null, ko: "한국어", en: "English", ja: "日本語", "zh-CN": "简体中文" } as const;

function SettingsPane({ colors }: { colors: Colors }) {
  const { t } = useTranslation(messages);
  const settings = useSettings(skillSettings);
  if (settings.status === "loading") return <Notice text={t("loading")} colors={colors} />;
  if (settings.status !== "ready") {
    return (
      <View style={wrapRow}>
        <Notice text={settings.error} colors={colors} tone="danger" />
        {settings.status === "invalid" && <Button title={t("settingsReset")} colors={colors} onPress={() => void settings.reset()} />}
      </View>
    );
  }
  const { values, revision, saveError } = settings;
  const save = (patch: Partial<typeof values>) => void settings.save({ ...values, ...patch }, revision);
  return (
    <View style={{ gap: 10, padding: 10, borderRadius: 8, borderWidth: 1, borderColor: colors.border }}>
      <Section title={t("language")} colors={colors}>
        <View style={wrapRow}>
          {(Object.keys(LANGUAGES) as (keyof typeof LANGUAGES)[]).map((code) => <Chip key={code} title={LANGUAGES[code] ?? t("languageAuto")} active={values.language === code} colors={colors} onPress={() => save({ language: code })} />)}
        </View>
      </Section>
      <Section title={t("model")} colors={colors}>
        <View style={wrapRow}>{(["haiku", "sonnet", "opus"] as const).map((model) => <Chip key={model} title={model} active={values.model === model} colors={colors} onPress={() => save({ model })} />)}</View>
      </Section>
      {saveError && <Notice text={saveError} colors={colors} tone="danger" />}
    </View>
  );
}
