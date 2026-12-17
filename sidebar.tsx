import { usePlugin } from "@opencode/plugin/tui"
import { For, Show, createSignal, onCleanup } from "solid-js"

type TodoStatus = "pending" | "in_progress" | "completed" | "cancelled"
type Todo = { content: string; status: TodoStatus }
type ToolStatus = "pending" | "running" | "completed" | "error" | "cancelled"
type ToolCall = {
  id: string
  name: string
  label: string
  server?: string
  detail: string
  status: ToolStatus
}
type McpItem = { name: string; status: string; error?: string }
const LOGO_ROWS = [
  "                          ▄",
  "█▀█ █▀█ █▀▀ █▀▄ █▀▀ █▀█ █▀█ █▀▀",
  "█ █ █ █ █▀▀ █ █ █   █ █ █ █ █▀▀",
  "▀▀▀ █▀▀ ▀▀▀ ▀ ▀ ▀▀▀ ▀▀▀ ▀▀▀ ▀▀▀",
]
type Change = {
  id: string
  file: string
  path: string
  kind: string
  status: ToolStatus
  at?: number
  additions: number
  deletions: number
  removed: string[]
  added: string[]
  oldLines: string[]
  newLines: string[]
  patchText: string
}

function text(value: unknown) {
  return typeof value === "string" ? value : ""
}

function clip(value: string, max = 44) {
  const compact = value.replace(/\s+/g, " ").trim()
  return compact.length > max ? compact.slice(0, max - 1) + "…" : compact
}

function basename(value: string) {
  return value.split(/[\\/]/).filter(Boolean).pop() ?? value
}

function pad(value: number) {
  return String(value).padStart(2, "0")
}

function clockTime(value?: number) {
  if (!value) return "--:--"
  const date = new Date(value)
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function pathLabel(value: string) {
  return clip(basename(value), 20)
}

function previewArray(lines: string[], max: number) {
  return lines
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0)
    .slice(0, max)
}

function splitLines(value: string) {
  const lines = value.split(/\r?\n/)
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop()
  return lines.slice(0, 400)
}

function normalizeTodoStatus(value: unknown): TodoStatus {
  const status = text(value).toLowerCase().replace(/[\s-]+/g, "_")
  if (status === "in_progress" || status === "doing" || status === "active" || status === "started") {
    return "in_progress"
  }
  if (status === "completed" || status === "complete" || status === "done" || status === "finished") {
    return "completed"
  }
  if (status === "cancelled" || status === "canceled" || status === "aborted" || status === "skipped") {
    return "cancelled"
  }
  return "pending"
}

function normalizeToolStatus(value: unknown): ToolStatus {
  if (value === "streaming") return "running"
  return value === "running" || value === "completed" || value === "error" || value === "pending" || value === "cancelled"
    ? value
    : "completed"
}

function readMessages(context: ReturnType<typeof usePlugin>, sessionID: string): any[] {
  try {
    return context.data.session.message.list(sessionID) ?? []
  } catch {
    return []
  }
}

function contentParts(message: any): any[] {
  if (Array.isArray(message?.content)) return message.content
  if (Array.isArray(message?.parts)) return message.parts
  return []
}

function readTodos(
  context: ReturnType<typeof usePlugin>,
  sessionID: string,
  messages?: any[],
): Todo[] {
  const list = messages ?? readMessages(context, sessionID)

  for (let index = list.length - 1; index >= 0; index--) {
    const message = list[index]
    if (message?.type !== "assistant") continue

    const parts = contentParts(message)
    for (let partIndex = parts.length - 1; partIndex >= 0; partIndex--) {
      const part = parts[partIndex]
      if (part?.type !== "tool") continue

      const name = text(part.name ?? part.tool)
      if (name !== "todowrite" && name !== "todo") continue

      let todos: unknown = part.state?.input?.todos ?? part.state?.metadata?.todos
      if (typeof todos === "string") {
        try {
          todos = JSON.parse(todos)
        } catch {
          continue
        }
      }
      if (!Array.isArray(todos)) continue

      // The latest call wins, even while it is still running: its input is the
      // freshest plan. An empty array intentionally clears the list.
      return todos
        .map((item: any) => ({
          content: text(item?.content ?? item?.text ?? item?.title).trim(),
          status: normalizeTodoStatus(item?.status),
        }))
        .filter((todo) => todo.content.length > 0)
    }
  }

  return []
}

