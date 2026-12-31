import { once } from "node:events"
import { join } from "node:path"
import { serve } from "@hono/node-server"
import { createApp } from "./app.ts"
import { openBookingStore } from "./booking-store.ts"
import { createDelivery } from "./delivery.ts"
import { createGuestChannel } from "./guest-channel.ts"

const port = Number(process.env.PORT ?? 3000)
const guestUrl = process.env.GUEST_URL ?? "http://localhost:4000"
const dataDir = process.env.DATA_DIR ?? "data"

const store = await openBookingStore(join(dataDir, "bookings.json"))
const delivery = createDelivery({ store, send: createGuestChannel({ guestUrl }) })
const app = createApp({ store, startDelivery: delivery.start })

// Listen first: a second server on the same port then fails here, before it sends anything.
await once(serve({ fetch: app.fetch, port }), "listening")
const pending = await store.findPending()
console.log(`Booking server on http://localhost:${port}, ${pending.length} pending to deliver`)
pending.forEach(delivery.start)
