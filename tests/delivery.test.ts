import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { beforeEach, expect, onTestFinished, test, vi } from "vitest"
import { createGuestApp } from "../apps/guest-device/src/app.ts"
import { openInbox } from "../apps/guest-device/src/inbox.ts"
import { createAckSender } from "../apps/guest-device/src/send-ack.ts"
import { openAlerts } from "../apps/booking-server/src/alerts.ts"
import { createApp } from "../apps/booking-server/src/app.ts"
import { openBookingStore } from "../apps/booking-server/src/booking-store.ts"
import { createDelivery } from "../apps/booking-server/src/delivery.ts"
import { createGuestChannel } from "../apps/booking-server/src/guest-channel.ts"
import { temporaryFolder } from "../packages/shared/src/testing.ts"

// The real server and the real simulator, joined by a fake network that calls one from the other.

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {})
  vi.spyOn(console, "error").mockImplementation(() => {})
  return () => vi.restoreAllMocks()
})

test("a confirmation is delivered, acknowledged and not sent again", async () => {
  const system = await startSystem(await temporaryFolder())

  const response = await system.book()

  expect(await response.json()).toEqual({ reservationId: "R123", status: "pending" })
  await vi.waitFor(async () => expect(await system.pending()).toEqual([]))
  const [entry, ...others] = await system.inbox.list()
  expect(entry).toMatchObject({ reservationId: "R123", guest: "ana@example.com" })
  expect(others).toEqual([])

  await vi.waitFor(() => expect(console.log).toHaveBeenCalledWith("R123: delivered"))
  const sendsWhenDelivered = system.sendToGuest.mock.calls.length
  await pause(100)
  expect(system.sendToGuest).toHaveBeenCalledTimes(sendsWhenDelivered)
})

test("a guest who is offline gets the confirmation after coming back", async () => {
  const system = await startSystem(await temporaryFolder())
  await system.setMode("offline")
  await system.book()
  await vi.waitFor(() => expect(system.sendToGuest.mock.calls.length).toBeGreaterThanOrEqual(3))
  expect(await system.inbox.list()).toEqual([])
  expect(await system.pending()).toHaveLength(1)

  await system.setMode("online")

  await vi.waitFor(async () => expect(await system.pending()).toEqual([]))
  expect(await system.inbox.list()).toHaveLength(1)
})

test("a lost acknowledgement causes another send, but the guest sees one confirmation", async () => {
  const system = await startSystem(await temporaryFolder())
  await system.setMode("lose-ack")
  await system.book()
  await vi.waitFor(() => expect(system.sendToGuest.mock.calls.length).toBeGreaterThanOrEqual(3))
  const firstInbox = await system.inbox.list()
  expect(firstInbox).toHaveLength(1)
  expect(await system.pending()).toHaveLength(1)

  await system.setMode("online")

  await vi.waitFor(async () => expect(await system.pending()).toEqual([]))
  expect(await system.inbox.list()).toEqual(firstInbox)
})

test("a restarted server delivers what was still pending", async () => {
  const folder = await temporaryFolder()
  const before = await startSystem(folder)
  await before.setMode("offline")
  await before.book()
  await vi.waitFor(() => expect(before.sendToGuest).toHaveBeenCalled())
  before.stop()

  const after = await startSystem(folder)

  await vi.waitFor(async () => expect(await after.pending()).toEqual([]))
  expect(await after.inbox.list()).toMatchObject([{ reservationId: "R123" }])
})

test("a lost acknowledgement is recovered after the server and the device both restart", async () => {
  const folder = await temporaryFolder()
  const before = await startSystem(folder)
  await before.setMode("lose-ack")
  await before.book()
  await vi.waitFor(async () => expect(await before.inbox.list()).toHaveLength(1))
  const inboxBefore = await before.inbox.list()
  expect(await before.pending()).toHaveLength(1)
  before.stop()

  const after = await startSystem(folder)

  await vi.waitFor(async () => expect(await after.pending()).toEqual([]))
  expect(after.sendToGuest).toHaveBeenCalled()
  // Equal down to receivedAt: the repeat neither added an entry nor replaced the first one.
  expect(await after.inbox.list()).toEqual(inboxBefore)
})

test("a device that never answers doesn't stop the retries", async () => {
  const system = await startSystem(await temporaryFolder())
  system.sendToGuest.mockImplementationOnce(
    (_, init) =>
      new Promise((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason))
      }),
  )

  await system.book()

  await vi.waitFor(async () => expect(await system.pending()).toEqual([]))
  expect(system.sendToGuest.mock.calls.length).toBeGreaterThanOrEqual(2)
  expect(await system.inbox.list()).toHaveLength(1)
})

