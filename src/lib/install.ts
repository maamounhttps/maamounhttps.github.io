import { useSyncExternalStore } from 'react'

/** Chrome on Android sends this event when the site can be installed. */
interface InstallEvent extends Event {
  prompt: () => Promise<unknown>
}

let installEvent: InstallEvent | null = null
const listeners = new Set<() => void>()

function setInstallEvent(event: InstallEvent | null) {
  installEvent = event
  listeners.forEach((listener) => listener())
}

/** Called once at the start: the event can arrive before the page is drawn. */
export function prepareInstall(): void {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault() // we show our own button instead
    setInstallEvent(event as InstallEvent)
  })
  window.addEventListener('appinstalled', () => setInstallEvent(null))

  // Only for the published site: during development it would show old code.
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {}) // the site also works without it
  }
}

/** The function that opens the installation window, or null if the browser does not offer it. */
export function useInstall(): (() => void) | null {
  const event = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => installEvent,
  )
  if (!event) return null
  return () => {
    void event.prompt()
    setInstallEvent(null) // the browser accepts each event only once
  }
}

/** On iPhone and iPad there is no installation window: people must use the Share menu. */
export function needsShareMenu(): boolean {
  const installed = window.matchMedia('(display-mode: standalone)').matches
  // An iPad says that it is a Mac, but a Mac has no touch screen.
  const isApple =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)
  return isApple && !installed
}
