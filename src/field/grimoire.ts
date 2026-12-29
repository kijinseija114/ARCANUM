import type { ProgramData } from '../app/program'
import { serialize } from '../circle/serialization'
import { color } from '../contracts'
import type { LanguageClient } from '../ide/language-service/client'
import { fieldSpells } from './spells'
import tow from './spells/Tow.arc?raw'
import drawHeat from './spells/DrawHeat.arc?raw'
import steamPulse from './spells/SteamPulse.arc?raw'
import turnValve from './spells/TurnValve.arc?raw'
import steamSeal from './spells/SteamSeal.arc?raw'
import breach from './spells/Breach.arc?raw'
import coldLink from './spells/ColdLink.arc?raw'
import weave from './spells/Weave.arc?raw'
import mend from './spells/Mend.arc?raw'
import unlatch from './spells/Unlatch.arc?raw'
import dropGuard from './spells/DropGuard.arc?raw'
import riverPatch from './spells/RiverPatch.arc?raw'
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
  aimPanel?: 'wall'
  /** The workshop program reads a world point. Use the first visible
   * surface in free roam, independent of the source or graph name. */
  aimSurface?: boolean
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
    aimSurface: program?.code.instructions.some(ins => ins.op === 'HOST' && ins.name === 'cast_aim'),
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

type BuiltinSpell = Inscription & { source: string }
export async function compileBuiltin(client: Pick<LanguageClient, 'build'>, spec: BuiltinSpell) {
  const result = await client.build(spec.source)
  const program = result.program
  if (!program) throw new Error(spec.title + ' · ' + (result.diagnostics[0]?.message ?? '编译失败'))
  const work = await identifyWork('builtin', 'builtin:' + spec.name, spec.source, false)
  return inscribe({ ...spec, program, mana: program.code.mana }, work)
}

const towSpell = {
  name: 'Tow', title: '牵星', source: tow, tint: '#ffcf65', mana: 2048, radius: 2.25,
  summary: '点货物牵向自己，走位改变方向。地阵持续 7 秒，降低范围内的水平速度。',
}

export async function packSalvage(client: Pick<LanguageClient, 'build'>, book: readonly Inscription[]) {
  return [await compileBuiltin(client, towSpell), ...book.slice(1)]
}

export const fireSpell = {
  name: 'DrawHeat', title: '汲火', source: drawHeat, tint: '#73eaff', mana: 8192, radius: 1.65,
  summary: '点高温木箱，把热量移给 8 米内的冰块或融水。地阵持续 4 秒，只为起火物降温。',
}

export async function packFirewatch(client: Pick<LanguageClient, 'build'>, salvage: readonly Inscription[]) {
  // Tow remains available in slot two. Both modes share the pinned workshop slot.
  return [await compileBuiltin(client, fireSpell), salvage[0], ...salvage.slice(2)]
}

const steamSpells = [
  {
    name: 'SteamPulse', title: '汽鸣', source: steamPulse, tint: '#ffbc70', mana: 4096, radius: 1.65,
    summary: '挥杖给水加热 48 kJ。布阵后持续 10 秒按实测表压调节阀门，在 10 kPa 以上自动泄压。',
  },
  {
    name: 'TurnValve', title: '旋阀', source: turnValve, tint: '#68deef', mana: 4096, radius: 1.65,
    summary: '挥杖开关阀门。地阵每 0.2 秒给水补热 4 kJ，最多 12 次，达到 10 kPa 就停。',
  },
]

export async function packSteam(client: Pick<LanguageClient, 'build'>, travel: readonly Inscription[]) {
  const kit: Inscription[] = []
  for (const spec of steamSpells) kit.push(await compileBuiltin(client, spec))
  return [...kit, ...travel.slice(2)]
}

export async function packRiver(client: Pick<LanguageClient, 'build'>, travel: readonly Inscription[]) {
  const guard=await compileBuiltin(client,{
    name:'DropGuard',title:'锁壶',source:dropGuard,tint:'#ffba65',mana:128,radius:.84,
    summary:'在金印布阵合上油壶。挥杖打开活板，开始 8 秒试验。',
  })
  const patch=await compileBuiltin(client,{
    name:'RiverPatch',title:'护渠',source:riverPatch,tint:'#8de7ff',mana:16000,radius:1,
    summary:'检查全渠 36 格。冰厚不足 4.2 mm 时每格消耗 420 MP，做功 6.72 kJ，最多抽热 26.88 kJ。',
  })
  return [guard,patch,...travel.slice(2)]
}

export async function packCrossing(client: Pick<LanguageClient, 'build'>, travel: readonly Inscription[]) {
  const repair=await compileBuiltin(client,{
    name:'Mend',title:'补冰',source:mend,tint:'#abe8ff',mana:25600,radius:1,
    summary:'检测浅渠中央四行冰面的厚度和承重，为空载薄格抽热。施法两次后再走过浅渠。',
  })
  return [repair,...travel.slice(1)]
}

export async function packBridge(client: Pick<LanguageClient, 'build'>, travel: readonly Inscription[]) {
  const freeze = await compileBuiltin(client, {
    name:'Weave', title:'凝桥', source:weave, tint:'#98e9ff', mana:11200, radius:1.1,
    summary:'以试球为中心，测量水位和冰厚，沿两行各八格抽热。每格每次最多搬移 41.6 kJ。达到 3 cm 后停止抽热。',
  })
  const release = await compileBuiltin(client, {
    name:'Unlatch', title:'卸托', source:unlatch, tint:'#e5bf7e', mana:128, radius:1,
    summary:'打开试球下方的活板，试球自由下落。可提前卸托，对照薄冰破裂或裸水排水。',
  })
  return [freeze,release,...travel.slice(2)]
}

export async function packSmoke(client: Pick<LanguageClient, 'build'>, airBook: readonly Inscription[]) {
  const link = await compileBuiltin(client, {
    name:'ColdLink', title:'引热', source:coldLink, tint:'#83e7df', mana:2112, radius:1.3,
    summary:'检测未燃烟气，把附近木箱的热量移至重石。每次最多转移 524 kJ。木箱降到 200°C 以下再通风。',
  })
  return [link, airBook[0], airBook[1], ...airBook.slice(3)]
}

export async function packAirplay(client: Pick<LanguageClient, 'build'>, travel: readonly Inscription[]) {
  const seal = await compileBuiltin(client, {
    name: 'SteamSeal', title: '启扉', source: steamSeal, tint: '#ffc27d', mana: 16384, radius: 1.5,
    summary: '挥杖开关指向的门窗。地阵等候密闭最多 15 秒，随后对水加热 4 次，开门窗会中断加热。',
  })
  const strike = await compileBuiltin(client, {
    name: 'Breach', title: '破风', source: breach, tint: '#89ddff', mana: 1024, radius: 1.5, aimPanel: 'wall',
    summary: '挥杖向板面做功 6,400 J，足以击穿窗下薄墙。地阵用粒子显示附近气流方向，持续 5 秒。',
  })
  return [seal, strike, ...travel.slice(2)]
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
  for (const spec of fieldSpells) spells.push(await compileBuiltin(client, spec))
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
