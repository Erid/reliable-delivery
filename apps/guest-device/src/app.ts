import { Hono, type Context } from "hono"
import { z } from "zod"
import { confirmationMessageSchema, type Acknowledgement } from "@reliable-delivery/shared/api"
import type { Inbox } from "./inbox.ts"

type GuestAppOptions = {
  inbox: Inbox
  sendAck: (acknowledgement: Acknowledgement) => Promise<void>
}

const modeSchema = z.object({ mode: z.enum(["online", "offline", "lose-ack"]) })

/** Simulates the guest's device, including the ways in which it can fail. */
export function createGuestApp({ inbox, sendAck }: GuestAppOptions) {
  const app = new Hono()
  let { mode }: z.infer<typeof modeSchema> = { mode: "online" }

  app.post("/confirmations", async (c) => {
    if (mode === "offline") return c.json({ error: "The device is offline" }, 503)
    const message = confirmationMessageSchema.safeParse(await readJson(c))
    if (!message.success) return c.json({ error: "Not a valid confirmation" }, 400)

    const { guest, confirmationCode, reservationId, ackToken } = message.data
    // Save before acknowledging. The server stops sending after the acknowledgement, so a device
    // that crashed in between would lose the confirmation for good.
    const isNew = await inbox.receive(message.data)
    console.log(
      isNew
        ? `${guest} sees: "Reservation ${reservationId} is confirmed. Your code is ${confirmationCode}."`
        : `${reservationId}: received again, not shown to the guest`,
    )

    if (mode === "lose-ack") {
      console.log(`${reservationId}: acknowledgement lost on purpose`)
    } else {
      // In the background and only once. If it fails, the server sends again and so do we.
      sendAck({ confirmationCode, ackToken }).catch((error: unknown) => {
        const reason = error instanceof Error ? error.message : "unknown error"
        console.error(`${reservationId}: acknowledgement failed: ${reason}`)
      })
    }
    return c.body(null, 202)
  })

  app.get("/confirmations", async (c) => c.json(await inbox.list()))

  app.put("/mode", async (c) => {
    const body = modeSchema.safeParse(await readJson(c))
    if (!body.success) return c.json({ error: "mode is online, offline or lose-ack" }, 400)
    mode = body.data.mode
    console.log(`The device is now in mode ${mode}`)
    return c.json({ mode })
  })

  app.onError((error, c) => {
    console.error(`Request failed: ${error.message}`)
    return c.json({ error: "Something went wrong" }, 500)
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
