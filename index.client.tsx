import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { messages } from "./client/messages";
import { SkillPanel, skillPanelParams } from "./client/panel";
import { createSkillPill, DraftSkillPicker } from "./client/picker";
import { SkillScreen } from "./client/screen";

function SkillsItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return <SidebarRow icon="Blocks" active={currentScreen?.screenId === "skills"} onPress={() => openScreen({ screenId: "skills" })} />;
}

export default function contribute(client: PluginClientContext) {
  const title = messages.message("title");
  const removers = [
    client.addScreen({ id: "skills", title, Component: SkillScreen }),
    // Other plugins open one skill here: workspaceLayout.open({ panelId: "hs-skill-manager/skill", params: { name } }).
    client.addWorkspacePanel({ id: "skill", title, icon: "Blocks", params: skillPanelParams, Component: SkillPanel }),
    client.addComposerPillItem({ id: "pick", title, Component: createSkillPill((selector) => client.composers(selector)) }),
    client.addComposerItem({ id: "pick", Component: DraftSkillPicker }),
    client.addSidebarHeaderItem({ id: "skills", title, Component: SkillsItem }),
    client.addCommandCenterItem({ id: "skills", title, icon: "Blocks", context: "global", onSelect: ({ openScreen }) => openScreen({ screenId: "skills" }) }),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}
