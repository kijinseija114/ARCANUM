export type LibraryItem = {
  id: string
  name: string
  title: string
  kind: 'source' | 'graph'
  text: string
  updated: number
}

const store = 'spells'
let database: Promise<IDBDatabase> | undefined
function open() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('arcanum-lab', 1)
    request.onupgradeneeded = () => request.result.createObjectStore(store, { keyPath: 'id' })
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
  })
  return database
}

async function transact<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await open()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(store, mode)
    const request = run(tx.objectStore(store))
    tx.oncomplete = () => resolve(request.result)
    tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('浏览器存储不可用'))
  })
}

export const library = {
  async list(): Promise<LibraryItem[]> {
    const items: LibraryItem[] = await transact('readonly', s => s.getAll())
    return items.sort((a, b) => b.updated - a.updated)
  },
  save: (spell: LibraryItem, sourceBackup?: LibraryItem) => transact('readwrite', s => {
    if (sourceBackup) s.put(sourceBackup)
    return s.put(spell)
  }),
  remove: (id: string) => transact('readwrite', s => s.delete(id)),
}

export function download(text: string, filename: string, mime: string) {
  const url = URL.createObjectURL(new Blob([text], { type: mime + ';charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename.replace(/[^\p{L}\p{N}_.-]/gu, '_')
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
