import { useRpc, useSettings, useTranslation } from "@getpaseo/plugin/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { skillSettings } from "../shared/settings";
import { findSkill, getCategories, getSummaries, listSkills, pickPrompts, refreshSkills, skillDetail, startCategories, startSummaries, stopSummaries, type JobState } from "../shared/skills";
import { messages } from "./messages";

const KEY = "hs-skill-manager";

/** The language to summarize in, or null while the settings load. */
export function useSummaryLanguage(): string | null {
  const settings = useSettings(skillSettings);
  const { locale } = useTranslation(messages);
  if (settings.status === "loading") return null;
  const chosen = settings.status === "ready" ? settings.values.language : "auto";
  return chosen === "auto" ? locale : chosen;
}

/** The skills as last read, without reading the logs again. */
export function useSkillList(lang: string | null) {
  const list = useRpc(listSkills);
  return useQuery({
    queryKey: [KEY, "list", lang],
    queryFn: () => list({ lang: lang! }),
    enabled: lang !== null,
    // The first read of every log takes a while; the numbers fill in as it goes.
    refetchInterval: ({ state }) => (state.data?.scan.running ? 2_000 : false),
  });
}

export function useSkills(lang: string | null) {
  const query = useSkillList(lang);
  const refresh = useRpc(refreshSkills);
  const queries = useQueryClient();
  const reload = useMutation({ mutationFn: () => refresh({}), onSuccess: () => queries.invalidateQueries({ queryKey: [KEY] }) });
  // Reads what was added since the last visit, once per visit.
  useEffect(() => reload.mutate(), []);
  return { ...query, reload: () => reload.mutate(), reloadError: reload.error };
}

export function useFindSkill(name: string) {
  const find = useRpc(findSkill);
  return useQuery({ queryKey: [KEY, "find", name], queryFn: () => find({ name }) });
}

export function useSkillDetail(id: string, lang: string | null) {
  const detail = useRpc(skillDetail);
  return useQuery({ queryKey: [KEY, "detail", id, lang], queryFn: () => detail({ id, lang: lang! }), enabled: lang !== null });
}

export function usePickPrompts(ids: string[]) {
  const prompts = useRpc(pickPrompts);
  return useQuery({ queryKey: [KEY, "prompts", ids], queryFn: () => prompts({ ids }), enabled: ids.length > 0, gcTime: 0 });
}

export function useSummaries() {
  const read = useRpc(getSummaries);
  const start = useRpc(startSummaries);
  const stop = useRpc(stopSummaries);
  const queries = useQueryClient();
  const key = [KEY, "summaries"];
  const state = useQuery({ queryKey: key, queryFn: () => read({}), refetchInterval: ({ state: { data } }) => (data?.running ? 1_500 : false) });
  const put = (next: JobState) => queries.setQueryData(key, next);
  const begin = useMutation({ mutationFn: (input: { ids: string[]; lang: string }) => start(input), onSuccess: put });
  const end = useMutation({ mutationFn: () => stop({}), onSuccess: put });
  // Shows each batch as it is stored.
  const done = state.data?.done ?? 0;
  const seen = useRef(done);
  useEffect(() => {
    if (seen.current === done) return;
    seen.current = done;
    void queries.invalidateQueries({ queryKey: [KEY, "list"] });
    void queries.invalidateQueries({ queryKey: [KEY, "detail"] });
  }, [done]);
  return { state: state.data, start: begin.mutate, stop: () => end.mutate(), error: begin.error };
}
export type Summaries = ReturnType<typeof useSummaries>;

/** Sorting skills into categories: its progress, and a way to start it. */
export function useCategories() {
  const read = useRpc(getCategories);
  const start = useRpc(startCategories);
  const queries = useQueryClient();
  const key = [KEY, "categories"];
  const state = useQuery({ queryKey: key, queryFn: () => read({}), refetchInterval: ({ state: { data } }) => (data?.running ? 1_000 : false) });
  const begin = useMutation({ mutationFn: (ids: string[]) => start({ ids }), onSuccess: (next) => queries.setQueryData(key, next) });
  const done = state.data?.done ?? 0;
  const seen = useRef(done);
  useEffect(() => {
    if (seen.current === done) return;
    seen.current = done;
    void queries.invalidateQueries({ queryKey: [KEY, "list"] });
  }, [done]);
  return { state: state.data, start: begin.mutate, error: begin.error };
}
