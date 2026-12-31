HS Skill Manager lists the skills and plugin commands installed on a Paseo host in one screen, so you can see what each agent can use, what gets used, and what a skill is for. It only reads: it never edits, moves or deletes a skill.

## Tabs

- **Shared** holds `~/.agents/skills`. Its counts add up every provider.
- **Claude**, **Codex** and **Cursor** appear when the provider is on in Paseo. Each lists your own skills, the ones its plugins bring, and the built-in ones that have a file. Claude also lists the commands of its plugins. A badge on each entry says Skill or Command. A shared skill shows there too, marked Shared.

Sort by calls in the last 30 days, all calls, last use, name or install date. Filter by used, never used, run by you only, and by where the skill came from. Drag the bar between the list and the details to resize them; the width is kept on each device.

## Each skill

- What it is for, its triggers and examples. They come from SKILL.md; where it has none, a summary adds some and marks them Generated.
- Its use per provider. For Claude, that is every time the model called it or you typed its name. When a plugin has a command and a skill of one name, the calls count for the command, which is the one Claude Code runs. Codex and Cursor do not record when the model picks a skill itself, so the sessions that opened SKILL.md are shown apart, as an estimate.
- With the hs-router mod for Claude Code: when its catalog recommends the skill, how often it was picked, and the start of the requests that led to it.

Another plugin can open one skill as a workspace tab: `workspaceLayout.open({ panelId: "hs-skill-manager/skill", params: { name } })`, with the name Claude calls it by. The hs-dev band does this from its router line.

## Where data goes

- Counts and summaries are kept in `~/.paseo/plugin-data/hs-skill-manager/skills.db` on the host, so they outlive the transcripts they came from. It holds names and times, no conversation text. Request text is read from Claude's transcripts when you open a skill.
- **Summaries** are made only when you press the button. It sends the opening of each skill or command file to Anthropic through the host's Claude Code CLI, which counts against your plan. The run has no tools and is not saved. The language follows the app, or the one you set.

## Limits

- Skills inside project folders are not listed. Neither are your own commands in `~/.claude/commands`, a plugin's commands in subfolders, or those written inside its manifest. Built-in skills without a file show only as recorded names below the list.
- An install date is exact for skills installed with the `skills` CLI and for Claude Code plugins. For others it is the day the folder was made.

Requires Paseo 0.22.4 or later. Summaries need the Claude Code CLI, signed in on the host. The interface is in English and Korean.
