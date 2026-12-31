import type { ConfirmationMessage } from "@reliable-delivery/shared/api"
import type { Booking } from "./booking.ts"

type GuestChannelOptions = {
  guestUrl: string
  fetch?: typeof globalThis.fetch
  timeoutMs?: number
}

/** Returns a function that sends one confirmation, and throws if the device didn't take it. */
export function createGuestChannel({
  guestUrl,
  fetch = globalThis.fetch,
  timeoutMs = 5_000,
}: GuestChannelOptions) {
  return async function send(booking: Booking): Promise<void> {
    const { guest, confirmationCode, reservationId, ackToken } = booking
    const message: ConfirmationMessage = { guest, confirmationCode, reservationId, ackToken }
    const response = await fetch(`${guestUrl}/confirmations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(message),
      // Without a limit, a device that accepts the connection and never answers would end the retries.
      signal: AbortSignal.timeout(timeoutMs),
    })
    await response.body?.cancel()
    if (response.status !== 202) throw new Error(`the guest's device answered ${response.status}`)
  }
}
