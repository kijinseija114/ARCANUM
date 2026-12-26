import type { Loadout } from '../equipment'

export const outfits = { elaina: '伊蕾娜', native: '观星师', training: 'JK01 训练装', sailor: 'JK01 水手服' }
export type Appearance = keyof typeof outfits
export const fabrics = { original: '原色', rose: '蔷薇', indigo: '鸢尾', jade: '翡翠' }
export type Fabric = keyof typeof fabrics
export const paintAreas = {
  crown:'头饰', collar:'领饰', upper:'上衣', lining:'内衫', cuffs:'袖口', staffCuff:'杖手',
  waist:'腰饰', hem:'裙摆', skirt:'内裙', hosiery:'袜装', boots:'鞋靴', rightBoot:'右靴',
}
export type PaintArea = keyof typeof paintAreas
export const areas = Object.keys(paintAreas) as PaintArea[]
// Retain the appearance of saved looks that predate the panel split.
export const parentArea: Partial<Record<PaintArea, PaintArea>> = {
  staffCuff:'cuffs', skirt:'hem', hosiery:'boots', rightBoot:'boots',
}
export const swatches = { original:0, rose:1, indigo:2, jade:3 }
export const coats = { auto: '跟随装备', travel: '原装 04', plate: '银翼甲', robe: '翠羽袍', astral: '星仪礼服' }
export const crowns = { auto: '跟随装备', none: '无帽', wizard: '巫师帽', helm: '翼盔' }
export const pieces = {
  collar: { name: '领饰', items: { auto:'随衣装', travel:'丝带', plate:'银胸甲', robe:'翠羽肩披', astral:'星仪领' } },
  cuffs: { name: '袖口', items: { auto:'随衣装', travel:'宽袖', plate:'银护臂', astral:'花瓣袖' } },
  staffCuff: { name: '杖手', items: { auto:'随袖口', travel:'宽袖', plate:'银护臂', astral:'花瓣袖' } },
  waist: { name: '腰饰', items: { auto:'随衣装', none:'无腰饰', robe:'翠羽腰封', astral:'星仪束腰' } },
  hem: { name: '下摆', items: { auto:'随衣装', regular:'短外衣', astral:'星仪长摆' } },
  hosiery: { name: '袜装', items: { auto:'随衣装', travel:'原装 04', plate:'深蓝织袜', robe:'翠羽金边', astral:'星纹长袜' } },
  boots: { name: '护胫', items: { auto:'随衣装', none:'无护胫', plate:'银护胫' } },
  rightBoot: { name: '右胫', items: { auto:'随护胫', none:'无护胫', plate:'银护胫' } },
} as const
export type Piece = keyof typeof pieces
export const pieceNames = Object.keys(pieces) as Piece[]
type Overrides = { [K in Piece]?: keyof typeof pieces[K]['items'] }
export type Style = Readonly<Overrides & {
  coat: keyof typeof coats
  crown: keyof typeof crowns
  dyes?: Readonly<Partial<Record<PaintArea, Fabric>>>
}>
export function colourArea(style: Style, area: PaintArea, tone?: Fabric): Style {
  const { dyes, ...cut } = style
  const next = { ...dyes }
  if (tone) next[area] = tone
  else delete next[area]
  return Object.keys(next).length ? { ...cut, dyes:next } : cut
}
export function inheritedColour(area: PaintArea, style?: Style) {
  const parent = parentArea[area]
  return parent && style?.dyes?.[parent]
}
export function areaColour(tone: number, area: PaintArea, style?: Style) {
  const override = style?.dyes?.[area] ?? inheritedColour(area, style)
  return override ? swatches[override] : tone
}
export const followGear: Style = { coat: 'auto', crown: 'auto' }
export function resolvePieces(body: Loadout['body'], formal: boolean, parts: Overrides = {}) {
  const boots = parts.boots && parts.boots !== 'auto' ? parts.boots : body === 'plate' ? 'plate' : 'none'
  return {
    collar: parts.collar && parts.collar !== 'auto' ? parts.collar : formal ? 'astral' : body,
    cuffs: parts.cuffs && parts.cuffs !== 'auto' ? parts.cuffs : formal ? 'astral' : body === 'plate' ? 'plate' : 'travel',
    waist: parts.waist && parts.waist !== 'auto' ? parts.waist : formal ? 'astral' : body === 'robe' ? 'robe' : 'none',
    hem: parts.hem && parts.hem !== 'auto' ? parts.hem : formal ? 'astral' : 'regular',
    hosiery: parts.hosiery && parts.hosiery !== 'auto' ? parts.hosiery : formal ? 'astral' : body,
    boots,
    rightBoot: parts.rightBoot && parts.rightBoot !== 'auto' ? parts.rightBoot : boots,
  } as const
}

