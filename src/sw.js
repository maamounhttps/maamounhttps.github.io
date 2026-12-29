// The service worker: a small program that the browser runs between the site and the network.
// It keeps the site itself on the phone, never the documents: requests to Supabase are ignored.
// vite.config.ts fills in the two values below, then writes this file to /sw.js.
const CACHE = 'daftari-__VERSION__'
const FILES = __FILES__

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll([new Request('/', { cache: 'no-cache' }), ...FILES]))
      .then(() => self.skipWaiting()),
  )
})

// A new version starts: the files of the old one are deleted.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return
  if (event.request.mode === 'navigate' && url.pathname === '/') event.respondWith(openPage(event))
  else if (url.pathname.startsWith('/assets/')) event.respondWith(openAsset(event))
})

/** The page comes from the network first, so a new version always wins. */
async function openPage(event) {
  try {
    const answer = await fetch('/', { cache: 'no-cache', signal: AbortSignal.timeout(8000) })
    if (!answer.ok) throw new Error('Bad answer')
    keep(event, '/', answer.clone())
    return answer
  } catch (error) {
    const saved = await caches.match('/')
    if (saved) return saved
    throw error
  }
}

/** These names change with their content, so a saved copy is always right. */
async function openAsset(event) {
  const saved = await caches.match(event.request)
  if (saved) return saved
  const answer = await fetch(event.request)
  if (answer.ok) keep(event, event.request, answer.clone())
  return answer
}

function keep(event, key, answer) {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.put(key, answer)))
}
