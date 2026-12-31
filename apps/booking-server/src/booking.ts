import { confirmationMessageSchema } from "@reliable-delivery/shared/api"
import { z } from "zod"

/** A stored booking: what the guest's device receives, ackToken included, and what happened to it. */
export const bookingSchema = confirmationMessageSchema.extend({
  createdAt: z.iso.datetime(),
  /** When the guest's device acknowledged the confirmation. Null means it is still to be delivered. */
  deliveredAt: z.iso.datetime().nullable(),
})

export type Booking = z.infer<typeof bookingSchema>
