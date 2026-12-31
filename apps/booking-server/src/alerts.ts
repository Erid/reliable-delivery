import { z } from "zod"
import { bookingSchema, type Booking } from "./booking.ts"
import { openJsonFile } from "@reliable-delivery/shared/json-file"

export type Alerts = Awaited<ReturnType<typeof openAlerts>>
export type Alert = z.infer<typeof alertSchema>

/** What a person needs to find out why a guest hasn't got the confirmation, or to tell them by hand. */
const alertSchema = bookingSchema
  .pick({ reservationId: true, guest: true, confirmationCode: true })
  .extend({
    attempts: z.int().positive(),
    lastProblem: z.string(),
    raisedAt: z.iso.datetime(),
    /** When the guest acknowledged after all. Null means that someone should still look at it. */
    resolvedAt: z.iso.datetime().nullable(),
  })

// By confirmation code, so a booking has one alert at most.
const alertsSchema = z.record(z.string(), alertSchema)

/** Stands in for a real alerting service: a file to review and a line in the log. */
export async function openAlerts(path: string) {
  const file = await openJsonFile(path, alertsSchema, {})

  return {
    /** Raises the booking's alert. Does nothing if it already has one, also after a restart. */
    async raise(booking: Booking, attempts: number, lastProblem: string): Promise<void> {
      const { reservationId, guest, confirmationCode } = booking
      const isNew = await file.update((alerts) => {
        if (alerts[confirmationCode]) return { result: false }
        const raisedAt = new Date().toISOString()
        const alert: Alert = {
          reservationId,
          guest,
          confirmationCode,
          attempts,
          lastProblem,
          raisedAt,
          resolvedAt: null,
        }
        return { next: { ...alerts, [confirmationCode]: alert }, result: true }
      })
      if (!isNew) return
      // A real service would notify someone here.
      console.error(
        `ALERT ${reservationId}: not acknowledged after ${attempts} attempts. Last problem: ${lastProblem}`,
      )
    },

    /** Closes the booking's alert, if it has an open one. */
    async resolve(confirmationCode: string, deliveredAt: string): Promise<void> {
      await file.update((alerts) => {
        const alert = alerts[confirmationCode]
        if (!alert || alert.resolvedAt !== null) return { result: null }
        const resolved = { ...alert, resolvedAt: deliveredAt }
        return { next: { ...alerts, [confirmationCode]: resolved }, result: null }
      })
    },

    async findByCode(confirmationCode: string): Promise<Alert | undefined> {
      const alerts = await file.read()
      return alerts[confirmationCode]
    },

    async findOpen(): Promise<Alert[]> {
      return Object.values(await file.read()).filter(({ resolvedAt }) => resolvedAt === null)
    },
  }
}
