import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { dirname } from "node:path"
import type { z } from "zod"

export type JsonFile<T> = {
  /** The last saved data. Treat it as read-only; change it through `update`. */
  read(): Promise<T>
  /**
   * Decides and saves in one step. Updates run one at a time, so `change` always sees the result of
   * the previous one. It returns `next` to save new data, or leaves it out to save nothing.
   */
  update<Result>(change: (current: T) => { next?: T; result: Result }): Promise<Result>
}

export async function openJsonFile<T>(
  path: string,
  schema: z.ZodType<T>,
  empty: T,
): Promise<JsonFile<T>> {
  await mkdir(dirname(path), { recursive: true })
  let saved: T = await load(path, schema, empty)
  let lastUpdate: Promise<unknown> = Promise.resolve()

  return {
    async read() {
      return saved
    },
    update(change) {
      const update = lastUpdate.then(async () => {
        const { next, result } = change(saved)
        if (next !== undefined) {
          await replaceFile(path, next)
          // Only now, so that nobody can read data that a failed write would lose.
          saved = next
        }
        return result
      })
      // The caller gets the error. The queue ignores it, or one failed write would block the rest.
      lastUpdate = update.catch(() => {})
      return update
    },
  }
}

async function load<T>(path: string, schema: z.ZodType<T>, empty: T): Promise<T> {
  let text: string
  try {
    text = await readFile(path, "utf8")
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return empty
    throw error
  }
  // Starting empty would overwrite the damaged file, so stop. The message leaves out the original
  // error, because Node quotes the text around a JSON mistake and that can include an ack token.
  const parsed = schema.safeParse(parseJson(text))
  if (!parsed.success) throw new Error(`${path} is damaged. Repair or remove it, then start again.`)
  return parsed.data
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** A crash leaves either the old file or the new one, never half of each. */
async function replaceFile(path: string, data: unknown): Promise<void> {
  const temporaryPath = `${path}.tmp`
  await writeFile(temporaryPath, JSON.stringify(data, null, 2), { flush: true })
  await rename(temporaryPath, path)
}