function toolDetail(tool: string, input: Record<string, any>, title: unknown, rawInput = "") {
  const explicit = text(title).trim()
  if (explicit) return clip(explicit)
  if (rawInput) return clip(rawInput)

  switch (tool) {
    case "shell":
      return clip(text(input.command))
    case "read":
    case "write":
    case "edit":
    case "patch":
    case "apply_patch": {
      const path = text(input.path ?? input.filePath ?? input.file ?? input.filename)
      return clip(basename(path) || path)
    }
    case "grep":
    case "glob":
      return clip([text(input.pattern), basename(text(input.path))].filter(Boolean).join(" · "))
    case "webfetch":
      return clip(text(input.url))
    case "websearch":
      return clip(text(input.query))
    case "task":
      return clip(text(input.description ?? input.prompt))
    case "skill":
      return clip(text(input.name ?? input.skill))
    case "execute":
      return "Code mode"
    case "read_wiki_structure":
    case "read_wiki_contents":
      return clip(
        text(
          input.repoName ??
            input.repository ??
            input.repo ??
            [input.owner, input.repo].filter(Boolean).join("/"),
        ),
      )
    case "ask_wiki_question":
      return clip(text(input.question ?? input.repoName ?? input.repository))
    default:
      return clip(text(input.query ?? input.command ?? input.path ?? input.url))
  }
}

function readTools(
  context: ReturnType<typeof usePlugin>,
  sessionID: string,
  mcpServers: string[] = [],
  messages?: any[],
): ToolCall[] {
  const list = messages ?? readMessages(context, sessionID)
  const calls: ToolCall[] = []

  for (let index = list.length - 1; index >= 0 && calls.length < 12; index--) {
    const message = list[index]
    if (message?.type !== "assistant") continue

    const parts = contentParts(message)
    for (let partIndex = parts.length - 1; partIndex >= 0 && calls.length < 12; partIndex--) {
      const part = parts[partIndex]
      if (part?.type !== "tool") continue

      const name = text(part.name ?? part.tool)
      if (!name || name === "todowrite" || name === "todo") continue

      const state = part.state ?? {}
      const input = typeof state.input === "object" && state.input !== null ? state.input : {}
      const rawInput = typeof state.input === "string" ? state.input : ""
      const mcp = (() => {
        if (name.startsWith("mcp__")) {
          const parts = name.split("__")
          return { server: parts[1], label: parts.slice(2).join("__") }
        }
        const server = [...mcpServers]
          .sort((left, right) => right.length - left.length)
          .find((candidate) => candidate.length > 0 && name.startsWith(candidate + "_"))
        if (server) return { server, label: name.slice(server.length + 1) }
        return undefined
      })()
      const server = mcp?.server
      const label = mcp?.label || name

      calls.push({
        id: text(part.id) || `${message.id ?? index}:${partIndex}`,
        name,
        label: label || name,
        server,
        detail: toolDetail(label || name, input, state.title, rawInput),
        status: normalizeToolStatus(state.status),
      })
    }
  }

  return calls
}

const EDIT_TOOLS = new Set(["edit", "write", "patch", "apply_patch", "multiedit"])