// Only user-selected IDs are persisted. Keep these separate from the
// gameplay loadout and never save an avatar, path, asset or preview.
const SAVE_KEY = 'arcanum.village.wardrobe.v2'
const LEGACY_KEY = 'arcanum.village.wardrobe.v1'
export const slots = ['first', 'second', 'third'] as const
export type Slot = typeof slots[number]
type Look = { style: Style; fabric: Fabric }
type Looks = Partial<Record<Slot, Look>>
type Book = { active: Slot; looks: Looks }
function valid(ids: object, key: unknown) {
  return typeof key === 'string' && Object.hasOwn(ids, key)
}
function validLook(saved: unknown): saved is Look {
  if (!saved || typeof saved !== 'object' || Object.keys(saved).length !== 2) return false
  const { style, fabric } = saved as Look
  if (!style || typeof style !== 'object' || !valid(fabrics, fabric) ||
    !valid(coats, style.coat) || !valid(crowns, style.crown)) return false
  if ('dyes' in style) {
    if (!style.dyes || typeof style.dyes !== 'object' || Array.isArray(style.dyes)) return false
    for (const [area, id] of Object.entries(style.dyes))
      if (!valid(paintAreas, area) || !valid(fabrics, id)) return false
  }
  for (const [key, id] of Object.entries(style)) {
    if (key === 'coat' || key === 'crown' || key === 'dyes') continue
    if (!valid(pieces,key) || !valid(pieces[key as Piece].items, id)) return false
  }
  return true
}
function readBook(): Book | undefined {
  try {
    const raw = window.localStorage.getItem(SAVE_KEY)
    if (raw == null) {
      const legacy = JSON.parse(window.localStorage.getItem(LEGACY_KEY) ?? 'null')
      if (validLook(legacy)) return { active:'first', looks:{ first:legacy } }
      return
    }
    const saved = JSON.parse(raw)
    const looks: Looks = {}
    for (const id of slots) {
      const look = saved?.looks?.[id]
      if (validLook(look)) looks[id] = look
    }
    const active = slots.find(id => id === saved?.active && looks[id]) ?? slots.find(id => looks[id])
    if (active) return { active, looks }
  } catch { return }
}

// A renderer-facing copy only. Never put a cosmetic ID in the loadout.
export function silhouette(draft: Loadout, { coat, crown }: Style) {
  return {
    ...draft,
    body: coat === 'auto' ? draft.body : coat === 'astral' ? 'travel' as const : coat,
    head: crown === 'auto' ? draft.head : crown,
  }
}

interface Wardrobe {
  current: Appearance
  loading?: Appearance
  missing?: Appearance
  fabric?: Fabric
  style?: Style
  saved?: Look
  book?: Book
  slot?: Slot
  writeFailed?: boolean
}

// Only one village session owns the equipment sheet. The selection is visual
// and local to that visit unless explicitly saved. No equipment is changed.
const listeners = new Set<() => void>()
let snapshot: Wardrobe = { current: 'native' }
let request: ((appearance: Appearance) => void) | undefined
export type Preview = 'gear' | 'face' | 'focus' | 'half' | 'blink' | 'front' | 'back'
type Draw = (canvas: HTMLCanvasElement, draft: Loadout, view: Preview, yaw: number) => void
let preview: Draw | undefined
let recolour: ((fabric: Fabric) => void) | undefined
let changeStyle: ((style: Style) => void) | undefined
let remember: (() => void) | undefined
let switchSlot: ((id: Slot) => void) | undefined
let restore: (() => void) | undefined
function publish(state: Wardrobe) {
  snapshot = state
  listeners.forEach(notify => notify())
}
export const wardrobe = {
  read: () => snapshot,
  subscribe(notify: () => void) {
    listeners.add(notify)
    return () => { listeners.delete(notify) }
  },
  select(appearance: Appearance) { request?.(appearance) },
  dye(fabric: Fabric) { if (snapshot.current === 'elaina') recolour?.(fabric) },
  wear(style: Style) { if (snapshot.current === 'elaina') changeStyle?.(style) },
  save() { if (snapshot.current === 'elaina') remember?.() },
  switchSlot(id: Slot) { if (snapshot.current === 'elaina') switchSlot?.(id) },
  restore() { if (snapshot.current === 'elaina') restore?.() },
  preview(canvas: HTMLCanvasElement, draft: Loadout, view: Preview, yaw = 0) { preview?.(canvas, draft, view, yaw) },
}

