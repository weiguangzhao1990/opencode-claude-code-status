import { usePlugin } from "@opencode/plugin/tui"
import { createEffect, createMemo, createSignal, onCleanup, Show } from "solid-js"

const FRAMES = ["✻", "✽", "✢", "✶"]
const VERBS = ["Thinking", "Pondering", "Noodling", "Clauding", "Churning", "Brewing", "Vibing", "Percolating"]

function clip(value: string, max: number) {
  return value.length > max ? value.slice(0, max - 1) + "…" : value
}

function formatDuration(total: number) {
  const seconds = Math.max(0, Math.floor(total))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

export function ClaudeStatus(props: { compact?: boolean; sessionID?: string }) {
  const context = usePlugin()
  const theme = context.theme
  const [tick, setTick] = createSignal(0)
  const [worked, setWorked] = createSignal<{ sessionID: string; seconds: number } | undefined>()

  let timer: ReturnType<typeof setTimeout> | undefined
  const schedule = () => {
    setTick((value) => value + 1)
    const delay =
      props.sessionID && context.data.session.status(props.sessionID) === "running" ? 250 : 1500
    timer = setTimeout(schedule, delay)
  }
  schedule()
  onCleanup(() => {
    if (timer) clearTimeout(timer)
  })

  const running = createMemo(() => {
    tick()
    return props.sessionID ? context.data.session.status(props.sessionID) === "running" : false
  })

  // Claude Code finishes a turn with "Worked for 12s". Track the running -> idle
  // transition so the duration stays in the footer until the next prompt.
  let startedAt: number | undefined
  let previousRunning = false
  createEffect(() => {
    const isRunning = running()
    const sessionID = props.sessionID
    if (isRunning && !previousRunning) {
      startedAt = (sessionID ? context.data.session.get(sessionID)?.time.busy : undefined) ?? Date.now()
      setWorked(undefined)
    } else if (!isRunning && previousRunning) {
      const seconds = startedAt ? Math.round((Date.now() - startedAt) / 1000) : 0
      if (sessionID && seconds > 0) setWorked({ sessionID, seconds })
      startedAt = undefined
    }
    previousRunning = isRunning
  })

  const frame = createMemo(() => FRAMES[Math.floor(tick() / 2) % FRAMES.length] ?? "✻")

  const seconds = createMemo(() => {
    tick()
    if (!running() || !props.sessionID) return 0
    const busy = context.data.session.get(props.sessionID)?.time.busy
    return busy ? Math.max(0, Math.floor((Date.now() - busy) / 1000)) : 0
  })

  const verb = createMemo(() => VERBS[Math.floor(seconds() / 4) % VERBS.length] ?? "Thinking")

  const workedLabel = createMemo(() => {
    const value = worked()
    if (!value || value.sessionID !== props.sessionID) return ""
    return `Worked for ${formatDuration(value.seconds)}`
  })

  const clock = createMemo(() => {
    tick()
    const date = new Date()
    return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`
  })

  const folder = createMemo(() => {
    tick()
    const directory =
      (props.sessionID ? context.data.session.get(props.sessionID)?.location.directory : undefined) ??
      context.location?.directory ??
      context.data.location.default().directory
    return clip(directory.split(/[\\/]/).filter(Boolean).pop() ?? directory, 24)
  })

  return (
    <box flexDirection="row" flexShrink={0}>
      <Show when={props.compact}>
        <text fg={theme.markdown.heading}>{"✻ "}</text>
        <text fg={theme.text.base}>Claude Code</text>
      </Show>
      <Show when={!props.compact && running()}>
        <text fg={theme.markdown.heading}>{`${frame()}  ${verb()}…`}</text>
        <text fg={theme.text.muted}>{` (${formatDuration(seconds())})`}</text>
      </Show>
      <Show when={!props.compact && !running() && workedLabel()}>
        <text fg={theme.text.muted}>{`✻ ${workedLabel()}`}</text>
      </Show>
      <Show when={!props.compact && !running() && !workedLabel()}>
        <text fg={theme.text.faint}>{`✻ ${folder()}`}</text>
      </Show>
      <text fg={theme.text.faint}>{` · ${clock()}`}</text>
    </box>
  )
}
