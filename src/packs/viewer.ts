/** An empty cache. It only tells the service worker (src/sw.js) that this device has packs. */
const MARK = 'daftari-has-packs'
const MAX_WAIT = 90_000

/**
 * Asks the service worker to keep the PDF viewer, or the packs could not be opened offline.
 * Returns false if it could not be saved.
 */
export async function keepViewer(): Promise<boolean> {
  if (import.meta.env.DEV) return true // there is no service worker during development
  if (!('serviceWorker' in navigator)) return false
  const registration = await navigator.serviceWorker.getRegistration()
  if (!registration) return false

  const saved = (async () => {
    await caches.open(MARK)
    const next = registration.installing ?? registration.waiting
    if (next) await started(next)
    const { active } = await navigator.serviceWorker.ready
    return new Promise<boolean>((resolve) => {
      const { port1, port2 } = new MessageChannel()
      port1.onmessage = (event) => resolve(event.data === true)
      active?.postMessage('keep-viewer', [port2])
    })
  })()
  const late = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), MAX_WAIT))
  return Promise.race([saved, late])
}

/** Waits until a new service worker has replaced the old one, or has failed. */
function started(worker: ServiceWorker): Promise<void> {
  return new Promise((resolve) => {
    const look = () => {
      if (worker.state === 'activated' || worker.state === 'redundant') resolve()
    }
    worker.addEventListener('statechange', look)
    look()
  })
}

export async function forgetViewer(): Promise<void> {
  if ('caches' in window) await caches.delete(MARK)
}
