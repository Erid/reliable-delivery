import type { DeviceMode, InboxEntry } from "@reliable-delivery/shared/api"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import type { DeviceState } from "../api.ts"
import { NotRunning } from "./not-running.tsx"

type GuestDeviceCardProps = {
  device: DeviceState | undefined
  unreachable: boolean
  onModeChange: (mode: DeviceMode) => void
  onLookUp: (code: string) => void
}

export function GuestDeviceCard({
  device,
  unreachable,
  onModeChange,
  onLookUp,
}: GuestDeviceCardProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Guest&apos;s device</h2>
        </CardTitle>
        <CardDescription>What the guest sees</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {unreachable && <NotRunning command="pnpm guest" />}
        {device && (
          <>
            <ToggleGroup
              aria-label="Device mode"
              variant="outline"
              spacing={0}
              value={[device.mode]}
              onValueChange={([mode]) => {
                // Empty when the current mode is pressed again. A device always has a mode.
                if (mode) onModeChange(mode as DeviceMode)
              }}
            >
              {MODES.map(({ mode, label }) => (
                <ToggleGroupItem
                  key={mode}
                  value={mode}
                  className="aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                >
                  {label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <Inbox entries={device.inbox} onLookUp={onLookUp} />
          </>
        )}
      </CardContent>
    </Card>
  )
}

const MODES: { mode: DeviceMode; label: string }[] = [
  { mode: "online", label: "Online" },
  { mode: "offline", label: "Offline" },
  { mode: "lose-ack", label: "Lose acknowledgements" },
]

function Inbox({ entries, onLookUp }: { entries: InboxEntry[]; onLookUp: (code: string) => void }) {
  if (entries.length === 0) {
    return <p className="text-sm text-muted-foreground">The inbox is empty.</p>
  }
  const newestFirst = entries.toSorted((a, b) => b.receivedAt.localeCompare(a.receivedAt))
  return (
    <ul aria-label="Inbox" tabIndex={0} className="flex max-h-120 flex-col gap-2 overflow-y-auto">
      {newestFirst.map((entry) => (
        <li key={entry.confirmationCode} className="rounded-lg bg-muted p-3 text-sm">
          <p className="text-muted-foreground">
            To {entry.guest}, {new Date(entry.receivedAt).toLocaleTimeString()}
          </p>
          <p>
            Reservation {entry.reservationId} is confirmed. Your code is{" "}
            <Button
              variant="link"
              className="h-auto p-0 font-mono underline"
              onClick={() => onLookUp(entry.confirmationCode)}
            >
              {entry.confirmationCode}
            </Button>
          </p>
          {entry.repeatsIgnored > 0 && (
            <p className="text-muted-foreground">
              Received {entry.repeatsIgnored + 1} times, shown once
            </p>
          )}
        </li>
      ))}
    </ul>
  )
}
