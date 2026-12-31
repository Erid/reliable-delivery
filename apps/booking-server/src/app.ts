import {
  acknowledgementSchema,
  bookingRequestSchema,
  confirmationCodeSchema,
} from "@reliable-delivery/shared/api"
import { Hono, type Context } from "hono"
import type { z } from "zod"
import type { Booking } from "./booking.ts"
import type { BookingStore } from "./booking-store.ts"
import { createBooking } from "./create-booking.ts"

type AppOptions = {
  store: BookingStore
  /** Starts delivering in the background and returns at once. */
  startDelivery: (booking: Booking) => void
}

export function createApp({ store, startDelivery }: AppOptions) {
  const app = new Hono()

  app.post("/bookings", async (c) => {
    const body = await readJson(c)
    if (body === undefined) return c.json({ error: "The body must be valid JSON" }, 400)
    const request = bookingRequestSchema.safeParse(body)
    if (!request.success) return c.json({ error: describeIssues(request.error) }, 400)

    const { outcome, booking } = await createBooking(store, request.data)
    if (outcome === "conflict") {
      return c.json({ error: "This reservation is already booked for another guest" }, 409)
    }
    if (outcome === "created") startDelivery(booking)
    return c.json(toBookingStatus(booking), outcome === "created" ? 201 : 200)
  })

  app.post("/acknowledgements", async (c) => {
    const acknowledgement = acknowledgementSchema.safeParse(await readJson(c))
    if (!acknowledgement.success) {
      return c.json({ error: "Send a confirmationCode and its ackToken" }, 400)
    }

    const { confirmationCode, ackToken } = acknowledgement.data
    const accepted = await store.acknowledge(confirmationCode, ackToken)
    // The same answer for a wrong code and a wrong token, so it doesn't reveal which codes exist.
    if (!accepted) return c.json({ error: "Unknown confirmation" }, 404)
    return c.body(null, 204)
  })

  app.get("/:code", async (c) => {
    const code = confirmationCodeSchema.safeParse(c.req.param("code"))
    const booking = code.success ? await store.findByCode(code.data) : undefined
    if (!booking) return c.json({ error: "No booking has this confirmation code" }, 404)
    return c.json(toBookingDetails(booking))
  })

  app.notFound((c) => c.json({ error: "Not found" }, 404))

  app.onError((error, c) => {
    console.error(`Request failed: ${error.message}`)
    return c.json({ error: "Something went wrong. Try again." }, 500)
  })

  return app
}

async function readJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json()
  } catch {
    return undefined
  }
}

function describeIssues(error: z.ZodError): string {
  return error.issues
    .map(({ path, message }) => (path.length > 0 ? `${path.join(".")}: ${message}` : message))
    .join("; ")
}

// Both responses name their fields one by one, so ackToken can't slip in with the rest.

/** For the caller of POST. Leaves out the code, which only the guest should receive. */
function toBookingStatus({ reservationId, deliveredAt }: Booking) {
  return { reservationId, status: deliveredAt === null ? "pending" : "delivered" }
}

function toBookingDetails(booking: Booking) {
  const { confirmationCode, reservationId, guest, createdAt, deliveredAt } = booking
  return { confirmationCode, reservationId, guest, createdAt, deliveredAt }
}
