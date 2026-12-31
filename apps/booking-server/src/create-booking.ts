import { randomInt, randomUUID } from "node:crypto"
import type { BookingRequest } from "@reliable-delivery/shared/api"
import type { Booking } from "./booking.ts"
import type { BookingStore } from "./booking-store.ts"

// Without 0, o, 1, l and i, which are easy to confuse when a guest reads a code aloud.
const CODE_CHARACTERS = "23456789abcdefghjkmnpqrstuvwxyz"
const CODE_LENGTH = 5
const MAX_CODE_ATTEMPTS = 10

type CreateBookingResult = {
  /** `conflict` means that the reservation already belongs to another guest. */
  outcome: "created" | "already-booked" | "conflict"
  booking: Booking
}

/** Creates one booking per reservation, however often or at the same time it is requested. */
export async function createBooking(
  store: BookingStore,
  request: BookingRequest,
  generateCode: () => string = generateConfirmationCode,
): Promise<CreateBookingResult> {
  for (let attempt = 1; attempt <= MAX_CODE_ATTEMPTS; attempt++) {
    const booking: Booking = {
      ...request,
      confirmationCode: generateCode(),
      createdAt: new Date().toISOString(),
      deliveredAt: null,
      ackToken: randomUUID(),
    }
    const result = await store.create(booking)
    if (result.outcome === "created") return { outcome: "created", booking }
    if (result.outcome === "reservation-exists") {
      const sameGuest = result.booking.guest === request.guest
      return { outcome: sameGuest ? "already-booked" : "conflict", booking: result.booking }
    }
  }
  throw new Error(`No free confirmation code after ${MAX_CODE_ATTEMPTS} attempts`)
}

export function generateConfirmationCode(): string {
  return Array.from(
    { length: CODE_LENGTH },
    () => CODE_CHARACTERS[randomInt(CODE_CHARACTERS.length)],
  ).join("")
}
