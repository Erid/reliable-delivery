import { z } from "zod"
import { bookingSchema, type Booking } from "./booking.ts"
import { openJsonFile } from "@reliable-delivery/shared/json-file"

export type BookingStore = Awaited<ReturnType<typeof openBookingStore>>

type CreateResult =
  | { outcome: "created" }
  | { outcome: "code-taken" }
  | { outcome: "reservation-exists"; booking: Booking }

// By confirmation code, so two bookings can't hold the same one.
const bookingsSchema = z.record(z.string(), bookingSchema)

export async function openBookingStore(path: string) {
  const file = await openJsonFile(path, bookingsSchema, {})

  return {
    /** Saves the booking, unless its code or its reservation is already in use. */
    async create(booking: Booking): Promise<CreateResult> {
      return file.update<CreateResult>((bookings) => {
        const existing = Object.values(bookings).find(
          ({ reservationId }) => reservationId === booking.reservationId,
        )
        if (existing) return { result: { outcome: "reservation-exists", booking: existing } }
        if (bookings[booking.confirmationCode]) return { result: { outcome: "code-taken" } }
        return {
          next: { ...bookings, [booking.confirmationCode]: booking },
          result: { outcome: "created" },
        }
      })
    },

    async findByCode(code: string): Promise<Booking | undefined> {
      const bookings = await file.read()
      return bookings[code]
    },

    async findAll(): Promise<Booking[]> {
      return Object.values(await file.read())
    },

    async findPending(): Promise<Booking[]> {
      const bookings = await file.read()
      return Object.values(bookings).filter(({ deliveredAt }) => deliveredAt === null)
    },

    /**
     * Marks the booking as delivered and answers whether the code and token were right. Repeating a
     * valid acknowledgement succeeds, but keeps the first time and saves nothing.
     */
    async acknowledge(code: string, ackToken: string): Promise<boolean> {
      return file.update((bookings) => {
        const booking = bookings[code]
        if (booking?.ackToken !== ackToken) return { result: false }
        if (booking.deliveredAt !== null) return { result: true }
        const delivered = { ...booking, deliveredAt: new Date().toISOString() }
        return { next: { ...bookings, [code]: delivered }, result: true }
      })
    },
  }
}
