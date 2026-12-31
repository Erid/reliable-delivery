import { rm } from "node:fs/promises"
import { join } from "node:path"
import { expect, onTestFinished, test, vi } from "vitest"
import { temporaryFolder } from "@reliable-delivery/shared/testing"
import { openAlerts } from "./alerts.ts"
import { createApp } from "./app.ts"
import { openBookingStore } from "./booking-store.ts"
import type { Delivery } from "./delivery.ts"

const ana = { reservationId: "R123", guest: "ana@example.com" }

test("POST /bookings saves the booking and starts its delivery without returning the code", async () => {
  const { post, startDelivery, onlyBooking } = await openApp()

  const response = await post("/bookings", ana)

  expect(response.status).toBe(201)
  expect(await response.json()).toEqual({ reservationId: "R123", status: "pending" })
  const booking = await onlyBooking()
  expect(booking).toMatchObject(ana)
  expect(startDelivery.mock.calls).toEqual([[booking]])
})

test("a repeated POST answers with the current status and delivers nothing new", async () => {
  const { post, startDelivery, onlyBooking } = await openApp()
  await post("/bookings", ana)
  const { confirmationCode, ackToken } = await onlyBooking()

  const whilePending = await post("/bookings", ana)
  expect(whilePending.status).toBe(200)
  expect(await whilePending.json()).toEqual({ reservationId: "R123", status: "pending" })

  await post("/acknowledgements", { confirmationCode, ackToken })
  const afterDelivery = await post("/bookings", ana)
  expect(afterDelivery.status).toBe(200)
  expect(await afterDelivery.json()).toEqual({ reservationId: "R123", status: "delivered" })
  expect(startDelivery).toHaveBeenCalledTimes(1)
})

test("a reservation booked for another guest is a conflict", async () => {
  const { post, startDelivery } = await openApp()
  await post("/bookings", ana)

  const response = await post("/bookings", { ...ana, guest: "luis@example.com" })

  expect(response.status).toBe(409)
  expect(startDelivery).toHaveBeenCalledTimes(1)
})

test.each([
  ["invalid JSON", "{oops", "valid JSON"],
  ["a missing field", { reservationId: "R123" }, "guest"],
  ["a blank field", { ...ana, reservationId: "  " }, "reservationId"],
  ["an unknown field", { ...ana, room: "101" }, "room"],
  ["a line break", { ...ana, reservationId: "R1: delivered\nALERT R2" }, "reservationId"],
  ["a terminal escape code", { ...ana, guest: "\u001b[2Jana" }, "guest"],
])("POST /bookings refuses %s", async (_, body, reason) => {
  const { post, store, startDelivery } = await openApp()

  const response = await post("/bookings", body)

  expect(response.status).toBe(400)
  expect(await response.json()).toEqual({ error: expect.stringContaining(reason) })
  expect(await store.findPending()).toEqual([])
  expect(startDelivery).not.toHaveBeenCalled()
})

test("a huge request is refused", async () => {
  const { app, store } = await openApp()
  const body = JSON.stringify({ ...ana, guest: "a".repeat(20_000) })

  const response = await app.request("/bookings", {
    method: "POST",
    headers: { "Content-Length": String(body.length) },
    body,
  })

  expect(response.status).toBe(413)
  expect(await store.findAll()).toEqual([])
})

test("GET /:code returns the booking, also when the code is typed in capitals", async () => {
  const { app, post, onlyBooking } = await openApp()
  await post("/bookings", ana)
  const { confirmationCode, createdAt } = await onlyBooking()

  for (const code of [confirmationCode, confirmationCode.toUpperCase()]) {
    const response = await app.request(`/${code}`)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      ...ana,
      confirmationCode,
      createdAt,
      deliveredAt: null,
    })
  }
})

test.each(["/zzzzz", "/abc", "/constructor"])("GET %s finds no booking", async (path) => {
  const { app } = await openApp()
  expect((await app.request(path)).status).toBe(404)
})