export function localWardrobe() {
  if (typeof window === 'undefined') return
  const params = new URLSearchParams(window.location.search)
  const dev = import.meta.env?.DEV && ['127.0.0.1', 'localhost', '[::1]'].includes(window.location.hostname)
  if (params.get('avatar') === 'kks') {
    const costume = params.get('costume')
    return costume === 'sailor' || costume === 'training' ? costume : 'elaina'
  }
  if (dev) return params.get('avatar') === 'native' ? 'native' : 'elaina'
}

export function bindWardrobe(change: (appearance: Appearance, signal: AbortSignal) => Promise<void>,
  draw: Draw, dye: (fabric: Fabric) => void, wear?: (style: Style) => void) {
  const initial = localWardrobe()
  if (!initial) return () => {}
  let active: Appearance = 'native'
  let book = readBook()
  let slot: Slot = book?.active ?? 'first'
  const drafts: Looks = {}
  let fabric: Fabric = book?.looks[slot]?.fabric ?? 'original'
  let style = book?.looks[slot]?.style ?? followGear
  function refresh(state: Wardrobe) {
    const next = { ...state }
    delete next.writeFailed
    if (book) next.book = book
    if (book || slot !== 'first') next.slot = slot
    else delete next.slot
    if (book?.looks[slot]) next.saved = book.looks[slot]
    else delete next.saved
    if (fabric !== 'original') next.fabric = fabric
    else delete next.fabric
    if (style.coat !== 'auto' || style.crown !== 'auto' || style.dyes ||
        pieceNames.some(k => style[k] && style[k] !== 'auto')) next.style = style
    else delete next.style
    publish(next)
  }
  let pending: AbortController | undefined
  function select(appearance: Appearance) {
    pending?.abort()
    if (appearance === active) return refresh({ current: active })
    pending = new AbortController()
    const { signal } = pending
    refresh({ current: active, loading: appearance })
    void change(appearance, signal).then(() => {
      if (signal.aborted) return
      active = appearance
      if (active === 'elaina') {
        dye(fabric)
        wear?.(style)
      }
      refresh({ current: active })
    }).catch(() => {
      if (signal.aborted) return
      refresh({ current: active, missing: appearance })
      console.warn('未找到兼容的本地' + outfits[appearance] + '，已保留' + outfits[active] + '。')
    })
  }
  request = select
  preview = draw
  recolour = next => {
    fabric = next
    dye(next)
    refresh(snapshot)
  }
  changeStyle = next => {
    style = { ...next }
    wear?.(style)
    refresh(snapshot)
  }
  remember = () => {
    const look = { style, fabric }
    if (!validLook(look)) return
    const next = { active:slot, looks:{ ...book?.looks, [slot]:look } }
    try {
      window.localStorage.setItem(SAVE_KEY, JSON.stringify(next))
    } catch {
      publish({ ...snapshot, writeFailed:true })
      return
    }
    book = next
    refresh(snapshot)
  }
  function apply(look?: Look) {
    style = look?.style ?? followGear
    fabric = look?.fabric ?? 'original'
    wear?.(style)
    dye(fabric)
    refresh(snapshot)
  }
  restore = () => apply(book?.looks[slot])
  switchSlot = id => {
    if (slot === id || !slots.includes(id)) return
    drafts[slot] = { style, fabric }
    slot = id
    // A new slot starts as a copy. Switching back restores its draft
    // without writing any of the other slots to storage.
    apply(drafts[slot] ?? book?.looks[slot] ?? { style, fabric })
  }
  select(initial)
  return () => {
    pending?.abort()
    if (request === select) {
      request = undefined
      preview = undefined
      recolour = undefined
      changeStyle = undefined
      remember = undefined
      switchSlot = undefined
      restore = undefined
      publish({ current: 'native' })
    }
  }
}
