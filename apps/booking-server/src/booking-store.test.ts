import { rename } from "node:fs/promises"
import { join } from "node:path"
import { expect, test, vi } from "vitest"
import { temporaryFolder } from "@reliable-delivery/shared/testing"
import type { Booking } from "./booking.ts"
import { openBookingStore } from "./booking-store.ts"

// Keeps the real behaviour and counts the calls. Every save ends in one rename.
vi.mock("node:fs/promises", { spy: true })

const booking: Booking = {
  confirmationCode: "a2b34",
  reservationId: "R123",
  guest: "ana@example.com",
  createdAt: "2026-12-31T10:00:00.000Z",
  deliveredAt: null,
  ackToken: "7d8a1f0e-4c55-4c1b-9d0f-3a1b2c4d5e6f",
}

test("a repeated acknowledgement keeps the first time and saves nothing", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-31T10:00:05.000Z") })
  const store = await openStoreWithBooking()

  expect(await store.acknowledge("a2b34", booking.ackToken)).toBe(true)
  vi.setSystemTime(new Date("2026-12-31T11:00:00.000Z"))
  expect(await store.acknowledge("a2b34", booking.ackToken)).toBe(true)
  vi.useRealTimers()

  const saved = await store.findByCode("a2b34")
  expect(saved?.deliveredAt).toBe("2026-12-31T10:00:05.000Z")
  expect(rename).toHaveBeenCalledTimes(1)
})

test("acknowledgements that arrive together save once", async () => {
  const store = await openStoreWithBooking()

  const answers = await Promise.all(
    Array.from({ length: 5 }, () => store.acknowledge("a2b34", booking.ackToken)),
  )

  expect(answers).toEqual([true, true, true, true, true])
  expect(rename).toHaveBeenCalledTimes(1)
})

test("a wrong code or token changes nothing", async () => {
  const store = await openStoreWithBooking()

  expect(await store.acknowledge("a2b34", "11111111-1111-4111-8111-111111111111")).toBe(false)
  expect(await store.acknowledge("zzzzz", booking.ackToken)).toBe(false)

  expect(await store.findPending()).toEqual([booking])
  expect(rename).not.toHaveBeenCalled()
})

test("a restart keeps bookings and remembers which are pending", async () => {
  const path = join(await temporaryFolder(), "bookings.json")
  const store = await openBookingStore(path)
  const other = { ...booking, confirmationCode: "c5d67", reservationId: "R124" }
  await store.create(booking)
  await store.create(other)
  await store.acknowledge("a2b34", booking.ackToken)

  const reopened = await openBookingStore(path)

  expect((await reopened.findByCode("a2b34"))?.deliveredAt).not.toBeNull()
  expect(await reopened.findPending()).toEqual([other])
})

/** The count of saves starts after the booking is created. */
async function openStoreWithBooking() {
  const store = await openBookingStore(join(await temporaryFolder(), "bookings.json"))
  await store.create(booking)
  vi.mocked(rename).mockClear()
  return store
}
