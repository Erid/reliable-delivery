import type { BookingRequest, DeviceMode } from "@reliable-delivery/shared/api"
import { useState } from "react"
import { loadBookings, loadDevice, send, type Exchange } from "./api.ts"
import { BookingServerCard } from "./components/booking-server-card.tsx"
import { GuestDeviceCard } from "./components/guest-device-card.tsx"
import { LastRequests } from "./components/last-requests.tsx"
import { ScenarioPicker } from "./components/scenario-picker.tsx"
import type { Scenario } from "./scenarios.ts"
import { usePolling } from "./use-polling.ts"

export function App() {
  const server = usePolling(loadBookings)
  const device = usePolling(loadDevice)
  const [exchanges, setExchanges] = useState<Exchange[]>([])

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-4 p-4 sm:p-6">
      <header>
        <h1 className="text-2xl font-semibold">Reliable delivery</h1>
        <p className="text-muted-foreground">
          Make bookings, break the guest&apos;s connection, and watch the confirmation arrive once.
        </p>
      </header>
      <ScenarioPicker
        disabled={server.data === undefined || device.data === undefined}
        onRun={runScenario}
      />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <BookingServerCard
          bookings={server.data}
          unreachable={server.unreachable}
          onBook={(booking) => show([send("server", "POST", "/bookings", booking)])}
          onLookUp={lookUp}
        />
        <GuestDeviceCard
          device={device.data}
          unreachable={device.unreachable}
          onModeChange={(mode) => show([changeMode(mode)])}
          onLookUp={lookUp}
        />
      </div>
      <LastRequests exchanges={exchanges} />
    </main>
  )

  async function runScenario({ mode, bookings }: Scenario) {
    // The device must be in the right mode before the first attempt.
    const modeChange = await changeMode(mode)
    await show([
      Promise.resolve(modeChange),
      ...bookings().map((booking: BookingRequest) => send("server", "POST", "/bookings", booking)),
    ])
  }

  async function lookUp(code: string) {
    await show([send("server", "GET", `/${encodeURIComponent(code)}`)])
  }

  /** Waits for the answers, shows them, and updates both sides without waiting for the next poll. */
  async function show(requests: Promise<Exchange>[]) {
    setExchanges(await Promise.all(requests))
    await Promise.all([server.refresh(), device.refresh()])
  }
}

function changeMode(mode: DeviceMode) {
  return send("device", "PUT", "/mode", { mode })
}
