// Shows the hardest case with real processes: the guest has the confirmation, the server doesn't
// know, and both are killed. Fails if the guest doesn't end up with exactly one confirmation.
import { spawn, type ChildProcess } from "node:child_process"
import { once } from "node:events"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createInterface } from "node:readline"
import { setTimeout as sleep } from "node:timers/promises"

type InboxEntry = { confirmationCode: string; reservationId: string; receivedAt: string }

// Not the default ports, so the demo works while `pnpm start` and `pnpm guest` are running.
const SERVER_PORT = 3210
const GUEST_PORT = 4210
const serverUrl = `http://localhost:${SERVER_PORT}`
const guestUrl = `http://localhost:${GUEST_PORT}`

const dataDir = await mkdtemp(join(tmpdir(), "reliable-delivery-demo-"))
let running: ChildProcess[] = []

try {
  await runDemo()
} finally {
  await killBoth()
  await rm(dataDir, { recursive: true, force: true })
}

async function runDemo() {
  step("Start the booking server and the guest's device")
  await startBoth()

  step("The guest goes offline, and a booking is made")
  await setMode("offline")
  const response = await fetch(`${serverUrl}/bookings`, {
    method: "POST",
    body: JSON.stringify({ reservationId: "R123", guest: "ana@example.com" }),
  })
  console.log(`POST /bookings answers ${response.status} ${await response.text()}`)
  await sleep(1_500)

  step("The guest comes back, but the acknowledgements get lost")
  await setMode("lose-ack")
  const received = await waitFor("the confirmation to arrive", async () => (await inbox())[0])
  check("The guest has the confirmation", true)
  check("The server still thinks it is pending", (await deliveredAt(received)) === null)

  step("Kill both processes with SIGKILL, and start them again")
  await killBoth()
  await startBoth()
  await waitFor("the acknowledgement", () => deliveredAt(received))
  check("The server knows that the confirmation was delivered", true)

  const [entry, ...others] = await inbox()
  check("The guest has exactly one confirmation", entry !== undefined && others.length === 0)
  check("It is the original one", entry?.receivedAt === received.receivedAt)
}

async function startBoth() {
  const guestEnv = { PORT: String(GUEST_PORT), SERVER_URL: serverUrl }
  const serverEnv = { PORT: String(SERVER_PORT), GUEST_URL: guestUrl }
  await start("guest ", "apps/guest-device/src/server.ts", guestEnv)
  await start("server", "apps/booking-server/src/server.ts", serverEnv)
}

/** Resolves once the process prints its address, which it does when it accepts requests. */
async function start(name: string, file: string, env: Record<string, string>) {
  const child = spawn(process.execPath, [file], {
    env: { ...process.env, ...env, DATA_DIR: dataDir },
    stdio: ["ignore", "pipe", "pipe"],
  })
  running.push(child)
  await new Promise<void>((resolve, reject) => {
    for (const output of [child.stdout, child.stderr]) {
      createInterface({ input: output }).on("line", (line) => {
        console.log(`  ${name} | ${line}`)
        if (line.includes("http://localhost")) resolve()
      })
    }
    child.once("exit", () => reject(new Error(`${file} stopped before it was ready`)))
  })
}

async function killBoth() {
  const children = running.filter((child) => child.exitCode === null && child.signalCode === null)
  running = []
  await Promise.all(
    children.map((child) => {
      const exited = once(child, "exit")
      child.kill("SIGKILL")
      return exited
    }),
  )
}

async function setMode(mode: "offline" | "lose-ack") {
  await fetch(`${guestUrl}/mode`, { method: "PUT", body: JSON.stringify({ mode }) })
}

async function inbox() {
  return (await (await fetch(`${guestUrl}/confirmations`)).json()) as InboxEntry[]
}

async function deliveredAt({ confirmationCode }: InboxEntry) {
  const response = await fetch(`${serverUrl}/${confirmationCode}`)
  return ((await response.json()) as { deliveredAt: string | null }).deliveredAt
}

async function waitFor<T>(what: string, find: () => Promise<T | null | undefined>): Promise<T> {
  const deadline = Date.now() + 15_000
  while (Date.now() < deadline) {
    const found = await find()
    if (found) return found
    await sleep(100)
  }
  throw new Error(`Gave up waiting for ${what}`)
}

function step(title: string) {
  console.log(`\n== ${title}`)
}

function check(claim: string, holds: boolean) {
  if (!holds) throw new Error(`Not true: ${claim}`)
  console.log(`✔ ${claim}`)
}
