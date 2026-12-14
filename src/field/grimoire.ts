import type { ProgramData } from '../app/program'
import { serialize } from '../circle/serialization'
import { color } from '../contracts'
import type { LanguageClient } from '../ide/language-service/client'
import { fieldSpells } from './spells'
import { identifyWork, temporaryId, type WorkBinding, type WorkSnapshot } from './workReference'

export type { WorkBinding, WorkReference, WorkSnapshot } from './workReference'

export interface WorkshopSpell {
  name: string
  source: string
  built?: ProgramData
  /** Exact input of a cached source build. Graphs use the linked program directly. */
  builtSource?: string
  kind?: 'source' | 'graph'
  /** Opaque document ID, stable across edits within this session. */
  draftId?: string
  /** Library key only when the current content is the saved version. */
  savedId?: string
  prefer: boolean
}

export interface Inscription extends Partial<WorkBinding> {
  name: string
  title: string
  source?: string
  tint: string
  radius: number
  summary: string
  mana: number
  program?: ProgramData
  error?: string
}

/** Capture at release or inscription. No lookup through the current slot later. */
export function bindWork({ workRef, snapshotWork }: Inscription): WorkBinding | undefined {
  if (workRef && snapshotWork) return Object.freeze({ workRef, snapshotWork })
}

function inscribe(spell: Inscription, work?: WorkBinding) {
  if (!work) return spell
  // Only this inscription paired with its original executable can claim the
  // revision. Neither spreading a spell nor replacing program transfers it.
  const program = spell.program
  Object.defineProperties(spell, {
    workRef: { get: () => spell.program === program ? work.workRef : undefined },
    snapshotWork: { get: () => spell.program === program ? work.snapshotWork : undefined },
  })
  return spell
}

/** A dormant seal keeps its executable even if its book entry is replaced
 * before ignition. Keep the same guarded binding on the captured copy. */
export function captureInscription(spell: Inscription) {
  const work = bindWork(spell)
  return { spell: Object.freeze(inscribe({ ...spell }, work)), work }
}

export function tintOf(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  return color((n >> 16) / 255, (n >> 8 & 255) / 255, (n & 255) / 255)
}

function workshopInscription(name: string, program?: ProgramData, work?: WorkBinding, error?: string) {
  // Imported seals and archived revisions use the same limits as slot six.
  const mana = program?.code.mana ?? 0
  const size = fieldSpells.find(spec => mana <= spec.mana) ?? fieldSpells[fieldSpells.length - 1]
  return inscribe({
    name: program?.name ?? name, title: '工坊法术', tint: '#fface4', radius: size.radius,
    mana, program, error,
    summary: '携带工坊里的当前法术。若入口需要实体，会传入所指的目标或就近的晶石。',
  }, work)
}

/** Rebuild the pinned bytes instead of looking up a mutable library item. */
export async function restoreRevision(client: Pick<LanguageClient, 'build' | 'readCircle'>, snapshot: WorkSnapshot) {
  const program = snapshot.kind === 'source' ? (await client.build(snapshot.text)).program : await client.readCircle(snapshot.text)
  if (!program) throw new Error('这份修订未通过编译，仍可导出原文件。')
  const spell = workshopInscription(program.name, program, { workRef: snapshot.ref, snapshotWork: () => snapshot })
  return { snapshot, program, spell }
}

export async function packBook(client: Pick<LanguageClient, 'build'>, workshop: WorkshopSpell) {
  // Pin the input before the first asynchronous build. A graph snapshot uses
  // the same checked, signed-zero-preserving JSON as the workshop library.
  const { name, source, built, builtSource, savedId } = workshop
  const kind = workshop.kind ?? (built && source === '' ? 'graph' : 'source')
  const id = savedId || temporaryId(workshop, workshop.draftId)
  let program = kind === 'graph' || builtSource === source ? built : undefined
  let text = source, error: string | undefined
  if (kind === 'graph') {
    try {
      if (program) text = serialize(program.graph)
    } catch { program = undefined }
    if (!program) error = '请先在工坊载入有效的符文图。'
  }
  const spells: Inscription[] = []
  for (const spec of fieldSpells) {
    const result = await client.build(spec.source)
    const program = result.program
    if (!program) throw new Error(spec.title + ' · ' + (result.diagnostics[0]?.message ?? '编译失败'))
    const work = await identifyWork('builtin', 'builtin:' + spec.name, spec.source, false)
    spells.push(inscribe({ ...spec, program, mana: program.code.mana }, work))
  }
  if (kind === 'source' && !program) {
    try {
      const result = await client.build(source)
      program = result.program
      if (!program) error = result.diagnostics.find(d => d.severity === 'error')?.message ?? '请先在工坊修复编译错误。'
    } catch {
      // A rejected workshop request cannot invalidate the five verified spells.
      error = '工坊稿构建中断，请回工坊重新编译。'
    }
  }
  const work = program ? await identifyWork(kind, id, text, !savedId) : undefined
  spells.push(workshopInscription(name, program, work, error))
  return spells
}
