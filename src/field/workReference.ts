/** Safe to copy into an attempt record. Content stays in the in-memory binding. */
export interface WorkReference {
  readonly kind: 'builtin' | 'source' | 'graph'
  readonly workId: string
  readonly revision: string
  readonly temporary: boolean
}

export interface WorkSnapshot {
  readonly ref: WorkReference
  readonly kind: 'source' | 'graph'
  readonly text: string
}

export interface WorkBinding {
  readonly workRef: WorkReference
  readonly snapshotWork: () => WorkSnapshot
}

const session = crypto.getRandomValues(new Uint32Array(4)).join('-')
const legacyDrafts = new WeakMap<object, string>()
let nextId = 0

export function temporaryId(input: object, draftId?: string) {
  if (draftId) return 'draft:' + session + ':' + draftId
  // Older callers have no document ID. Repacking the same object is stable
  // without retaining the object, its source, or its compiled program.
  let id = legacyDrafts.get(input)
  if (!id) {
    id = 'legacy:' + session + ':' + ++nextId
    legacyDrafts.set(input, id)
  }
  return id
}

async function revisionOf(text: string, legacy = false) {
  const bytes = new TextEncoder().encode(text)
  if (!legacy && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    return 'sha256:' + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
  }
  // A phone on local HTTP may lack SubtleCrypto. FNV-1a identifies revisions
  // within that origin only. Never use a revision to validate imported data.
  let hash = 0x6c62272e07bb014262b821756295c58dn
  for (const b of bytes) hash = BigInt.asUintN(128, (hash ^ BigInt(b)) * 0x1000000000000000000013bn)
  return 'fnv1a128:' + hash.toString(16).padStart(32, '0')
}

export function sameWork(a?: WorkReference, b?: WorkReference) {
  return a === b || !!(a && b && a.kind === b.kind && a.workId === b.workId &&
    a.revision === b.revision && a.temporary === b.temporary)
}

/** Match the complete identity and exact bytes, then use the normal Worker
 * validation before opening the document. Hashes alone never authorize a run. */
export async function checkedSnapshot(ref: WorkReference, value?: WorkSnapshot): Promise<WorkSnapshot> {
  if (!value || !sameWork(ref, value.ref) || value.kind !== (ref.kind === 'graph' ? 'graph' : 'source') ||
    typeof value.text !== 'string') throw new Error('找不到这份修订。请在原设备上重新保存。')
  const { kind, text } = value
  const identity = Object.freeze({ kind: ref.kind, workId: ref.workId, revision: ref.revision, temporary: ref.temporary })
  if (await revisionOf(text, identity.revision.startsWith('fnv1a128:')) !== identity.revision) {
    throw new Error('修订内容与施法记录不一致，请从原稿恢复。')
  }
  return Object.freeze({ ref: identity, kind, text })
}

export async function identifyWork(kind: WorkReference['kind'], workId: string, text: string, temporary: boolean) {
  const revision = await revisionOf(text)
  const workRef = Object.freeze({ kind, workId, revision, temporary })
  const snapshotWork = (): WorkSnapshot => Object.freeze({
    ref: workRef, kind: kind === 'graph' ? 'graph' : 'source', text,
  })
  return { workRef, snapshotWork }
}
