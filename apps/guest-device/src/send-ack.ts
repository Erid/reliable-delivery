import type { Acknowledgement } from "@reliable-delivery/shared/api"

type AckSenderOptions = {
  serverUrl: string
  fetch?: typeof globalThis.fetch
  timeoutMs?: number
}

/** Returns a function that sends one acknowledgement, and throws if the server didn't take it. */
export function createAckSender({
  serverUrl,
  fetch = globalThis.fetch,
  timeoutMs = 5_000,
}: AckSenderOptions) {
  return async function sendAck(acknowledgement: Acknowledgement): Promise<void> {
    const response = await fetch(`${serverUrl}/acknowledgements`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(acknowledgement),
      signal: AbortSignal.timeout(timeoutMs),
    })
    await response.body?.cancel()
    if (response.status !== 204) throw new Error(`the server answered ${response.status}`)
  }
}
