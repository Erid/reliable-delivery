import { once } from "node:events"
import { createServer, type AddressInfo } from "node:net"
import { expect, test } from "vitest"
import { describeError } from "./describe-error.ts"

test("a failed connection says why", async () => {
  // A port that was free a moment ago, so nothing listens on it.
  const server = createServer().listen(0)
  await once(server, "listening")
  const { port } = server.address() as AddressInfo
  await once(server.close(), "close")

  const error = await fetch(`http://localhost:${port}`).catch((error: unknown) => error)
  expect(describeError(error)).toBe("fetch failed (ECONNREFUSED)")
})

test("other errors keep their message, without the text of their cause", () => {
  expect(describeError(new Error("disk full"))).toBe("disk full")
  expect(describeError(new Error("failed", { cause: new Error("SECRET") }))).toBe("failed")
  expect(describeError("SECRET")).toBe("unknown error")
})
