import { join } from "node:path"
import { expect, test, vi } from "vitest"
import { temporaryFolder } from "@reliable-delivery/shared/testing"
import { openBookingStore } from "./booking-store.ts"
import { createBooking, generateConfirmationCode } from "./create-booking.ts"

const ana = { reservationId: "R123", guest: "ana@example.com" }
const luis = { reservationId: "R124", guest: "luis@example.com" }

test("a code has five characters and none that are easy to confuse", () => {
  for (let index = 0; index < 1000; index++) {
    expect(generateConfirmationCode()).toMatch(/^[2-9a-hjkmnp-z]{5}$/)
  }
})

test("two bookings that get the same code at the same time end up with different ones", async () => {
  const store = await openStore()
  const generateCode = vi
    .fn<() => string>()
    .mockReturnValueOnce("aaaaa")
    .mockReturnValueOnce("aaaaa")
    .mockReturnValueOnce("bbbbb")

  const [first, second] = await Promise.all([
    createBooking(store, ana, generateCode),
    createBooking(store, luis, generateCode),
  ])

  expect(first.booking.confirmationCode).toBe("aaaaa")
  expect(second.booking.confirmationCode).toBe("bbbbb")
  expect((await store.findByCode("aaaaa"))?.reservationId).toBe("R123")
  expect((await store.findByCode("bbbbb"))?.reservationId).toBe("R124")
})

test("the same reservation requested twice at once is booked once", async () => {
  const store = await openStore()

  const [first, second] = await Promise.all([createBooking(store, ana), createBooking(store, ana)])

  expect(first.outcome).toBe("created")
  expect(second).toEqual({ outcome: "already-booked", booking: first.booking })
  expect(await store.findPending()).toHaveLength(1)
})

test("a reservation can't move to another guest", async () => {
  const store = await openStore()
  await createBooking(store, ana)

  const { outcome } = await createBooking(store, { ...ana, guest: "luis@example.com" })

  expect(outcome).toBe("conflict")
  expect(await store.findPending()).toMatchObject([ana])
})

test("it stops after ten taken codes instead of trying forever", async () => {
  const store = await openStore()
  const generateCode = vi.fn(() => "aaaaa")
  await createBooking(store, ana, generateCode)
  generateCode.mockClear()

  await expect(createBooking(store, luis, generateCode)).rejects.toThrow("No free confirmation")
  expect(generateCode).toHaveBeenCalledTimes(10)
})

async function openStore() {
  return openBookingStore(join(await temporaryFolder(), "bookings.json"))
}
