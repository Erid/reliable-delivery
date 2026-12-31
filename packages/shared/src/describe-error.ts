/**
 * A short reason for the log. Adds the cause's code, because `fetch` only says "fetch failed" and
 * keeps the useful part, such as ECONNREFUSED, in the cause. Leaves out everything else, since a
 * whole error could contain private data.
 */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return "unknown error"
  const { cause } = error
  const code = cause instanceof Error && "code" in cause ? cause.code : undefined
  return typeof code === "string" ? `${error.message} (${code})` : error.message
}
