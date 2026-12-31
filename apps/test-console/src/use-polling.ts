import { useCallback, useEffect, useState } from "react"

const INTERVAL_MS = 1_000

/** Loads now and then every second. `load` must be the same function on every render. */
export function usePolling<T>(load: () => Promise<T>) {
  const [state, setState] = useState<{ data?: T; unreachable: boolean }>({ unreachable: false })

  const refresh = useCallback(async () => {
    try {
      setState({ data: await load(), unreachable: false })
    } catch {
      setState({ unreachable: true })
    }
  }, [load])

  useEffect(() => {
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    async function repeat() {
      await refresh()
      if (!stopped) timer = setTimeout(repeat, INTERVAL_MS)
    }
    void repeat()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [refresh])

  return { ...state, refresh }
}
