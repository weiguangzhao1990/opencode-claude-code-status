# opencode-claude-code-status

A Claude Code-inspired status line and activity sidebar for the [OpenCode](https://opencode.ai) TUI.

> Unofficial community plugin. Not affiliated with Anthropic or OpenCode.

The plugin adds:

- a pulsing coral `✻` with rotating Claude-style verbs while a session is running;
- `✻ Worked for 12s` after a turn, plus a clock in the prompt footer;
- a compact sidebar with a four-row geometric `opencode` wordmark, clock, task progress, changed files,
  live tools, and MCP status;
- an inline orange half-block task meter between `Tasks done/total` and the percentage, with a coral `✦` after `100%` when everything is done;
- clickable file changes: click a row to open a scrollable diff dialog;
- a searchable list of every file changed in the session, with per-file line counts.

## Requirements

- OpenCode with the TUI plugin API (`@opencode/plugin/tui`).
- A terminal with Unicode support. Tested with Windows Terminal + Sarasa Mono SC.
- Optional: `experimental.todo: true` in `opencode.jsonc` to show the Tasks section.
- Optional: one or more MCP servers to show connection state in the MCP section.

The plugin only reads local TUI state. It makes no API calls and sends no telemetry.

## Install

Clone the repository into your OpenCode plugins directory:

```bash
git clone https://github.com/weiguangzhao1990/opencode-claude-code-status.git \
  "${XDG_CONFIG_HOME:-$HOME/.config}/opencode/plugins/opencode-claude-code-status"
```

Windows PowerShell:

```powershell
git clone https://github.com/weiguangzhao1990/opencode-claude-code-status.git `
  "$env:USERPROFILE\.config\opencode\plugins\opencode-claude-code-status"
```

Restart OpenCode. The folder is discovered automatically.

To remove the plugin, delete the cloned folder and restart OpenCode.

## Usage

The footer status is automatic. In the sidebar:

- **Logo** — a four-row geometric `opencode` wordmark built from half-block characters.
- **Clock** — date and live time.
- **Tasks** — the latest `todowrite`/`todo` call, with completed, active, pending, and cancelled states.
  The header is one compact row: bold `Tasks`, `done/total`, a 14-cell upper-half block bar (`▀`, orange
  for completed, raised grey for the empty tail), then the orange percentage. Each bar cell is about 7%,
  the bar never reads full before 100%, and a coral `✦` follows `100%` when all tasks are complete. Up to
  five tasks are shown, ordered in-progress → pending → completed → cancelled, followed by `+N more` when
  the list is longer. The active task wraps; inactive rows are clipped to one line.
  Tasks only appear when the assistant calls `todowrite` (asking for a todo list in the prompt triggers it).
  The assistant normally creates the list first, sets the current task `in_progress`, executes it, marks
  it `completed`, and then moves to the next task.

  The panel mirrors the newest `todowrite` call in the session. A turn without `todowrite` leaves the
  previous list visible; a turn that calls `todowrite` replaces the panel with the new list. Unfinished
  tasks from an earlier turn are not carried over automatically — the assistant's next `todowrite` input
  is authoritative. Ask explicitly to keep leftover tasks and the assistant will write a merged list;
  the plugin itself does not merge lists, so abandoned tasks are not resurrected.
- **Changes** — the two newest file edits, with time and `+added/−removed` counts.
  - Click a change row to open that change in a diff dialog.
  - Click the **Changes** header to open a searchable list of every file changed in the session.
    Picking a file opens its newest diff.
- **Tools** — the active tool plus recent calls, including MCP tool names.
- **MCP** — configured servers and their connection state.

Keyboard:

| Key | Action |
| --- | --- |
| `<leader>d` | Open the newest file change |
| `Esc` | Close the diff dialog |
| Command palette | Search for **List changed files** |

The diff dialog uses the active theme tokens, scales with the content, and scrolls for long diffs.
`edit` diffs show the replaced and inserted snippets; `write` and `patch` diffs include line numbers.

## Notes and limitations

- The plugin **replaces** the built-in `sidebar.content` slot. The stock Context/MCP/Todo panels are
  hidden; context usage remains visible in the prompt footer. To keep the stock sidebar and use only the
  footer, remove the `sidebar` slot registration in `tui.ts`.
- File changes are read from `edit`/`write`/`patch` tool parts in the session, up to the newest 200 calls.
  The diff dialog shows the tool-call diff, not a full `git diff`.
- The sidebar uses semantic theme tokens, so it follows light/dark themes. The footer spinner glyphs are
  chosen to avoid color-emoji presentation; some terminals may render `✻` wider than one cell.
- Refresh cost is kept low: the message list is read once per poll (500 ms running, 2 s idle), the MCP
  server list is cached for five seconds, and the footer timer reschedules itself (250 ms running,
  1.5 s idle). Everything is local TUI state; no tokens or network requests are used.
- While a session is actively streaming, opening a dialog can make OpenTUI repaint parts of the
  background sidebar late. Closing the dialog restores the normal layout.

## Development

The plugin is plain TypeScript/TSX loaded by OpenCode's runtime; there is no build step.

```
index.ts    no-op server entry used for plugin discovery
tui.ts      slot registration (footer + sidebar)
status.tsx  footer glyph, verbs, elapsed time, clock
sidebar.tsx clock, tasks, changes, file list, diff dialog, tools, MCP
```

To iterate, edit the files in a checkout and restart OpenCode (or keep the checkout inside your local
plugins directory so the TUI reloads it).

## License

[MIT](LICENSE)