function readChanges(
  context: ReturnType<typeof usePlugin>,
  sessionID: string,
  limit = 2,
  messages?: any[],
): Change[] {
  const list = messages ?? readMessages(context, sessionID)
  const changes: Change[] = []

  for (let index = list.length - 1; index >= 0 && changes.length < limit; index--) {
    const message = list[index]
    if (message?.type !== "assistant") continue

    const parts = contentParts(message)
    for (let partIndex = parts.length - 1; partIndex >= 0 && changes.length < limit; partIndex--) {
      const part = parts[partIndex]
      if (part?.type !== "tool") continue

      const name = text(part.name ?? part.tool)
      if (!EDIT_TOOLS.has(name)) continue

      const state = part.state ?? {}
      const input = typeof state.input === "object" && state.input !== null ? state.input : {}
      const first = Array.isArray(input.edits) && input.edits.length > 0 ? input.edits[0] ?? {} : input
      const path = text(
        input.filePath ?? input.path ?? input.file ?? input.filename ?? first.filePath ?? first.path,
      )
      if (!path) continue

      const oldRaw = text(first.oldString ?? first.old_string ?? input.oldString ?? input.old_string)
      const newRaw = text(first.newString ?? first.new_string ?? input.newString ?? input.new_string)
      const content = text(input.content ?? first.content)
      const patch = text(input.patch ?? input.patchText ?? input.diff ?? first.patch)

      let oldLines: string[] = []
      let newLines: string[] = []
      let additions = 0
      let deletions = 0

      if (patch) {
        const lines = patch.split(/\r?\n/)
        const removedLines = lines.filter((line) => line.startsWith("-") && !line.startsWith("---"))
        const addedLines = lines.filter((line) => line.startsWith("+") && !line.startsWith("+++"))
        oldLines = removedLines.map((line) => line.slice(1)).slice(0, 400)
        newLines = addedLines.map((line) => line.slice(1)).slice(0, 400)
        additions = addedLines.length
        deletions = removedLines.length
      } else if (name === "write" || (!newRaw && content)) {
        oldLines = []
        newLines = splitLines(content)
        additions = newLines.length
        deletions = 0
      } else {
        oldLines = splitLines(oldRaw)
        newLines = splitLines(newRaw)
        additions = newLines.length
        deletions = oldLines.length
      }

      const partTime = part.time ?? {}
      const stateTime = state.time ?? {}
      const at =
        partTime.completed ?? partTime.ran ?? partTime.created ?? stateTime.end ?? stateTime.start
      changes.push({
        id: text(part.id) || `${message.id ?? index}:${partIndex}`,
        file: pathLabel(path),
        path,
        kind: name,
        status: normalizeToolStatus(state.status),
        at: typeof at === "number" ? at : undefined,
        additions,
        deletions,
        removed: previewArray(oldLines, 2),
        added: previewArray(newLines, 2),
        oldLines,
        newLines,
        patchText: patch,
      })
    }
  }

  return changes
}

function language(path: string) {
  const ext = path.split(".").pop()?.toLowerCase() ?? ""
  const map: Record<string, string> = {
    ts: "typescript",
    tsx: "tsx",
    js: "javascript",
    jsx: "jsx",
    mjs: "javascript",
    cjs: "javascript",
    json: "json",
    jsonc: "json",
    md: "markdown",
    css: "css",
    html: "html",
    py: "python",
    rs: "rust",
    go: "go",
    sh: "bash",
    ps1: "powershell",
    yml: "yaml",
    yaml: "yaml",
    toml: "toml",
  }
  return map[ext]
}

function buildPatch(change: Change) {
  if (change.patchText && change.patchText.includes("@@")) return change.patchText
  const file = change.file || "file"
  const oldCount = change.oldLines.length
  const newCount = change.newLines.length
  const oldStart = oldCount === 0 ? 0 : 1
  const newStart = newCount === 0 ? 0 : 1
  const header =
    oldCount === 0
      ? `--- /dev/null\n+++ b/${file}\n`
      : newCount === 0
        ? `--- a/${file}\n+++ /dev/null\n`
        : `--- a/${file}\n+++ b/${file}\n`
  const hunk = `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@\n`
  const body = [
    ...change.oldLines.map((line) => `-${line}`),
    ...change.newLines.map((line) => `+${line}`),
  ].join("\n")
  return `${header}${hunk}${body}${body ? "\n" : ""}`
}

