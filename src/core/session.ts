
export interface SessionSnapshot {
  savedAt: number
  fileName: string | null
  docKey: string | null
  kind: 'html' | 'astro'
  source: string
  assets: [string, File][]
  assetRoots: string[]
  docs: string[]
  fileHandle: FileSystemFileHandle | null
  dirHandle: FileSystemDirectoryHandle | null
  viewport: 'fit' | number
  viewMode: 'split' | 'code' | 'preview'
  history: { source: string; label: string }[]
  histIndex: number
  dirty?: boolean
}

const DB_NAME = 'vised'
const STORE = 'session'
const KEY = 'current'

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const close = () => { try { db.close() } catch {} }
        const fail = (err: unknown) => { close(); reject(err ?? new Error('IndexedDB error')) }
        try {
          const t = db.transaction(STORE, mode)
          const req = run(t.objectStore(STORE))
          if (mode === 'readonly') {
            req.onsuccess = () => { close(); resolve(req.result) }
          } else {
            t.oncomplete = () => { close(); resolve(req.result) }
          }
          req.onerror = () => fail(req.error)
          t.onerror = () => fail(t.error)
          t.onabort = () => fail(t.error)
        } catch (err) {
          fail(err)
        }
      }),
  )
}

export async function saveSession(snapshot: SessionSnapshot): Promise<void> {
  try {
    await tx('readwrite', (store) => store.put(snapshot, KEY) as unknown as IDBRequest<undefined>)
  } catch {
  }
}

export async function loadSession(): Promise<SessionSnapshot | null> {
  try {
    const snap = await tx<SessionSnapshot | undefined>('readonly', (store) => store.get(KEY) as IDBRequest<SessionSnapshot | undefined>)
    return snap ?? null
  } catch {
    return null
  }
}

export async function clearSession(): Promise<void> {
  try {
    await tx('readwrite', (store) => store.delete(KEY) as unknown as IDBRequest<undefined>)
  } catch {
  }
}
