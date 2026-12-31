// The messages that the apps exchange over HTTP.
import { z } from "zod"

// A line break in an id could fake a line in the log, and other control characters can change what
// a terminal shows.
const singleLine = z
  .string()
  .trim()
  .min(1)
  .regex(/^\P{Cc}*$/u, "Control characters are not allowed")

/** What a caller sends to create a booking. Unknown fields are refused, not silently dropped. */
export const bookingRequestSchema = z.strictObject({
  reservationId: singleLine.max(100),
  // An email, a phone number or a device id: only the delivery channel needs to understand it.
  guest: singleLine.max(254),
})

/** Guests type codes by hand, so capitals are accepted. */
export const confirmationCodeSchema = z
  .string()
  .toLowerCase()
  .regex(/^[a-z0-9]{5}$/)

/** What the guest's device sends back once it has saved the confirmation. */
export const acknowledgementSchema = z.object({
  confirmationCode: confirmationCodeSchema,
  /** Proves that the acknowledgement comes from the device. Never return or log it. */
  ackToken: z.uuid(),
})

/** What the server sends to the guest's device. */
export const confirmationMessageSchema = z.object({
  ...bookingRequestSchema.shape,
  ...acknowledgementSchema.shape,
})

export type BookingRequest = z.infer<typeof bookingRequestSchema>
export type Acknowledgement = z.infer<typeof acknowledgementSchema>
export type ConfirmationMessage = z.infer<typeof confirmationMessageSchema>

/** Ways in which the simulated device behaves. `lose-ack` receives, but its answer gets lost. */
export const deviceModeSchema = z.enum(["online", "offline", "lose-ack"])
export type DeviceMode = z.infer<typeof deviceModeSchema>

// Responses. Nobody validates them, so they are plain types.

/** Where a delivery stands. It lives in memory, so it starts again when the server restarts. */
export type DeliveryProgress = {
  attempts: number
  lastProblem: string | null
  nextAttemptAt: string | null
}

/** One line of the list of bookings. Leaves out the guest's contact and the code. */
export type BookingSummary = {
  reservationId: string
  status: "pending" | "delivered"
  createdAt: string
  deliveredAt: string | null
  progress: DeliveryProgress | null
  alert: {
    attempts: number
    lastProblem: string
    raisedAt: string
    resolvedAt: string | null
  } | null
}

/** What someone who knows the code can see. */
export type BookingDetails = BookingRequest & {
  confirmationCode: string
  createdAt: string
  deliveredAt: string | null
}

/** One message in the guest's inbox. */
export type InboxEntry = BookingRequest & {
  confirmationCode: string
  receivedAt: string
  /** How often the same confirmation came again and wasn't shown, since the device started. */
  repeatsIgnored: number
}