function ChangeDialog(props: { change: Change }) {
  const context = usePlugin()
  const theme = context.theme as any
  const diffTheme = theme.diff ?? {}
  const patch = buildPatch(props.change)
  const lineTotal = props.change.oldLines.length + props.change.newLines.length
  const height = Math.min(20, Math.max(3, lineTotal))
  return (
    <box
      flexDirection="column"
      backgroundColor={theme.background.raised.base}
      border
      borderStyle="rounded"
      borderColor={theme.background.raised.max}
      padding={1}
    >
      <text fg={theme.text.base} wrapMode="none" truncate>
        <b>{props.change.path}</b>
      </text>
      <text fg={theme.text.faint}>
        {`${clockTime(props.change.at)}   +${props.change.additions} −${props.change.deletions}`}
      </text>
      <box paddingTop={1}>
        <Show
          when={patch.trim().length > 0}
          fallback={<text fg={theme.text.muted}>No diff content</text>}
        >
          <scrollbox height={height} width="100%" scrollbarOptions={{ visible: false }}>
            <diff
              diff={patch}
              view="unified"
              showLineNumbers={
                props.change.kind === "write" ||
                props.change.kind === "patch" ||
                Boolean(props.change.patchText?.includes("@@"))
              }
              width="100%"
              filetype={language(props.change.path)}
              fg={theme.text.base}
              addedBg={diffTheme.background?.added}
              removedBg={diffTheme.background?.removed}
              contextBg={diffTheme.background?.context}
              addedSignColor={diffTheme.text?.added}
              removedSignColor={diffTheme.text?.removed}
              lineNumberFg={diffTheme.lineNumber?.text}
              addedLineNumberBg={diffTheme.lineNumber?.background?.added}
              removedLineNumberBg={diffTheme.lineNumber?.background?.removed}
            />
          </scrollbox>
        </Show>
      </box>
      <text fg={theme.text.faint} paddingTop={1}>esc close · wheel scroll</text>
    </box>
  )
}

function readMcp(context: ReturnType<typeof usePlugin>): McpItem[] {
  try {
    const location = context.location ?? context.data.location.default()
    const servers = (context.data.location as any).mcp?.server?.list?.(location) ?? []
    return servers
      .map((server: any) => ({
        name: text(server?.name),
        status: text(server?.status?.status ?? "disabled"),
        error: text(server?.status?.error),
      }))
      .filter((server: McpItem) => server.name.length > 0)
  } catch {
    return []
  }
}

