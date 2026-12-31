import { once } from "node:events"
import { join } from "node:path"
import { serve } from "@hono/node-server"
import { createGuestApp } from "./app.ts"
import { openInbox } from "./inbox.ts"
import { createAckSender } from "./send-ack.ts"

const port = Number(process.env.PORT ?? 4000)
const serverUrl = process.env.SERVER_URL ?? "http://localhost:3000"
const dataDir = process.env.DATA_DIR ?? "data"

const inbox = await openInbox(join(dataDir, "guest-inbox.json"))
const app = createGuestApp({ inbox, sendAck: createAckSender({ serverUrl }) })

await once(serve({ fetch: app.fetch, port }), "listening")
console.log(`Simulated guest device on http://localhost:${port}`)
