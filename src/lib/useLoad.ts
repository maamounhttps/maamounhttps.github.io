import { useEffect, useState } from 'react'

export type Loaded<T> =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; data: T }

/**
 * Loads data for one argument (for example a subject's slug), and again when it changes.
 * `load` must be defined outside the component, so that it stays the same function.
 */
export function useLoad<T>(load: (arg: string) => Promise<T>, arg: string) {
  const [attempt, setAttempt] = useState(0)
  const key = `${attempt}:${arg}`
  const [last, setLast] = useState<{ key: string; result: Loaded<T> } | null>(null)

  useEffect(() => {
    let active = true
    load(arg).then(
      (data) => {
        if (active) setLast({ key, result: { status: 'ready', data } })
      },
      () => {
        if (active) setLast({ key, result: { status: 'error' } })
      },
    )
    // If the user leaves before the answer arrives, the answer is ignored.
    return () => {
      active = false
    }
  }, [load, arg, key])

  const result: Loaded<T> = last?.key === key ? last.result : { status: 'loading' }
  return { result, reload: () => setAttempt((n) => n + 1) }
}
