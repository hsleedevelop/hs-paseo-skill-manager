import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { messages } from "./client/messages";
import { SkillScreen } from "./client/screen";

function SkillsItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return <SidebarRow icon="Blocks" active={currentScreen?.screenId === "skills"} onPress={() => openScreen({ screenId: "skills" })} />;
}

export default function contribute(client: PluginClientContext) {
  const title = messages.message("title");
  const removers = [
    client.addScreen({ id: "skills", title, Component: SkillScreen }),
    client.addSidebarHeaderItem({ id: "skills", title, Component: SkillsItem }),
    client.addCommandCenterItem({ id: "skills", title, icon: "Blocks", context: "global", onSelect: ({ openScreen }) => openScreen({ screenId: "skills" }) }),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}
