import { useEffect, useRef } from 'react'

/**
 * A new page starts at the top, and a screen reader or the Tab key starts there too.
 * The part after "?" is ignored: the filters of a search are not a new page.
 */
export function usePageStart(hash: string): void {
  const path = hash.split('?')[0]
  const previousPath = useRef(path)
  useEffect(() => {
    if (previousPath.current === path) return
    previousPath.current = path
    window.scrollTo(0, 0)
    document.querySelector('main')?.focus()
  }, [path])
}