test("GET /bookings lists the newest first, with progress and alerts", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-31T10:00:00.000Z") })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  vi.spyOn(console, "error").mockImplementation(() => {})
  const { app, post, store, alerts, progress } = await openApp()
  await post("/bookings", ana)
  const [first] = await store.findAll()
  await alerts.raise(first!, 5, "device offline")
  vi.setSystemTime(new Date("2026-12-31T10:01:00.000Z"))
  await store.acknowledge(first!.confirmationCode, first!.ackToken)
  await post("/bookings", { reservationId: "R124", guest: "luis@example.com" })
  const current = { attempts: 2, lastProblem: "device offline", nextAttemptAt: null }
  progress.mockReturnValue(current)

  const text = await (await app.request("/bookings")).text()

  expect(JSON.parse(text)).toEqual([
    {
      reservationId: "R124",
      status: "pending",
      createdAt: "2026-12-31T10:01:00.000Z",
      deliveredAt: null,
      progress: current,
      alert: null,
    },
    {
      reservationId: "R123",
      status: "delivered",
      createdAt: "2026-12-31T10:00:00.000Z",
      deliveredAt: "2026-12-31T10:01:00.000Z",
      progress: null,
      alert: {
        attempts: 5,
        lastProblem: "device offline",
        raisedAt: "2026-12-31T10:00:00.000Z",
        // Delivered is enough: the alert's own file is updated a little later.
        resolvedAt: "2026-12-31T10:01:00.000Z",
      },
    },
  ])
  for (const { guest, confirmationCode, ackToken } of await store.findAll()) {
    expect(text).not.toContain(guest)
    expect(text).not.toContain(confirmationCode)
    expect(text).not.toContain(ackToken)
  }
})

test("an acknowledgement marks the booking as delivered and can be repeated", async () => {
  const { app, post, onlyBooking } = await openApp()
  await post("/bookings", ana)
  const { confirmationCode, ackToken } = await onlyBooking()

  expect((await post("/acknowledgements", { confirmationCode, ackToken })).status).toBe(204)
  expect((await post("/acknowledgements", { confirmationCode, ackToken })).status).toBe(204)

  const details = await (await app.request(`/${confirmationCode}`)).json()
  expect(details).toMatchObject({ deliveredAt: expect.any(String) })
})

test("a wrong token and a wrong code get the same answer and deliver nothing", async () => {
  const { post, onlyBooking } = await openApp()
  await post("/bookings", ana)
  const { confirmationCode, ackToken } = await onlyBooking()

  const wrongToken = await post("/acknowledgements", {
    confirmationCode,
    ackToken: crypto.randomUUID(),
  })
  const wrongCode = await post("/acknowledgements", { confirmationCode: "zzzzz", ackToken })

  expect(wrongToken.status).toBe(404)
  expect(wrongCode.status).toBe(404)
  expect(await wrongToken.json()).toEqual(await wrongCode.json())
  expect((await onlyBooking()).deliveredAt).toBeNull()
})

test("nothing is delivered when the booking can't be saved", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  const { post, folder, store, startDelivery } = await openApp()
  await rm(folder, { recursive: true })

  const response = await post("/bookings", ana)

  expect(response.status).toBe(500)
  expect(await store.findPending()).toEqual([])
  expect(startDelivery).not.toHaveBeenCalled()
})

test("no response or log line contains the ack token", async () => {
  const errorLog = vi.spyOn(console, "error").mockImplementation(() => {})
  const { app, post, folder, onlyBooking } = await openApp()
  const responses = [await post("/bookings", ana)]
  const { confirmationCode, ackToken } = await onlyBooking()

  responses.push(
    await post("/bookings", ana),
    await post("/bookings", { ...ana, guest: "luis@example.com" }),
    await post("/bookings", { ...ana, ackToken }),
    await post("/bookings", `{"ackToken":${ackToken}}`),
    await post("/acknowledgements", `{"ackToken":${ackToken}}`),
    await post("/acknowledgements", { confirmationCode: "nope", ackToken }),
    await post("/acknowledgements", { confirmationCode: "zzzzz", ackToken }),
    await app.request(`/${confirmationCode}`),
    await app.request("/bookings"),
  )
  await rm(folder, { recursive: true })
  const failedSave = await post("/acknowledgements", { confirmationCode, ackToken })
  expect(failedSave.status).toBe(500)
  responses.push(failedSave)

  for (const response of responses) {
    const headers = JSON.stringify([...response.headers])
    expect(headers + (await response.text())).not.toContain(ackToken)
  }
  expect(errorLog).toHaveBeenCalled()
  expect(JSON.stringify(errorLog.mock.calls)).not.toContain(ackToken)
})

async function openApp() {
  onTestFinished(() => {
    vi.restoreAllMocks()
  })
  const folder = await temporaryFolder()
  const store = await openBookingStore(join(folder, "bookings.json"))
  const alerts = await openAlerts(join(folder, "alerts.json"))
  const startDelivery = vi.fn<Delivery["start"]>()
  const progress = vi.fn<Delivery["progress"]>()
  const app = createApp({ store, alerts, delivery: { start: startDelivery, progress } })

  return {
    app,
    folder,
    store,
    alerts,
    progress,
    startDelivery,
    /** Sends a string as it is, so a test can send invalid JSON. */
    post: async (path: string, body: unknown) =>
      app.request(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
    async onlyBooking() {
      const [booking, ...others] = await store.findPending()
      if (!booking || others.length > 0) throw new Error("Expected exactly one pending booking")
      return booking
    },
  }
}
