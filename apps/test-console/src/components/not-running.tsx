/** `command` starts only the missing side. */
export function NotRunning({ command }: { command: string }) {
  return (
    <p role="status" className="rounded-lg border border-destructive/40 p-3 text-sm">
      Not running. Start everything with <code className="font-mono">pnpm dev</code>, or only this
      side with <code className="font-mono">{command}</code>. This page reconnects by itself.
    </p>
  )
}
