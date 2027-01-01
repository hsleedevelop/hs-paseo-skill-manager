import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnProcess, terminateProcess } from "@getpaseo/plugin/server";
import { parseReply, promptFor, SYSTEM_PROMPT, type Generated, type SkillText } from "./summary-prompt.ts";

const TIMEOUT_MS = 180_000;
const MAX_OUTPUT_CHARS = 512 * 1024;

/**
 * Headless Claude Code without tools, MCP servers, hooks, skills, CLAUDE.md or a saved session, so a
 * SKILL.md it reads cannot make it act. Settings still load, because their `env` and `apiKeyHelper`
 * are how some people sign in.
 */
const args = (model: string, system: string) => [
  "-p", "--model", model, "--effort", "low", "--system-prompt", system, "--tools", "", "--disallowedTools", "*", "--strict-mcp-config",
  "--settings", JSON.stringify({ disableAllHooks: true, env: { CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1", CLAUDE_CODE_PLUGIN_DIRS: "" } }),
  "--disable-slash-commands", "--no-session-persistence", "--output-format", "json",
];

/** What Claude wrote for each skill, by id. Skills it left out are missing. Throws when it gave no answer. */
export async function askClaude(skills: readonly SkillText[], lang: string, model: string, signal: AbortSignal): Promise<Map<string, Generated>> {
  return parseReply(await askForText(SYSTEM_PROMPT, promptFor(skills, lang), model, signal), skills);
}

export async function askForText(system: string, prompt: string, model: string, signal: AbortSignal): Promise<string> {
  const cwd = await mkdtemp(join(tmpdir(), "hs-skill-manager-"));
  try {
    return await run(args(model, system), prompt, cwd, signal);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

function run(argv: string[], stdin: string, cwd: string, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error("Stopped"));
    const child = spawnProcess("claude", argv, { cwd, stdio: "pipe" });
    let stdout = "";
    let stderr = "";
    const stop = () => void terminateProcess(child, "SIGKILL").catch(() => undefined);
    const timer = setTimeout(stop, TIMEOUT_MS);
    signal.addEventListener("abort", stop, { once: true });
    const settle = (exitCode: number | null) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      if (signal.aborted) return reject(new Error("Stopped"));
      try {
        const reply = JSON.parse(stdout.slice(Math.max(0, stdout.indexOf("{")))) as { is_error?: boolean; result?: unknown };
        if (exitCode === 0 && reply.is_error !== true && typeof reply.result === "string") return resolve(reply.result);
        if (typeof reply.result === "string") stderr = reply.result;
      } catch {
        // Reported below with the exit code.
      }
      reject(new Error(`claude -p failed (exit ${exitCode ?? "none"}): ${(stderr.trim().split("\n").at(-1) || "no output").slice(0, 300)}`));
    };
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout += chunk;
      if (stdout.length > MAX_OUTPUT_CHARS) stop();
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      if (stderr.length < MAX_OUTPUT_CHARS) stderr += chunk;
    });
    child.on("error", (error) => {
      stderr += error.message;
      settle(null);
    });
    child.on("close", settle);
    // A CLI that exits early closes the pipe; its exit code still decides.
    child.stdin.on("error", () => undefined);
    child.stdin.end(stdin);
  });
}
