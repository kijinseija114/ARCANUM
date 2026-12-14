import type { AttemptSummary, CommissionOutcome } from '../field/commissionRun'
import { isGlimmer } from '../field/objectives/glimmer'
import { checkedSnapshot, sameWork, type WorkReference, type WorkSnapshot } from '../field/workReference'

export type SavedAttempt = AttemptSummary & { readonly savedAt: number }
type Entry = AttemptSummary & { readonly savedAt?: number }
const revisions = 'revisions', attempts = 'attempts'
const key = (ref: WorkReference) => [ref.kind, ref.workId, ref.revision, Number(ref.temporary)]

// IndexedDB clones objects without preserving freezes. Keep the reference
// immutable for callers, even after a reload or a read from an older store.
function savedEntry(item: Entry): SavedAttempt | undefined {
  if (!item?.savedAt || !Number.isFinite(item.savedAt) || !isGlimmer(item.destination) ||
    typeof item.attemptId !== 'string' || !Number.isSafeInteger(item.firstMana) || !Number.isSafeInteger(item.longest) ||
    !Array.isArray(item.castIds) || item.castIds.length !== 2 || !item.castIds.every(Number.isSafeInteger) ||
    !Array.isArray(item.refs) || item.refs.length !== 2) return
  const read = (ref?: WorkReference) => {
    if (ref && ['builtin', 'source', 'graph'].includes(ref.kind) && typeof ref.temporary === 'boolean' &&
      typeof ref.workId === 'string' && typeof ref.revision === 'string') return Object.freeze(ref)
  }
  return Object.freeze({ ...item, savedAt: item.savedAt, destination: Object.freeze(item.destination),
    castIds: Object.freeze(item.castIds), refs: Object.freeze([read(item.refs[0]), read(item.refs[1])] as const) })
}

// A separate local store leaves both arcanum-lab v1 and legacy medals untouched.
// Reopen on retry, including after quota, blocked upgrades and security errors.
function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('arcanum-commissions', 1)
    let blocked = false
    request.onblocked = () => {
      blocked = true
      reject(new Error('其他标签页正在使用委托记录，请关闭后重试。'))
    }
    request.onupgradeneeded = () => {
      request.result.createObjectStore(attempts, { keyPath: 'attemptId' })
      request.result.createObjectStore(revisions)
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      if (blocked) request.result.close()
      else resolve(request.result)
    }
  })
}

async function transact<T>(stores: string[], mode: IDBTransactionMode, run: (tx: IDBTransaction) => IDBRequest<T>) {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(stores, mode)
      tx.onabort = () => reject(tx.error ?? new Error('委托记录写入失败，请重试。'))
      const request = run(tx)
      tx.oncomplete = () => resolve(request.result)
    })
  } finally { db.close() }
}

/** The first receipt wins. Saving may race a natural end or an interruption. */
export function mergeAttempt(old: Entry | undefined, next: AttemptSummary, savedAt?: number): Entry {
  if (!old) return { ...next, savedAt }
  if (old.attemptId !== next.attemptId || old.destination.chapterId !== next.destination.chapterId ||
    old.destination.variantId !== next.destination.variantId || old.destination.ruleVersion !== next.destination.ruleVersion ||
    old.tick !== next.tick || old.firstMana !== next.firstMana ||
    old.castIds.some((id, i) => id !== next.castIds[i] || !sameWork(old.refs[i], next.refs[i]))) {
    throw new Error('尝试与首次达标的记录不符。')
  }
  return { ...(old.ending === 'running' ? next : old), longest: Math.max(old.longest, next.longest), savedAt: old.savedAt ?? savedAt }
}

async function write(summary: AttemptSummary, works?: WorkSnapshot[]) {
  await transact(works ? [attempts, revisions] : [attempts], 'readwrite', tx => {
    const store = tx.objectStore(attempts)
    const request = store.get(summary.attemptId)
    request.onsuccess = () => {
      try {
        const entry = mergeAttempt(request.result, summary, works && Date.now())
        if (works) for (const work of works) tx.objectStore(revisions).put(work, key(work.ref))
        store.put(entry)
      } catch { tx.abort() }
    }
    return request
  })
}

// Automatic receipts contain no source, graph or compiled program. Only the
// explicit save action can create revision rows, atomically with savedAt.
export const commissions = {
  record: (summary: AttemptSummary) => write(summary),
  async save({ summary, works }: CommissionOutcome) {
    const copies = await Promise.all(summary.refs.map((ref, i) => {
      if (!ref || !sameWork(works[i]?.workRef, ref)) throw new Error('缺少达标时的作品引用。')
      return checkedSnapshot(ref, works[i]?.snapshotWork())
    }))
    await write(summary, sameWork(copies[0].ref, copies[1].ref) ? [copies[0]] : copies)
  },
  async list(): Promise<SavedAttempt[]> {
    const items: Entry[] = await transact([attempts], 'readonly', tx => tx.objectStore(attempts).getAll())
    return items.map(savedEntry).filter(item => !!item).sort((a, b) => b.savedAt - a.savedAt)
  },
  async read(ref: WorkReference) {
    const pinned = { ...ref }
    const snapshot = await transact<WorkSnapshot | undefined>([revisions], 'readonly', tx => tx.objectStore(revisions).get(key(pinned)))
    return checkedSnapshot(pinned, snapshot)
  },
}
