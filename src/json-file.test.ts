import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { expect, test } from "vitest"
import { z } from "zod"
import { temporaryFolder } from "../tests/temporary-folder.ts"
import { openJsonFile } from "./json-file.ts"

const numbers = z.array(z.number())

test("updates made at the same time all survive", async () => {
  const path = join(await temporaryFolder(), "numbers.json")
  const file = await openJsonFile(path, numbers, [])

  const expected = Array.from({ length: 25 }, (_, index) => index)
  await Promise.all(
    expected.map((number) =>
      file.update((current) => ({ next: [...current, number], result: null })),
    ),
  )

  expect(await file.read()).toEqual(expected)
  const reopened = await openJsonFile(path, numbers, [])
  expect(await reopened.read()).toEqual(expected)
})

test("a failed write changes nothing and doesn't block the next update", async () => {
  const folder = join(await temporaryFolder(), "data")
  const file = await openJsonFile(join(folder, "numbers.json"), numbers, [1])

  await rm(folder, { recursive: true })
  await expect(file.update(() => ({ next: [1, 2], result: null }))).rejects.toThrow("ENOENT")
  expect(await file.read()).toEqual([1])

  await mkdir(folder)
  await file.update((current) => ({ next: [...current, 3], result: null }))
  expect(await file.read()).toEqual([1, 3])
})

test("data can't be read before it is saved", async () => {
  const path = join(await temporaryFolder(), "numbers.json")
  const file = await openJsonFile(path, numbers, [])

  const update = file.update(() => ({ next: [1], result: null }))
  expect(await file.read()).toEqual([])
  await update
  expect(await file.read()).toEqual([1])
})

test("an update without new data doesn't write", async () => {
  const path = join(await temporaryFolder(), "numbers.json")
  const file = await openJsonFile(path, numbers, [7])

  expect(await file.update(([first]) => ({ result: first }))).toBe(7)
  await expect(stat(path)).rejects.toThrow("ENOENT")
})

test("saving leaves only the finished file", async () => {
  const folder = await temporaryFolder()
  const file = await openJsonFile(join(folder, "numbers.json"), numbers, [])

  await file.update(() => ({ next: [1], result: null }))

  expect(await readdir(folder)).toEqual(["numbers.json"])
})

test.each([
  ["invalid JSON", '{"ackToken":SECRET}'],
  ["an unexpected shape", '{"ackToken":"SECRET"}'],
])("a file with %s is refused, kept and not quoted", async (_, content) => {
  const path = join(await temporaryFolder(), "numbers.json")
  await writeFile(path, content)

  const error = await openJsonFile(path, numbers, []).catch((error: unknown) => error)

  expect(error).toBeInstanceOf(Error)
  expect((error as Error).message).toContain("is damaged")
  expect((error as Error).stack).not.toContain("SECRET")
  expect((error as Error).cause).toBeUndefined()
  expect(await readFile(path, "utf8")).toBe(content)
})
