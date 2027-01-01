import { join } from "node:path";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { Categorizer } from "./server/categorize";
import { openDatabase } from "./server/db";
import { Ingest } from "./server/ingest";
import { SkillLibrary } from "./server/library";
import { rootsOf } from "./server/paths";
import { askClaude, askForText } from "./server/summarize";
import { skillSettings } from "./shared/settings";
import * as rpc from "./shared/skills";

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(skillSettings);
  const roots = rootsOf();
  const db = openDatabase(join(roots.paseo, "plugin-data", "hs-skill-manager", "skills.db"));
  const ingest = new Ingest(db, roots);
  const model = async () => {
    const state = await settings.read();
    return state.status === "ready" ? state.values.model : "haiku";
  };
  const categorizer = new Categorizer({ db, ask: askForText, model });
  const library = new SkillLibrary({ db, roots, ingest, ask: askClaude, categorizer, model });

  server.handle(rpc.listSkills, ({ lang }) => library.list(lang));
  server.handle(rpc.skillDetail, ({ id, lang }) => library.detail(id, lang));
  server.handle(rpc.findSkill, ({ name }) => library.find(name));
  server.handle(rpc.pickPrompts, async ({ ids }) => ({ prompts: await library.prompts(ids) }));
  server.handle(rpc.refreshSkills, () => library.refresh());
  server.handle(rpc.startSummaries, ({ ids, lang }) => library.startSummaries(ids, lang));
  server.handle(rpc.getSummaries, () => library.summaryState());
  server.handle(rpc.stopSummaries, () => library.stopSummaries());
  server.handle(rpc.startCategories, ({ ids }) => library.startCategories(ids));
  server.handle(rpc.getCategories, () => library.categoryState());

  return () => {
    ingest.stop();
    library.stopSummaries();
    categorizer.stop();
    db.close();
  };
}
