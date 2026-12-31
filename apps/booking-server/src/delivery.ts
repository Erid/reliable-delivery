import { setTimeout as sleep } from "node:timers/promises"
import type { DeliveryProgress } from "@reliable-delivery/shared/api"
import type { Alerts } from "./alerts.ts"
import type { Booking } from "./booking.ts"
import type { BookingStore } from "./booking-store.ts"

type DeliveryOptions = {
  store: BookingStore
  alerts: Alerts
  /** Sends the confirmation once. Success only means it was sent, not that the guest has it. */
  send: (booking: Booking) => Promise<void>
  firstRetryMs?: number
  maxRetryMs?: number
  /** After this many attempts without an acknowledgement, someone is alerted. Sending continues. */
  attemptsBeforeAlert?: number
}

export type Delivery = ReturnType<typeof createDelivery>

type BookingReference = Pick<Booking, "confirmationCode" | "reservationId">

export function createDelivery({
  store,
  alerts,
  send,
  firstRetryMs = 1_000,
  maxRetryMs = 30_000,
  attemptsBeforeAlert = 5,
}: DeliveryOptions) {
  // The running deliveries by confirmation code, and how far each one is.
  const running = new Map<string, DeliveryProgress>()
  const stopping = new AbortController()

  return {
    /** Delivers in the background. Does nothing if this booking is already being delivered. */
    start(booking: BookingReference): void {
      const { confirmationCode, reservationId } = booking
      // Nothing is awaited between these two lines, so two calls can't both pass the check.
      if (running.has(confirmationCode)) return
      running.set(confirmationCode, { attempts: 0, lastProblem: null, nextAttemptAt: null })

      deliver(booking)
        .catch((error: unknown) => {
          console.error(`${reservationId}: delivery stopped unexpectedly: ${reason(error)}`)
        })
        .finally(() => running.delete(confirmationCode))
    },

    progress(confirmationCode: string): DeliveryProgress | undefined {
      return running.get(confirmationCode)
    },

    /** Ends every loop. Pending bookings stay saved, and the next start of the server resumes them. */
    stop(): void {
      stopping.abort()
    },
  }

  /** Sends until the acknowledgement, which arrives separately, has marked the booking delivered. */
  async function deliver({ confirmationCode, reservationId }: BookingReference): Promise<void> {
    let lastProblem = "none"
    for (let attempt = 1; !stopping.signal.aborted; attempt++) {
      try {
        const booking = await store.findByCode(confirmationCode)
        if (!booking) throw new Error("the booking is missing")
        if (booking.deliveredAt !== null) {
          await alerts.resolve(confirmationCode, booking.deliveredAt)
          console.log(`${reservationId}: delivered`)
          return
        }
        if (attempt > attemptsBeforeAlert) await raiseAlert(booking, attempt - 1, lastProblem)
        await send(booking)
        lastProblem = "sent, but not acknowledged"
        console.log(`${reservationId}: attempt ${attempt} sent, waiting for the acknowledgement`)
      } catch (error) {
        // Whatever went wrong, the guest still needs the confirmation, so carry on.
        lastProblem = reason(error)
        console.error(`${reservationId}: attempt ${attempt} failed: ${lastProblem}`)
      }
      const delay = retryDelay(attempt, firstRetryMs, maxRetryMs)
      const nextAttemptAt = new Date(Date.now() + delay).toISOString()
      running.set(confirmationCode, { attempts: attempt, lastProblem, nextAttemptAt })
      // Stopping interrupts the wait with an error; the loop condition then ends the loop.
      await sleep(delay, undefined, { signal: stopping.signal }).catch(() => {})
    }
  }

  /** Never throws: trouble with the alert must not keep the confirmation from being sent. */
  async function raiseAlert(booking: Booking, attempts: number, problem: string): Promise<void> {
    try {
      await alerts.raise(booking, attempts, problem)
    } catch (error) {
      // The next attempt raises it again.
      console.error(`${booking.reservationId}: the alert wasn't saved: ${reason(error)}`)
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