test("after five attempts someone is alerted once, and the guest still gets the confirmation", async () => {
  const system = await startSystem(await temporaryFolder())
  await system.setMode("offline")
  await system.book()
  const [booking] = await system.store.findPending()

  await vi.waitFor(async () => expect(await system.alerts.findOpen()).toHaveLength(1))
  const alertsWhenRaised = await system.alerts.findOpen()
  expect(alertsWhenRaised).toEqual([
    {
      reservationId: "R123",
      guest: "ana@example.com",
      confirmationCode: booking?.confirmationCode,
      attempts: 5,
      lastProblem: "the guest's device answered 503",
      raisedAt: expect.any(String),
      resolvedAt: null,
    },
  ])

  const sends = system.sendToGuest.mock.calls.length
  await vi.waitFor(() => expect(system.sendToGuest.mock.calls.length).toBeGreaterThan(sends + 2))
  expect(await system.alerts.findOpen()).toEqual(alertsWhenRaised)
  expect(vi.mocked(console.error).mock.calls.filter(([line]) => line.startsWith("ALERT"))).toEqual([
    [
      "ALERT R123: not acknowledged after 5 attempts. Last problem: the guest's device answered 503",
    ],
  ])

  await system.setMode("online")
  await vi.waitFor(async () => expect(await system.alerts.findOpen()).toEqual([]))
  expect(await system.pending()).toEqual([])
  expect(await system.inbox.list()).toHaveLength(1)
})

test("a restart keeps the alert, and closes it if the booking was delivered meanwhile", async () => {
  const folder = await temporaryFolder()
  const before = await startSystem(folder)
  await before.setMode("lose-ack")
  await before.book()
  await vi.waitFor(async () => expect(await before.alerts.findOpen()).toHaveLength(1))
  const [alert] = await before.alerts.findOpen()
  expect(alert?.lastProblem).toBe("sent, but not acknowledged")
  before.stop()
  // The acknowledgement is saved, but the server stops before closing the alert.
  const [booking] = await before.pending()
  await before.store.acknowledge(booking!.confirmationCode, booking!.ackToken)

  const after = await startSystem(folder)

  await vi.waitFor(async () => expect(await after.alerts.findOpen()).toEqual([]))
  const saved = JSON.parse(await readFile(join(folder, "alerts.json"), "utf8"))
  const { deliveredAt } = (await after.store.findByCode(booking!.confirmationCode))!
  expect(saved).toEqual({ [booking!.confirmationCode]: { ...alert, resolvedAt: deliveredAt } })
  expect(JSON.stringify(saved)).not.toContain(booking!.ackToken)
  expect(after.sendToGuest).not.toHaveBeenCalled()
})

test("no log line contains the ack token, whatever goes wrong", async () => {
  const system = await startSystem(await temporaryFolder())
  await system.setMode("offline")
  await system.book()
  const [booking] = await system.pending()
  await vi.waitFor(() => expect(console.error).toHaveBeenCalled())
  await system.setMode("lose-ack")
  await vi.waitFor(async () => expect(await system.inbox.list()).toHaveLength(1))
  system.sendToServer.mockRejectedValueOnce(new Error("connection lost"))
  await system.setMode("online")
  await vi.waitFor(async () => expect(await system.pending()).toEqual([]))

  const lines = [...vi.mocked(console.log).mock.calls, ...vi.mocked(console.error).mock.calls]
  expect(lines).toContainEqual(["R123: acknowledgement failed: connection lost"])
  expect(JSON.stringify(lines)).not.toContain(booking?.ackToken)
})

/** Starts both sides on the files in this folder, as src/server.ts and guest/server.ts do. */
async function startSystem(folder: string) {
  const store = await openBookingStore(join(folder, "bookings.json"))
  const alerts = await openAlerts(join(folder, "alerts.json"))
  const inbox = await openInbox(join(folder, "guest-inbox.json"))

  const sendToServer = vi.fn<typeof fetch>(async (url, init) => app.request(String(url), init))
  const guestApp = createGuestApp({
    inbox,
    sendAck: createAckSender({ serverUrl: "http://server", fetch: sendToServer }),
  })

  const sendToGuest = vi.fn<typeof fetch>(async (url, init) => guestApp.request(String(url), init))
  const send = createGuestChannel({ guestUrl: "http://guest", fetch: sendToGuest, timeoutMs: 50 })
  const delivery = createDelivery({ store, alerts, send, firstRetryMs: 5, maxRetryMs: 20 })
  const app = createApp({ store, startDelivery: delivery.start })
  onTestFinished(() => delivery.stop())
  const unfinished = [...(await store.findPending()), ...(await alerts.findOpen())]
  unfinished.forEach(delivery.start)

  return {
    store,
    alerts,
    inbox,
    sendToGuest,
    sendToServer,
    stop: delivery.stop,
    pending: () => store.findPending(),
    book: async () =>
      app.request("/bookings", {
        method: "POST",
        body: JSON.stringify({ reservationId: "R123", guest: "ana@example.com" }),
      }),
    setMode: async (mode: "online" | "offline" | "lose-ack") =>
      guestApp.request("/mode", { method: "PUT", body: JSON.stringify({ mode }) }),
  }
}

function pause(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
