import { createComponent } from "solid-js"
import { Plugin } from "@opencode/plugin/tui"
import { ClaudeStatus } from "./status.tsx"
import { SidebarActivity } from "./sidebar.tsx"

export default Plugin.define({
  id: "claude-code.status",
  setup(context) {
    const home = context.ui.slot({
      append: "home.footer.status",
      render: () => createComponent(ClaudeStatus, { compact: true }),
    })

    const prompt = context.ui.slot({
      append: "prompt.footer.status",
      render: (input) => createComponent(ClaudeStatus, { sessionID: input.sessionID }),
    })

    // Replace the built-in sidebar body: the stock Todo panel renders completed
    // and pending items in the same muted gray, and we want a colored task list
    // plus a live view of the tools/MCP calls the assistant is using.
    const sidebar = context.ui.slot({
      replace: "sidebar.content",
      render: (input) => createComponent(SidebarActivity, { sessionID: input.sessionID }),
    })

    try {
      const location = context.location ?? context.data.location.default()
      const result = (context.data.location as any).mcp?.server?.sync?.(location)
      if (result && typeof result.catch === "function") result.catch(() => {})
    } catch {
      // Location or MCP data is not ready yet; the panel reads it again later.
    }

    return () => {
      home()
      prompt()
      sidebar()
    }
  },
})
