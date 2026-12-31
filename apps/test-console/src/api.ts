import type { BookingSummary, DeviceMode, InboxEntry } from "@reliable-delivery/shared/api"

export type Side = "server" | "device"

/** One request and its answer, as shown under "Last requests". */
export type Exchange = {
  side: Side
  request: string
  status: number
  answer: string
}

export type DeviceState = { mode: DeviceMode; inbox: InboxEntry[] }

// The paths that vite.config.ts forwards to each side.
const PREFIX: Record<Side, string> = { server: "/api", device: "/device" }

export function loadBookings(): Promise<BookingSummary[]> {
  return load("server", "/bookings")
}

export async function loadDevice(): Promise<DeviceState> {
  const [{ mode }, inbox] = await Promise.all([
    load<{ mode: DeviceMode }>("device", "/mode"),
    load<InboxEntry[]>("device", "/confirmations"),
  ])
  return { mode, inbox }
}

/** Sends a request that the user asked for. An error answer is shown like any other. */
export async function send(
  side: Side,
  method: string,
  path: string,
  body?: unknown,
): Promise<Exchange> {
  const sent = body === undefined ? "" : JSON.stringify(body)
  const request = `${method} ${path} ${sent}`.trim()
  try {
    const response = await fetch(PREFIX[side] + path, {
      method,
      headers: sent ? { "Content-Type": "application/json" } : {},
      body: sent || null,
    })
    return { side, request, status: response.status, answer: await response.text() }
  } catch {
    return { side, request, status: 0, answer: "No answer" }
  }
}

async function load<T>(side: Side, path: string): Promise<T> {
  const response = await fetch(PREFIX[side] + path, { signal: AbortSignal.timeout(3_000) })
  if (!response.ok) throw new Error(`${path} answered ${response.status}`)
  return (await response.json()) as T
}
