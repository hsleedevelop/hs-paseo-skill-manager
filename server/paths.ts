import { homedir } from "node:os";
import { join } from "node:path";

/** Every folder the plugin reads, so a test can point them somewhere else. */
export type Roots = { home: string; claude: string; codex: string; cursor: string; agents: string; paseo: string; pluginDirs: string };

export function rootsOf(env: NodeJS.ProcessEnv = process.env, home = homedir()): Roots {
  return {
    home,
    claude: env.CLAUDE_CONFIG_DIR || join(home, ".claude"),
    codex: env.CODEX_HOME || join(home, ".codex"),
    cursor: join(home, ".cursor"),
    agents: join(home, ".agents"),
    paseo: env.PASEO_HOME || join(home, ".paseo"),
    pluginDirs: env.CLAUDE_CODE_PLUGIN_DIRS ?? "",
  };
}
