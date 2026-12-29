import type { DocType, DocumentSummary } from '../library/types'

// Packs live in IndexedDB, the database inside the browser. Nothing here uses the network.

export interface PackDocument extends DocumentSummary {
  version: number
  file_path: string
  file_size: number
}

/** What a student wants to have offline for one subject. There is one pack per subject. */
export interface Pack {
  /** The id of the subject. */
  id: string
  user_id: string
  subject_name: string
  slug: string
  types: DocType[]
  /** Empty: every year. */
  year: string
  /** The last time that every file was here. */
  completed_at: string | null
  documents: PackDocument[]
}

export interface SavedPack extends Pack {
  /** The paths of the files that are on this device. */
  saved: string[]
}

const PACKS = 'packs'
const FILES = 'files'
type FileKey = [packId: string, path: string]

let connection: Promise<IDBDatabase> | null = null

function connect(): Promise<IDBDatabase> {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('daftari-packs', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(PACKS, { keyPath: 'id' })
      request.result.createObjectStore(FILES)
    }
    request.onsuccess = () => {
      request.result.onclose = () => (connection = null)
      resolve(request.result)
    }
    request.onerror = () => reject(request.error ?? new Error('IndexedDB'))
  })
  connection.catch(() => (connection = null)) // the next call tries again
  return connection
}

const answer = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB'))
  })

/** Everything in `work` is saved together, or nothing is. */
async function transaction<T>(
  mode: IDBTransactionMode,
  work: (packs: IDBObjectStore, files: IDBObjectStore) => Promise<T>,
): Promise<T> {
  const tx = (await connect()).transaction([PACKS, FILES], mode)
  const end = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB'))
  })
  // A full disk is announced at the end, so both must succeed.
  const [result] = await Promise.all([work(tx.objectStore(PACKS), tx.objectStore(FILES)), end])
  return result
}

const filesOf = (packId: string) => IDBKeyRange.bound([packId], [packId, []])

export function readPacks(): Promise<SavedPack[]> {
  return transaction('readonly', async (packs, files) => {
    const [all, keys] = await Promise.all([
      answer(packs.getAll() as IDBRequest<Pack[]>),
      answer(files.getAllKeys() as IDBRequest<unknown> as IDBRequest<FileKey[]>),
    ])
    return all
      .map((pack) => ({
        ...pack,
        saved: keys.filter(([packId]) => packId === pack.id).map(([, path]) => path),
      }))
      .sort((a, b) => a.subject_name.localeCompare(b.subject_name))
  })
}

/** Deletes the files that are not in the list any more. */
async function keepOnly(files: IDBObjectStore, packId: string, documents: PackDocument[]) {
  const wanted = new Set(documents.map((doc) => doc.file_path))
  const keys = await answer(
    files.getAllKeys(filesOf(packId)) as IDBRequest<unknown> as IDBRequest<FileKey[]>,
  )
  for (const key of keys) if (!wanted.has(key[1])) files.delete(key)
}

export function savePack(pack: Pack): Promise<void> {
  return transaction('readwrite', async (packs, files) => {
    packs.put(pack)
    await keepOnly(files, pack.id, pack.documents)
  })
}

/** The new list of the site. Ignored if the student changed or deleted the pack meanwhile. */
export function replaceDocuments(asked: Pack, documents: PackDocument[]): Promise<void> {
  return transaction('readwrite', async (packs, files) => {
    const pack = await answer(packs.get(asked.id) as IDBRequest<Pack | undefined>)
    if (!pack || pack.year !== asked.year || pack.types.join() !== asked.types.join()) return
    packs.put({ ...pack, documents })
    await keepOnly(files, pack.id, documents)
  })
}

/**
 * Returns false, and saves nothing, if the pack does not want this file any more.
 * So a download that ends after a sign-out, even in another tab, leaves nothing behind.
 */
export function saveFile(packId: string, path: string, data: ArrayBuffer): Promise<boolean> {
  return transaction('readwrite', async (packs, files) => {
    const pack = await answer(packs.get(packId) as IDBRequest<Pack | undefined>)
    if (!pack?.documents.some((doc) => doc.file_path === path)) return false
    files.put(data, [packId, path])
    return true
  })
}

export function markComplete(packId: string): Promise<void> {
  return transaction('readwrite', async (packs) => {
    const pack = await answer(packs.get(packId) as IDBRequest<Pack | undefined>)
    if (pack) packs.put({ ...pack, completed_at: new Date().toISOString() })
  })
}

export interface OpenedDocument {
  doc: PackDocument
  file: Blob
}

/** The argument is "{pack id}/{document id}". Null if the file is not on this device. */
export function openDocument(address: string): Promise<OpenedDocument | null> {
  const [packId = '', documentId] = address.split('/')
  return transaction('readonly', async (packs, files) => {
    const pack = await answer(packs.get(packId) as IDBRequest<Pack | undefined>)
    const doc = pack?.documents.find((item) => item.id === documentId)
    if (!doc) return null
    const data = await answer(
      files.get([packId, doc.file_path]) as IDBRequest<ArrayBuffer | undefined>,
    )
    return data ? { doc, file: new Blob([data], { type: 'application/pdf' }) } : null
  })
}

export function deletePack(packId: string): Promise<void> {
  return transaction('readwrite', (packs, files) => {
    packs.delete(packId)
    files.delete(filesOf(packId))
    return Promise.resolve()
  })
}

export function deleteEverything(): Promise<void> {
  return transaction('readwrite', (packs, files) => {
    packs.clear()
    files.clear()
    return Promise.resolve()
  })
}
