import type { ProgramData } from '../app/program'
import { color } from '../contracts'
import type { LanguageClient } from '../ide/language-service/client'
import { fieldSpells } from './spells'

export interface WorkshopSpell {
  name: string
  source: string
  built?: ProgramData
  prefer: boolean
}

export interface Inscription {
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

export function tintOf(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  return color((n >> 16) / 255, (n >> 8 & 255) / 255, (n & 255) / 255)
}

export async function packBook(client: Pick<LanguageClient, 'build'>, workshop: WorkshopSpell) {
  const spells: Inscription[] = []
  for (const spec of fieldSpells) {
    const result = await client.build(spec.source)
    const program = result.program
    if (!program) throw new Error(spec.title + ' · ' + (result.diagnostics[0]?.message ?? '编译失败'))
    spells.push({ ...spec, program, mana: program.code.mana })
  }
  let program = workshop.built, error: string | undefined
  if (!program) {
    const result = await client.build(workshop.source)
    program = result.program
    if (!program) error = result.diagnostics.find(d => d.severity === 'error')?.message ?? '请先在工坊修复编译错误。'
  }
  spells.push({
    name: program?.name ?? workshop.name, title: '工坊法术', tint: '#fface4', radius: 3.8,
    mana: program?.code.mana ?? 0, program, error,
    summary: '携带工坊里的当前法术。若入口需要实体，会传入所指的目标或就近的晶石。',
  })
  return spells
}
