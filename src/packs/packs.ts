import { useEffect, useSyncExternalStore } from 'react'
import { fetchFile, loadSubjectFiles } from '../library/api'
import { chooseDocuments, missingFrom, totalSize } from './choose'
import * as db from './db'
import { forgetViewer, keepViewer } from './viewer'

export type PackProblem = 'full' | 'network' | 'viewer' | 'missing' | 'storage'

interface State {
  /** Null until the first reading. */
  packs: db.SavedPack[] | null
  /** The pack that is being downloaded. One at a time. */
  downloading: string | null
  problem: { packId: string; kind: PackProblem } | null
}

// Outside React: a download continues when the student opens another page.
let state: State = { packs: null, downloading: null, problem: null }
let stopper: AbortController | null = null
const listeners = new Set<() => void>()

function change(changes: Partial<State>) {
  state = { ...state, ...changes }
  listeners.forEach((listener) => listener())
}

async function refresh(): Promise<db.SavedPack[]> {
  const packs = await db.readPacks()
  change({ packs })
  return packs
}

export function usePacks(): State {
  useEffect(() => {
    refresh().catch(() => change({ packs: [] }))
  }, [])
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => state,
  )
}

function problemOf(error: unknown): PackProblem {
  const name = (error as { name?: string } | null)?.name
  if (name === 'QuotaExceededError') return 'full'
  if (name === 'StorageApiError') return 'missing'
  // The other errors with this type come from the database of the browser.
  return error instanceof DOMException ? 'storage' : 'network'
}

/** Asks the site for the list again. A document that was removed is deleted here too. */
async function updateList(pack: db.Pack): Promise<void> {
  const documents = chooseDocuments(await loadSubjectFiles(pack.id), pack.types, pack.year)
  if (documents.length === 0) await db.deletePack(pack.id)
  else await db.replaceDocuments(pack, documents)
}

/** Downloads only what is missing, one file after the other. So it can stop and continue. */
export async function downloadPack(packId: string): Promise<void> {
  if (state.downloading) return
  const { signal } = (stopper = new AbortController())
  change({ downloading: packId, problem: null })
  let problem: PackProblem | null = null
  try {
    // Asks the browser not to delete the packs when it needs space. It may refuse.
    void navigator.storage?.persist?.().catch(() => {})
    if (!(await keepViewer())) problem = 'viewer'
    else problem = await downloadMissing(packId, signal)
  } catch (error) {
    if (!signal.aborted) problem = problemOf(error)
  }
  await refresh().catch(() => {})
  change({ downloading: null, problem: problem && { packId, kind: problem } })
}

async function downloadMissing(packId: string, signal: AbortSignal): Promise<PackProblem | null> {
  const find = async () => (await refresh()).find((pack) => pack.id === packId)
  const old = await find()
  if (!old) return null
  await updateList(old)
  const pack = await find()
  if (!pack) return null

  const missing = missingFrom(pack)
  const { quota, usage } = (await navigator.storage?.estimate?.()) ?? {}
  if (quota !== undefined && quota - (usage ?? 0) < totalSize(missing)) return 'full'

  let problem: PackProblem | null = null
  for (const doc of missing) {
    signal.throwIfAborted()
    try {
      const file = await fetchFile(doc.file_path, signal)
      if (!(await db.saveFile(packId, doc.file_path, await file.arrayBuffer()))) return null
    } catch (error) {
      // One file that the site refuses must not block the others.
      if (signal.aborted || problemOf(error) !== 'missing') throw error
      problem = 'missing'
    }
    await refresh()
  }
  if (!problem) await db.markComplete(packId)
  return problem
}

export function stopDownload(): void {
  stopper?.abort()
}

/** Saves the choice, then starts. The download continues behind the page. */
export async function createPack(pack: db.Pack): Promise<PackProblem | null> {
  try {
    await db.savePack(pack)
    await refresh()
  } catch (error) {
    return problemOf(error)
  }
  void downloadPack(pack.id)
  return null
}

export async function removePack(packId: string): Promise<void> {
  if (state.downloading === packId) stopDownload()
  await db.deletePack(packId)
  await refresh()
}

/** After signing out: the phone may be shared. */
export async function removeAllPacks(): Promise<void> {
  stopDownload()
  await db.deleteEverything()
  await forgetViewer()
  await refresh()
}

/** At each opening and when the network comes back. Without a network, nothing changes. */
async function syncPacks(userId: string): Promise<void> {
  const packs = await db.readPacks()
  for (const pack of packs) if (pack.user_id !== userId) await db.deletePack(pack.id)
  const mine = packs.filter((pack) => pack.user_id === userId)
  if (mine.length > 0) {
    await refresh()
    if (navigator.onLine) void keepViewer()
    for (const pack of mine) await updateList(pack)
  }
  await refresh()
}

/** userId: null while nobody is signed in, or while the session cannot be checked. */
export function usePackSync(userId: string | null): void {
  useEffect(() => {
    if (!userId) return
    const sync = () => {
      syncPacks(userId).catch(() => {}) // tried again at the next connection
    }
    sync()
    window.addEventListener('online', sync)
    return () => window.removeEventListener('online', sync)
  }, [userId])
}
