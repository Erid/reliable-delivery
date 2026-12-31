import { z } from "zod"
import { confirmationMessageSchema, type ConfirmationMessage } from "@reliable-delivery/shared/api"
import { openJsonFile } from "@reliable-delivery/shared/json-file"

export type Inbox = Awaited<ReturnType<typeof openInbox>>

const inboxEntrySchema = confirmationMessageSchema
  .omit({ ackToken: true })
  .extend({ receivedAt: z.iso.datetime() })

// By confirmation code, which is how the device recognises a confirmation it already has.
const inboxSchema = z.record(z.string(), inboxEntrySchema)

/** What the guest sees. It is saved, so a restarted device still recognises repeats. */
export async function openInbox(path: string) {
  const file = await openJsonFile(path, inboxSchema, {})

  return {
    /** Saves the confirmation and answers whether it is new. A repeat changes nothing. */
    async receive(message: ConfirmationMessage): Promise<boolean> {
      const { guest, confirmationCode, reservationId } = message
      return file.update((entries) => {
        if (entries[confirmationCode]) return { result: false }
        const receivedAt = new Date().toISOString()
        const entry = { guest, confirmationCode, reservationId, receivedAt }
        return { next: { ...entries, [confirmationCode]: entry }, result: true }
      })
    },

    async list() {
      return Object.values(await file.read())
    },
  }
}
