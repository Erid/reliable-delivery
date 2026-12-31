import { setTimeout as sleep } from "node:timers/promises"
import type { Booking } from "./booking.ts"
import type { BookingStore } from "./booking-store.ts"

type DeliveryOptions = {
  store: BookingStore
  /** Sends the confirmation once. Success only means it was sent, not that the guest has it. */
  send: (booking: Booking) => Promise<void>
  firstRetryMs?: number
  maxRetryMs?: number
}

export function createDelivery({
  store,
  send,
  firstRetryMs = 1_000,
  maxRetryMs = 30_000,
}: DeliveryOptions) {
  const running = new Set<string>()
  const stopping = new AbortController()

  return {
    /** Delivers in the background. Does nothing if this booking is already being delivered. */
    start(booking: Booking): void {
      const { confirmationCode, reservationId } = booking
      // Nothing is awaited between these two lines, so two calls can't both pass the check.
      if (running.has(confirmationCode)) return
      running.add(confirmationCode)

      deliver(booking)
        .catch((error: unknown) => {
          console.error(`${reservationId}: delivery stopped unexpectedly: ${reason(error)}`)
        })
        .finally(() => running.delete(confirmationCode))
    },

    /** Ends every loop. Pending bookings stay saved, and the next start of the server resumes them. */
    stop(): void {
      stopping.abort()
    },
  }

  /** Sends until the acknowledgement, which arrives separately, has marked the booking delivered. */
  async function deliver({ confirmationCode, reservationId }: Booking): Promise<void> {
    for (let attempt = 1; !stopping.signal.aborted; attempt++) {
      try {
        const booking = await store.findByCode(confirmationCode)
        if (!booking) throw new Error("the booking is missing")
        if (booking.deliveredAt !== null) {
          console.log(`${reservationId}: delivered`)
          return
        }
        await send(booking)
        console.log(`${reservationId}: attempt ${attempt} sent, waiting for the acknowledgement`)
      } catch (error) {
        // Whatever went wrong, the guest still needs the confirmation, so carry on.
        console.error(`${reservationId}: attempt ${attempt} failed: ${reason(error)}`)
      }
      const delay = retryDelay(attempt, firstRetryMs, maxRetryMs)
      // Stopping interrupts the wait with an error; the loop condition then ends the loop.
      await sleep(delay, undefined, { signal: stopping.signal }).catch(() => {})
    }
  }
}

/** Doubles after each attempt, up to the maximum. */
export function retryDelay(attempt: number, firstRetryMs: number, maxRetryMs: number): number {
  return Math.min(firstRetryMs * 2 ** (attempt - 1), maxRetryMs)
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : "unknown error"
}
