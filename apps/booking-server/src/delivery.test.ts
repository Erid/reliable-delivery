import { join } from "node:path"
import { beforeEach, expect, onTestFinished, test, vi } from "vitest"
import { temporaryFolder } from "@reliable-delivery/shared/testing"
import { openAlerts } from "./alerts.ts"
import type { Booking } from "./booking.ts"
import { openBookingStore } from "./booking-store.ts"
import { createDelivery, retryDelay } from "./delivery.ts"

const booking: Booking = {
  confirmationCode: "a2b34",
  reservationId: "R123",
  guest: "ana@example.com",
  createdAt: "2026-12-31T10:00:00.000Z",
  deliveredAt: null,
  ackToken: "7d8a1f0e-4c55-4c1b-9d0f-3a1b2c4d5e6f",
}

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {})
  vi.spyOn(console, "error").mockImplementation(() => {})
  return () => vi.restoreAllMocks()
})

test("the wait doubles after each attempt, up to the maximum", () => {
  const delays = [1, 2, 3, 4, 5, 6, 7, 5000].map((attempt) => retryDelay(attempt, 1_000, 30_000))
  expect(delays).toEqual([1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000, 30_000])
})

test("starting a booking that is already being delivered does nothing", async () => {
  const { delivery, send } = await setUp({ firstRetryMs: 60_000 })

  delivery.start(booking)
  delivery.start(booking)
  await vi.waitFor(() => expect(send).toHaveBeenCalled())
  delivery.start(booking)
  await new Promise((resolve) => setTimeout(resolve, 30))

  expect(send).toHaveBeenCalledTimes(1)
})

test("an unexpected error is logged and followed by another attempt", async () => {
  const { store, delivery, send } = await setUp({ firstRetryMs: 1 })
  vi.spyOn(store, "findByCode").mockRejectedValueOnce(new Error("disk trouble"))
  send.mockRejectedValueOnce(new Error("bug in the channel"))

  delivery.start(booking)
  await vi.waitFor(() => expect(send.mock.calls.length).toBeGreaterThanOrEqual(2))

  expect(console.error).toHaveBeenCalledWith("R123: attempt 1 failed: disk trouble")
  expect(console.error).toHaveBeenCalledWith("R123: attempt 2 failed: bug in the channel")
})

test("progress shows the attempts so far and disappears once delivered", async () => {
  const { store, delivery, send } = await setUp({ firstRetryMs: 50 })
  send.mockRejectedValueOnce(new Error("device offline"))
  expect(delivery.progress("a2b34")).toBeUndefined()

  delivery.start(booking)
  expect(delivery.progress("a2b34")).toMatchObject({ attempts: 0, lastProblem: null })
  await vi.waitFor(() =>
    expect(delivery.progress("a2b34")).toEqual({
      attempts: 1,
      lastProblem: "device offline",
      nextAttemptAt: expect.any(String),
    }),
  )
  await vi.waitFor(() =>
    expect(delivery.progress("a2b34")).toMatchObject({
      attempts: 2,
      lastProblem: "sent, but not acknowledged",
    }),
  )

  await store.acknowledge("a2b34", booking.ackToken)
  await vi.waitFor(() => expect(delivery.progress("a2b34")).toBeUndefined())
})

test("without an acknowledgement it never stops sending", async () => {
  const { store, delivery, send } = await setUp({ firstRetryMs: 1, maxRetryMs: 1 })

  delivery.start(booking)
  await vi.waitFor(() => expect(send.mock.calls.length).toBeGreaterThanOrEqual(100))

  expect(await store.findPending()).toHaveLength(1)
})

test("trouble with saving the alert doesn't stop the sending", async () => {
  const { alerts, delivery, send } = await setUp({ firstRetryMs: 1 })
  vi.spyOn(alerts, "raise").mockRejectedValue(new Error("disk full"))

  delivery.start(booking)
  await vi.waitFor(() => expect(send.mock.calls.length).toBeGreaterThanOrEqual(7))

  expect(console.error).toHaveBeenCalledWith("R123: the alert wasn't saved: disk full")
})

async function setUp(retries: { firstRetryMs: number; maxRetryMs?: number }) {
  const folder = await temporaryFolder()
  const store = await openBookingStore(join(folder, "bookings.json"))
  const alerts = await openAlerts(join(folder, "alerts.json"))
  await store.create(booking)
  const send = vi.fn<(booking: Booking) => Promise<void>>().mockResolvedValue()
  const delivery = createDelivery({ store, alerts, send, ...retries })
  onTestFinished(() => delivery.stop())
  return { store, alerts, delivery, send }
}
