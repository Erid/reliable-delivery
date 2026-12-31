import { readFile, rm } from "node:fs/promises"
import { join } from "node:path"
import { beforeEach, expect, test, vi } from "vitest"
import type { Acknowledgement, ConfirmationMessage } from "@reliable-delivery/shared/api"
import { temporaryFolder } from "@reliable-delivery/shared/testing"
import { createGuestApp } from "./app.ts"
import { openInbox } from "./inbox.ts"

const message: ConfirmationMessage = {
  guest: "ana@example.com",
  confirmationCode: "a2b34",
  reservationId: "R123",
  ackToken: "7d8a1f0e-4c55-4c1b-9d0f-3a1b2c4d5e6f",
}

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {})
  vi.spyOn(console, "error").mockImplementation(() => {})
  return () => vi.restoreAllMocks()
})

test("the confirmation is on disk before it is acknowledged", async () => {
  const { path, sendAck, receive } = await setUp()
  let savedAtAck = ""
  sendAck.mockImplementation(async () => {
    savedAtAck = await readFile(path, "utf8")
  })

  expect((await receive()).status).toBe(202)

  await vi.waitFor(() => expect(savedAtAck).toContain("a2b34"))
  expect(sendAck).toHaveBeenCalledWith({ confirmationCode: "a2b34", ackToken: message.ackToken })
})

test("a confirmation that can't be saved is neither shown nor acknowledged", async () => {
  const { folder, inbox, sendAck, receive } = await setUp()
  await rm(folder, { recursive: true })

  expect((await receive()).status).toBe(500)

  expect(sendAck).not.toHaveBeenCalled()
  expect(console.log).not.toHaveBeenCalled()
  expect(await inbox.list()).toEqual([])
})

test("the same confirmation arriving twice at once is shown once and acknowledged twice", async () => {
  const { inbox, sendAck, receive } = await setUp()

  await Promise.all([receive(), receive()])

  expect(await inbox.list()).toHaveLength(1)
  const shown = vi.mocked(console.log).mock.calls.filter(([line]) => line.includes("sees"))
  expect(shown).toHaveLength(1)
  expect(sendAck).toHaveBeenCalledTimes(2)
})

test("the inbox shows and stores the confirmation without its ack token", async () => {
  const { app, path, receive } = await setUp()
  await receive()

  const response = await app.request("/confirmations")

  const { ackToken, ...visible } = message
  expect(await response.json()).toEqual([
    { ...visible, receivedAt: expect.any(String), repeatsIgnored: 0 },
  ])
  expect(await readFile(path, "utf8")).not.toContain(ackToken)
})

test("the inbox counts the repeats that the guest didn't see", async () => {
  const { app, receive } = await setUp()
  await receive()
  await receive()
  await receive()

  const response = await app.request("/confirmations")

  expect(await response.json()).toMatchObject([{ confirmationCode: "a2b34", repeatsIgnored: 2 }])
})

test("the mode can be changed and read", async () => {
  const { app } = await setUp()
  expect(await (await app.request("/mode")).json()).toEqual({ mode: "online" })

  await app.request("/mode", { method: "PUT", body: '{"mode":"lose-ack"}' })

  expect(await (await app.request("/mode")).json()).toEqual({ mode: "lose-ack" })
})

test("an unknown mode is refused", async () => {
  const { app } = await setUp()
  const response = await app.request("/mode", { method: "PUT", body: '{"mode":"asleep"}' })
  expect(response.status).toBe(400)
})

async function setUp() {
  const folder = await temporaryFolder()
  const path = join(folder, "guest-inbox.json")
  const inbox = await openInbox(path)
  const sendAck = vi.fn<(ack: Acknowledgement) => Promise<void>>().mockResolvedValue()
  const app = createGuestApp({ inbox, sendAck })
  const receive = async () =>
    app.request("/confirmations", { method: "POST", body: JSON.stringify(message) })
  return { app, folder, inbox, path, receive, sendAck }
}
