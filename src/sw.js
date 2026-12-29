// The service worker: a small program that the browser runs between the site and the network.
// It keeps the site itself on the phone, never the documents: requests to Supabase are ignored.
// The documents of the offline packs are in another place: see src/packs/db.ts.
// vite.config.ts fills in the three values below, then writes this file to /sw.js.
const CACHE = 'daftari-__VERSION__'
const FILES = __FILES__
// The page of the packs and the PDF viewer: about 4 MB, only for people who have packs.
const VIEWER = __VIEWER__
// An empty cache. It exists when this phone has packs. src/packs/viewer.ts uses the same name.
const MARK = 'daftari-has-packs'

self.addEventListener('install', (event) => {
  event.waitUntil(install().then(() => self.skipWaiting()))
})

async function install() {
  // A new version must be able to open the packs offline before it replaces the old one.
  const files = (await caches.has(MARK)) ? [...FILES, ...VIEWER] : FILES
  await save(files)
  await save(['/']) // last: the page is only useful with its files
}

/** Keeps these files. A file that the phone already has is not downloaded again. */
async function save(files) {
  const cache = await caches.open(CACHE)
  await Promise.all(
    files.map(async (file) => {
      if (file !== '/' && (await cache.match(file))) return
      // The names in /assets/ change with their content, so an old copy is right.
      const saved = file.startsWith('/assets/') && (await caches.match(file))
      if (saved) await cache.put(file, saved)
      else await cache.add(new Request(file, { cache: 'no-cache' }))
    }),
  )
}

// A new version starts: the files of the old one are deleted.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(names.filter((n) => n !== CACHE && n !== MARK).map((n) => caches.delete(n))),
      )
      .then(() => self.clients.claim()),
  )
})

// The page is saving a pack: it needs the PDF viewer offline too.
self.addEventListener('message', (event) => {
  if (event.data !== 'keep-viewer') return
  const [port] = event.ports
  event.waitUntil(
    save(VIEWER).then(
      () => port.postMessage(true),
      () => port.postMessage(false),
    ),
  )
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return
  if (event.request.mode === 'navigate' && url.pathname === '/') event.respondWith(openPage())
  else if (/^\/(assets|pdfjs)\//.test(url.pathname)) event.respondWith(openFile(event))
})

/**
 * The page comes from the network first, so a new version always wins.
 * It is not kept here: only a complete installation replaces the saved page,
 * or the phone could have a new page without the files that it needs.
 */
async function openPage() {
  try {
    const answer = await fetch('/', { cache: 'no-cache', signal: AbortSignal.timeout(8000) })
    if (!answer.ok) throw new Error('Bad answer')
    return answer
  } catch (error) {
    const saved = await caches.match('/')
    if (saved) return saved
    throw error
  }
}

/** The saved copy first: these files belong to this version of the site. */
async function openFile(event) {
  const saved = await caches.match(event.request)
  if (saved) return saved
  const answer = await fetch(event.request)
  if (answer.ok) {
    const copy = answer.clone()
    event.waitUntil(caches.open(CACHE).then((cache) => cache.put(event.request, copy)))
  }
  return answer
}
