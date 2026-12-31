import { z } from "zod"

/** What a caller sends to create a booking. Unknown fields are refused, not silently dropped. */
export const bookingRequestSchema = z.strictObject({
  reservationId: z.string().trim().min(1).max(100),
  // An email, a phone number or a device id: only the delivery channel needs to understand it.
  guest: z.string().trim().min(1).max(254),
})

/** Guests type codes by hand, so capitals are accepted. */
export const confirmationCodeSchema = z
  .string()
  .toLowerCase()
  .regex(/^[a-z0-9]{5}$/)

export const bookingSchema = z.object({
  ...bookingRequestSchema.shape,
  confirmationCode: confirmationCodeSchema,
  createdAt: z.iso.datetime(),
  /** When the guest's device acknowledged the confirmation. Null means it is still to be delivered. */
  deliveredAt: z.iso.datetime().nullable(),
  /** Proves that an acknowledgement comes from the device. Never return or log it. */
  ackToken: z.uuid(),
})

/** What the server sends to the guest's device. */
export const confirmationMessageSchema = bookingSchema.pick({
  guest: true,
  confirmationCode: true,
  reservationId: true,
  ackToken: true,
})

/** What the guest's device sends back once it has saved the confirmation. */
export const acknowledgementSchema = bookingSchema.pick({ confirmationCode: true, ackToken: true })

export type BookingRequest = z.infer<typeof bookingRequestSchema>
export type Booking = z.infer<typeof bookingSchema>
export type ConfirmationMessage = z.infer<typeof confirmationMessageSchema>
export type Acknowledgement = z.infer<typeof acknowledgementSchema>