export function SidebarActivity(props: { sessionID: string }) {
  const context = usePlugin()
  const theme = context.theme
  const [todos, setTodos] = createSignal<Todo[]>([])
  const [tools, setTools] = createSignal<ToolCall[]>([])
  const [mcp, setMcp] = createSignal<McpItem[]>([])
  const [changes, setChanges] = createSignal<Change[]>([])
  const [now, setNow] = createSignal(Date.now())
  let signature = ""
  let lastSessionID = ""
  let mcpCache: McpItem[] = []
  let mcpAt = 0

  const refresh = () => {
    const sessionID = props.sessionID
    if (!sessionID) return
    if (sessionID !== lastSessionID) {
      lastSessionID = sessionID
      signature = ""
      mcpAt = 0
    }

    const messages = readMessages(context, sessionID)
    if (mcpAt === 0 || Date.now() - mcpAt > 5000) {
      mcpCache = readMcp(context)
      mcpAt = Date.now()
    }
    const nextMcp = mcpCache
    const nextTodos = readTodos(context, sessionID, messages)
    const nextTools = readTools(context, sessionID, nextMcp.map((server) => server.name), messages)
    const nextChanges = readChanges(context, sessionID, 2, messages)
    const nextSignature = JSON.stringify([
      nextTodos,
      nextTools.map((tool) => [tool.id, tool.name, tool.status, tool.detail]),
      nextMcp,
      nextChanges.map((change) => [change.id, change.status, change.at, change.additions, change.deletions]),
    ])
    if (nextSignature === signature) return

    signature = nextSignature
    setTodos(nextTodos)
    setTools(nextTools)
    setMcp(nextMcp)
    setChanges(nextChanges)
  }

  refresh()
  const sessionRunning = () => {
    try {
      return context.data.session.status(props.sessionID) === "running"
    } catch {
      return false
    }
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const schedule = () => {
    refresh()
    timer = setTimeout(schedule, sessionRunning() ? 500 : 2000)
  }
  schedule()
  const clockTimer = setInterval(() => setNow(Date.now()), 1000)
  onCleanup(() => {
    if (timer) clearTimeout(timer)
    clearInterval(clockTimer)
  })

  const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
  const clock = () => {
    const date = new Date(now())
    return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  }
  const dateLabel = () => {
    const date = new Date(now())
    return `${WEEKDAYS[date.getDay()]} ${date.getMonth() + 1}/${date.getDate()}`
  }

  const taskStats = () => {
    const list = todos().filter((todo) => todo.status !== "cancelled")
    return {
      done: list.filter((todo) => todo.status === "completed").length,
      total: list.length,
    }
  }
  const TASK_BAR_CELLS = 14
  const taskBar = () => {
    const { done, total } = taskStats()
    const ratio = total === 0 ? 0 : Math.min(1, done / total)
    const all = total > 0 && done === total
    const filled = all ? TASK_BAR_CELLS : Math.min(TASK_BAR_CELLS - 1, Math.round(ratio * TASK_BAR_CELLS))
    return { filled, empty: TASK_BAR_CELLS - filled }
  }
  const taskPercent = () => {
    const { done, total } = taskStats()
    if (total === 0) return "0%"
    const all = done === total
    const percent = Math.round((done / total) * 100)
    return `${all ? 100 : Math.min(99, percent)}%`
  }
  const allDone = () => {
    const { done, total } = taskStats()
    return total > 0 && done === total
  }
  const TODO_LIMIT = 5
  const visibleTodos = () => {
    const rank: Record<TodoStatus, number> = {
      in_progress: 0,
      pending: 1,
      completed: 2,
      cancelled: 3,
    }
    return [...todos()].sort((left, right) => rank[left.status] - rank[right.status]).slice(0, TODO_LIMIT)
  }
  const hiddenTodos = () => Math.max(0, todos().length - TODO_LIMIT)

  const activeTools = () => tools().filter((tool) => tool.status === "running" || tool.status === "pending")
  const doneTools = () => tools().filter((tool) => tool.status !== "running" && tool.status !== "pending")
  const visibleTools = () => {
    const active = activeTools()
    const done = doneTools()
    return [...active.slice(0, 2), ...done.slice(0, Math.max(0, 3 - active.length))]
  }

  const detailBudget = (tool: ToolCall) => {
    const used = tool.server ? 10 + tool.server.length + tool.label.length : 3 + tool.label.length
    return Math.max(10, 36 - used)
  }

  const [hovered, setHovered] = createSignal<string>()
  let listPressed = false

  const openChange = (change: Change) => {
    try {
      const widest = Math.max(
        change.path.length,
        ...change.oldLines.map((line) => line.length),
        ...change.newLines.map((line) => line.length),
        0,
      )
      const size = widest > 78 ? "xlarge" : widest > 52 ? "large" : "medium"
      context.ui.dialog.show(() => <ChangeDialog change={change} />)
      context.ui.dialog.set({ size, centered: true })
    } catch (error) {
      console.error("claude-code-status: dialog failed", error)
    }
  }

  const openChangeList = async () => {
    try {
      const sessionID = props.sessionID
      if (!sessionID) return
      const all = readChanges(context, sessionID, 200)
      if (all.length === 0) return

      const files = new Map<
        string,
        { change: Change; edits: number; additions: number; deletions: number }
      >()
      for (const change of all) {
        const found = files.get(change.path)
        if (found) {
          found.edits += 1
          found.additions += change.additions
          found.deletions += change.deletions
          continue
        }
        files.set(change.path, {
          change,
          edits: 1,
          additions: change.additions,
          deletions: change.deletions,
        })
      }

      const entries = [...files.values()]
      const display = (path: string) => {
        try {
          return context.ui.format.path(path) || path
        } catch {
          return path
        }
      }

      const picked = await context.ui.dialog.select({
        title: `Changed files · ${entries.length}`,
        options: entries.map((entry) => ({
          title: `${entry.change.file}   ${clockTime(entry.change.at)}   +${entry.additions} −${entry.deletions}`,
          value: entry.change.path,
          description: `${display(entry.change.path)}${entry.edits > 1 ? ` · ${entry.edits} edits` : ""}`,
        })),
      })
      if (!picked) return
      const entry = files.get(picked)
      if (entry) {
        // Let the select dialog finish closing before showing the diff.
        setTimeout(() => openChange(entry.change), 150)
      }
    } catch (error) {
      console.error("claude-code-status: change list failed", error)
    }
  }

  context.keymap.layer(() => ({
    mode: "global",
    priority: 10,
    commands: [
      {
        id: "claude-code.changes.open",
        title: "Open latest file change",
        group: "Claude Code",
        bind: "<leader>d",
        palette: true,
        enabled: () => changes().length > 0,
        run: () => {
          const change = changes()[0]
          if (change) openChange(change)
        },
      },
      {
        id: "claude-code.changes.list",
        title: "List changed files",
        group: "Claude Code",
        palette: true,
        enabled: () => changes().length > 0,
        run: () => openChangeList(),
      },
    ],
    bindings: ["claude-code.changes.open"],
  }))



  const todoIcon = (status: TodoStatus) => {
    if (status === "completed") return "✓"
    if (status === "in_progress") return "●"
    if (status === "cancelled") return "×"
    return "○"
  }

  const todoIconColor = (status: TodoStatus) => {
    if (status === "completed") return theme.text.feedback.success.base
    if (status === "in_progress") return theme.markdown.heading
    if (status === "cancelled") return theme.text.faint
    return theme.text.muted
  }

  const todoTextColor = (status: TodoStatus) => {
    if (status === "in_progress") return theme.markdown.heading
    if (status === "completed") return theme.text.muted
    if (status === "cancelled") return theme.text.faint
    return theme.text.base
  }

  const toolIcon = (status: ToolStatus) => {
    if (status === "completed") return "✓"
    if (status === "error" || status === "cancelled") return "×"
    if (status === "running") return "●"
    return "○"
  }

  const toolIconColor = (status: ToolStatus) => {
    if (status === "completed") return theme.text.feedback.success.base
    if (status === "error") return theme.text.feedback.error.base
    if (status === "cancelled") return theme.text.faint
    if (status === "running") return theme.markdown.heading
    return theme.text.muted
  }

  const mcpIcon = (status: string) => {
    if (status === "connected") return "✓"
    if (status === "failed") return "×"
    if (status === "pending") return "●"
    if (status === "needs_auth") return "→"
    return "○"
  }

  const mcpIconColor = (status: string) => {
    if (status === "connected") return theme.text.feedback.success.base
    if (status === "failed") return theme.text.feedback.error.base
    if (status === "pending" || status === "needs_auth") return theme.markdown.heading
    return theme.text.faint
  }

  const mcpLabel = (status: string) => {
    if (status === "connected") return "Connected"
    if (status === "pending") return "Connecting"
    if (status === "failed") return "Error"
    if (status === "disabled") return "Disabled"
    if (status === "needs_auth") return "Sign in"
    return status
  }

  return (
    <box flexDirection="column" width="100%">
      <box flexDirection="column" paddingBottom={1}>
        <For each={LOGO_ROWS}>
          {(row) => (
            <text fg={theme.markdown.heading} selectable={false} wrapMode="none">
              {row}
            </text>
          )}
        </For>
      </box>

      <box flexDirection="row">
        <text fg={theme.text.muted}>{dateLabel()}</text>
        <text fg={theme.text.base} flexGrow={1}>
          {`  ${clock()}`}
        </text>
      </box>

      <Show when={todos().length > 0}>
        <box flexDirection="column" paddingTop={1}>
          <box flexDirection="row" gap={1}>
            <text fg={theme.text.base}>
              <b>Tasks</b>
            </text>
            <text fg={theme.text.muted}>
              {taskStats().done}/{taskStats().total}
            </text>
            <box flexDirection="row">
              <text fg={theme.markdown.heading} wrapMode="none">
                {"▀".repeat(taskBar().filled)}
              </text>
              <text fg={theme.background.raised.high} wrapMode="none">
                {"▀".repeat(taskBar().empty)}
              </text>
            </box>
            <text fg={theme.markdown.heading}>{taskPercent()}</text>
            <Show when={allDone()}>
              <text fg={theme.markdown.heading} selectable={false}>
                ✦
              </text>
            </Show>
          </box>
          <For each={visibleTodos()}>
            {(todo) => (
              <box flexDirection="row" gap={1}>
                <text fg={todoIconColor(todo.status)}>{todoIcon(todo.status)}</text>
                <text
                  fg={todoTextColor(todo.status)}
                  flexGrow={1}
                  flexShrink={1}
                  minWidth={0}
                  wrapMode={todo.status === "in_progress" ? "word" : "none"}
                  truncate={todo.status !== "in_progress"}
                >
                  {todo.content}
                </text>
              </box>
            )}
          </For>
          <Show when={hiddenTodos() > 0}>
            <text fg={theme.text.faint}>{`  +${hiddenTodos()} more`}</text>
          </Show>
        </box>
      </Show>

      <box flexDirection="column" paddingTop={1}>
        <box
          flexDirection="row"
          gap={1}
          width="100%"
          onMouseDown={(event: any) => {
            if (event?.button !== 0) return
            listPressed = true
            event.preventDefault()
            event.stopPropagation()
          }}
          onMouseUp={(event: any) => {
            const hit = listPressed
            listPressed = false
            if (!hit || event?.button !== 0 || event?.isDragging) return
            event.preventDefault()
            event.stopPropagation()
            openChangeList()
          }}
          onMouseDragEnd={() => {
            listPressed = false
          }}
        >
          <text fg={theme.text.base} selectable={false}>
            <b>Changes</b>
          </text>
          <Show when={changes().length > 0}>
            <text fg={theme.text.muted} selectable={false}>
              {changes().length}
            </text>
          </Show>
          <Show when={changes().some((change) => change.status === "running")}>
            <text fg={theme.markdown.heading} selectable={false}>
              live
            </text>
          </Show>
          <text fg={theme.markdown.heading} selectable={false}>
            {"›"}
          </text>
        </box>
        <Show
          when={changes().length > 0}
          fallback={<text fg={theme.text.muted}>No file edits yet</text>}
        >
          <For each={changes()}>
            {(change, index) => {
              let pressed = false
              return (
                <box
                  flexDirection="column"
                  onMouseDown={(event: any) => {
                    if (event?.button !== 0) return
                    pressed = true
                    event.preventDefault()
                    event.stopPropagation()
                  }}
                  onMouseUp={(event: any) => {
                    const hit = pressed
                    pressed = false
                    if (!hit || event?.button !== 0 || event?.isDragging) return
                    event.preventDefault()
                    event.stopPropagation()
                    openChange(change)
                  }}
                  onMouseDragEnd={() => {
                    pressed = false
                  }}
                  onMouseOver={() => setHovered(change.id)}
                  onMouseOut={() => setHovered(undefined)}
                >
                <box flexDirection="row">
                  <text fg={toolIconColor(change.status)} flexShrink={0} selectable={false}>
                    {toolIcon(change.status)}
                  </text>
                  <text
                    fg={hovered() === change.id ? theme.markdown.heading : theme.text.base}
                    flexGrow={1}
                    flexShrink={1}
                    minWidth={0}
                    wrapMode="none"
                    truncate
                    selectable={false}
                  >
                    {` ${change.file}`}
                  </text>
                  <text fg={theme.text.faint} flexShrink={0} selectable={false}>
                    {` ${clockTime(change.at)}`}
                  </text>
                  <text fg={theme.text.feedback.success.base} flexShrink={0} selectable={false}>
                    {` +${change.additions}`}
                  </text>
                  <Show when={change.deletions > 0}>
                    <text fg={theme.text.feedback.error.base} flexShrink={0} selectable={false}>
                      {` −${change.deletions}`}
                    </text>
                  </Show>
                  <text fg={theme.markdown.heading} selectable={false}>
                    {" ›"}
                  </text>
                </box>
                <Show when={index() === 0}>
                  <For each={change.removed}>
                    {(line) => (
                      <box flexDirection="row">
                        <text fg={theme.text.feedback.error.base}>{"  - "}</text>
                        <text fg={theme.text.muted} flexShrink={1} minWidth={0} wrapMode="none" truncate>
                          {clip(line, 30)}
                        </text>
                      </box>
                    )}
                  </For>
                  <For each={change.added}>
                    {(line) => (
                      <box flexDirection="row">
                        <text fg={theme.text.feedback.success.base}>{"  + "}</text>
                        <text fg={theme.text.base} flexShrink={1} minWidth={0} wrapMode="none" truncate>
                          {clip(line, 30)}
                        </text>
                      </box>
                    )}
                  </For>
                </Show>
                </box>
              )
            }}
          </For>
        </Show>
      </box>

      <box flexDirection="column">
        <box flexDirection="row" gap={1}>
          <text fg={theme.text.base}>
            <b>Tools</b>
          </text>
          <Show
            when={activeTools().length > 0}
            fallback={
              <text fg={theme.text.muted}>
                {tools().length > 0 ? `${visibleTools().length} recent` : "idle"}
              </text>
            }
          >
            <text fg={theme.markdown.heading}>{activeTools().length} running</text>
          </Show>
        </box>
        <Show
          when={visibleTools().length > 0}
          fallback={
            <text fg={theme.text.muted}>No tool activity yet</text>
          }
        >
          <For each={visibleTools()}>
            {(tool) => (
              <Show
                when={tool.server}
                fallback={
                  <box flexDirection="row" gap={1}>
                    <text fg={toolIconColor(tool.status)} flexShrink={0}>
                      {toolIcon(tool.status)}
                    </text>
                    <text fg={theme.text.base} flexShrink={0}>
                      {tool.label}
                    </text>
                    <Show when={tool.detail}>
                      <text fg={theme.text.muted} flexGrow={1} flexShrink={1} minWidth={0} wrapMode="none" truncate>
                        {clip(tool.detail, detailBudget(tool))}
                      </text>
                    </Show>
                  </box>
                }
              >
                <box flexDirection="column">
                  <box flexDirection="row" gap={1}>
                    <text fg={toolIconColor(tool.status)} flexShrink={0}>
                      {toolIcon(tool.status)}
                    </text>
                    <text fg={theme.text.feedback.info.base} flexShrink={0}>
                      MCP
                    </text>
                    <text fg={theme.text.base} flexShrink={1} minWidth={0} wrapMode="none" truncate>
                      {tool.server}/{tool.label}
                    </text>
                  </box>
                  <Show when={tool.detail}>
                    <text fg={theme.text.muted} wrapMode="none" truncate>
                      {"  " + clip(tool.detail, 38)}
                    </text>
                  </Show>
                </box>
              </Show>
            )}
          </For>
        </Show>
      </box>

      <box flexDirection="column">
        <For each={mcp()}>
          {(server, index) => (
            <box flexDirection="row">
              <Show when={index() === 0}>
                <text fg={theme.text.base}>
                  <b>MCP</b>
                </text>
                <text fg={theme.text.muted}>{` ${mcp().length}`}</text>
              </Show>
              <text fg={mcpIconColor(server.status)}>{` ${mcpIcon(server.status)}`}</text>
              <text fg={theme.text.base} flexShrink={1} wrapMode="none" truncate>
                {` ${server.name}`}
              </text>
              <text fg={server.status === "failed" ? theme.text.feedback.error.base : theme.text.muted}>
                {` ${mcpLabel(server.status)}`}
              </text>
            </box>
          )}
        </For>
        <Show when={mcp().length === 0}>
          <box flexDirection="row">
            <text fg={theme.text.base}>
              <b>MCP</b>
            </text>
            <text fg={theme.text.muted}> No servers configured</text>
          </box>
        </Show>
      </box>
    </box>
  )
}
