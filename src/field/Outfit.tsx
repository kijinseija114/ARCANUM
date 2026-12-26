import { useState } from 'react'
import {
  ArrowRight, Check, Footprints, Gem, Heart, Palette, RotateCcw, Scale, Shield, Shirt, WandSparkles,
} from 'lucide-react'
import { catalog, charge, defaultLoadout, derive, spellError, type Loadout, type Stats } from './equipment'
import { numberText } from './expedition'
import { SpellGlyph } from './Heraldry'
import { KksWardrobe } from './avatar/KksWardrobe'
import { localWardrobe } from './avatar/wardrobe'
import { STEP } from './motion'
import type { MenuProps } from './Panels'
import './outfit.css'

type Slot = keyof Loadout
const slots = { body: '衣装', head: '头饰', shaft: '杖身', core: '杖芯', focus: '杖首' }
const allSlots = Object.keys(slots) as Slot[]
const wear: Slot[] = ['body', 'head']
const wand: Slot[] = ['shaft', 'core', 'focus']

const star = 'M0 -10Q1 -1 8 0Q1 1 0 10Q-1 1 -8 0Q-1 -1 0 -10'
const brass = 'url(#outfit-brass)'
const stones = { quartz: '#66e6ff', amber: '#ffab42', sapphire: '#688bff' }
const woods = { ash: '#423867', reed: '#69dbc7', oak: '#b16b46' }

function Wand({ shaft, core, focus }: Loadout) {
  const stone = stones[core]
  const radius = shaft === 'oak' ? 6 : shaft === 'reed' ? 3.5 : 4.5
  return <g transform="translate(228 62) rotate(58)" strokeLinejoin="round">
    <defs>
      <radialGradient id="outfit-glow">
        <stop stopColor="white"/><stop offset=".2" stopColor={stone} stopOpacity=".64"/>
        <stop offset="1" stopColor={stone} stopOpacity="0"/>
      </radialGradient>
      <linearGradient id="outfit-wood">
        <stop stopColor="#21172f"/><stop offset=".4" stopColor={woods[shaft]}/><stop offset=".95" stopColor="#2d1830"/>
      </linearGradient>
    </defs>
    <path fill={brass} d="M-5 174L-7 186L0 207L7 186L5 174Z"/>
    <rect x={-radius} y="43" width={2 * radius} height="141" fill="url(#outfit-wood)" stroke="#ead49b"/>
    <g fill="none" strokeWidth="2">
      {shaft === 'ash' && [0, 1, 2, 3, 4].map(n =>
        <path key={n} d="M-4 0L4 7M-4 8L4 15" transform={'translate(0 ' + (94 + 16 * n) + ')'}
          stroke={n % 2 ? '#56daca' : '#e8ae70'}/>)}
      {shaft === 'reed' && <path d="M-5 82H5M-5 111H5M-5 141H5M-5 169H5" stroke="#ffe1a0" strokeWidth="3"/>}
      {shaft === 'oak' && <path d="M0 93Q-9 120 0 143Q7 155 -2 175M5 108Q-2 121 5 136" stroke="#ffcb86"/>}
    </g>
    <path d="M-5 58H5V88H-5Z" fill="#201932"/>
    {[55, 60, 87, 175, 182].map(y => <rect key={y} x="-6.5" y={y} width="13" height="3" rx="1" fill={brass}/>)}
    <path d="M-13 32L0 54L13 32Z" fill={brass}/>
    <path d="M-10 41H10L8 47H-8Z" fill={stone} stroke="#ffe6a7" strokeWidth="2"/>
    <path d={star} fill={stone} transform="translate(0 190) scale(.57 .83)"/>
    <circle r="60" fill="url(#outfit-glow)" opacity=".65"/>
    <circle r="30" fill="#141c39" fillOpacity=".68" stroke={brass} strokeWidth="2"/>
    {focus === 'star' && <>
      <circle r="36" fill="none" stroke={brass} strokeWidth="4"/>
      <g stroke={stone} fill="none" strokeWidth="1.2" opacity=".92">
        <ellipse rx="16" ry="34" transform="rotate(51)"/><ellipse rx="11" ry="34" transform="rotate(-39)"/>
      </g>
      {Array.from({ length: 8 }, (_, i) => <g transform={'rotate(' + i * 45 + ')'} key={i}>
        <path d="M0 -30V-39M5 -31L6 -35M10 -30L11 -34" stroke={brass} strokeWidth="1.5"/>
        {i % 2 ? <path d="M0 -30L3 -36L0 -43L-3 -36Z" fill={brass}/> :
          <g transform="translate(0 -36)"><path d={star} transform="scale(1.45)" fill={brass}/>
            <path d="M0 -6L3 0L0 6L-3 0Z" stroke="#52303e" fill={stone}/></g>}
      </g>)}
    </>}
    {focus === 'crescent' && <>
      <path d="M24 -34A40 40 0 1 0 30 30A34 34 0 1 1 24 -34Z" fill="url(#outfit-silver)" stroke="#ffdf91" strokeWidth="2"/>
      <path d="M-6 -35A36 36 0 0 0 -9 35" stroke="#fef2cb" strokeDasharray="1.4 4" strokeWidth="2" fill="none"/>
      <path d={star} fill={brass} transform="translate(31 -12)"/><path d={star} fill={brass} transform="translate(28 11) scale(.6)"/>
      <path d={star} fill={brass} transform="translate(-36 0) scale(1.2)"/>
    </>}
    {focus === 'sun' && <>
      <circle r="35" fill="none" stroke={brass} strokeWidth="5"/>
      {Array.from({ length: 24 }, (_, i) => <path key={i} transform={'rotate(' + i * 15 + ')'}
        d={i % 2 ? 'M-3 -34L0 -42L3 -34Z' : 'M-4 -33L0 -52L4 -33L0 -27Z'} fill={brass}/>)}
      <circle r="25" fill="none" stroke="#ffc660" strokeWidth="1.4" strokeDasharray="2 4"/>
    </>}
    <circle r="35" fill="url(#outfit-glow)"/>
    <path d="M0 -23L11 -6L10 8L0 23L-10 8L-11 -6Z" fill={stone} stroke="#fff7d8"/>
    <path d="M0 -23L-11 -6L-3 -8L0 23L4 -6Z" fill="white" opacity=".84"/>
    <path d="M0 23L4 -6L11 -6L10 8Z" opacity=".4" fill="#261861"/>
    <path d="M-10 8L-3 -8L-11 -6ZM4 -6L10 8L11 -6Z" fill="white" opacity=".45"/>
  </g>
}

function Portrait({ body, head }: Loadout) {
  const mantle = body === 'robe' ? '#12505d' : '#28275d'
  const wizard = head === 'wizard'
  const silver = 'url(#outfit-silver)'
  const hair = 'url(#outfit-hair)'
  return <g strokeLinejoin="round">
    <defs>
      <linearGradient id="outfit-hair" x2=".15" y2="1">
        <stop stopColor="#aaa2d8"/><stop offset=".46" stopColor="#fff5f4"/>
        <stop offset=".78" stopColor="#d4d2ff"/><stop offset="1" stopColor="#7f93c9"/>
      </linearGradient>
    </defs>
    <path d="M126 83Q99 160 86 165Q110 169 124 155L108 184H203Q250 188 250 141Q233 165 222 143Q200 112 199 79Z" fill="#948bc4"/>
    <path d="M127 97Q107 151 85 136Q91 154 116 139L107 156Q123 154 132 132Z" fill={hair}/>
    <path d="M137 137L144 168L183 168L168 116Z" fill="#dc9494"/>
    <path d="M117 88L123 111Q121 119 114 124L121 127L121 132L124 135Q126 149 133 148Q154 144 176 117L175 81Z" fill="#ffdcc2"/>
    <path d="M118 95L125 115L129 104Q150 105 153 93L155 131L182 105L174 79Z" fill="#eba2a2" opacity=".62"/>
    <path d="M126 104Q133 99 144 104Q134 102 126 104" fill="#704563"/>
    <path d="M126 112Q135 107 143 111Q137 121 129 117Z" fill="#fff5ef"/>
    <ellipse cx="133" cy="114" rx="3.8" ry="4.6" fill="#2f617a"/>
    <path d="M130 115Q133 119 136 115Q133 122 130 115" fill="#64eeeb"/>
    <path d="M123 108L129 110Q140 105 145 112Q137 109 127 114Z" fill="#422747"/>
    <circle cx="134" cy="112" r="1.35" fill="white"/>
    <path d="M122 132Q128 133 132 130Q128 135 122 133" fill="#b15d6a"/>
    <path d="M132 124L139 122" stroke="#ffadad" strokeWidth="3.5" strokeLinecap="round"/>
    <path d="M170 149Q201 153 226 171L242 198H77Q96 169 126 162L134 149L144 158Z" fill={mantle} stroke={brass} strokeWidth="2"/>
    <path d="M134 150L131 171L147 183L199 159L172 145L143 159Z" fill="#191834" stroke={brass} strokeWidth="2"/>
    <path d="M79 196L125 169L142 184L136 196ZM154 188L203 164L219 179L170 196" fill={body === 'robe' ? '#257c7e' : '#494885'}/>
    <path d="M87 195Q98 178 126 168L140 185L134 199M150 189L205 164" stroke={brass} strokeWidth="3" fill="none"/>
    {body === 'plate' && <>
      <path d="M73 197Q85 164 110 167L129 180L126 197ZM155 195Q166 147 201 150Q225 151 245 183L225 194Z"
        fill={silver} stroke={brass} strokeWidth="3"/>
      <path d="M169 190L202 159L240 183L199 174Z" fill="#e4f9ff" stroke={brass}/>
      <path d="M175 198L199 176L242 191" fill="#425578" stroke={brass} strokeWidth="3"/>
    </>}
    {body === 'robe' && [0, 1, 2, 3].map(i => <path key={i} d={star} transform={'translate(' + (173 + 12 * i) + ' ' + (190 - 4 * i) + ') scale(.53)'} fill={brass}/>)}
    <path d={star} fill={brass} transform="translate(144 181) scale(1.7 1.8)"/>
    <path d="M144 174L149 181L144 188L139 181Z" fill="#53e7e1" stroke="#0c5f75"/>
    <path d="M120 77Q116 97 108 106Q131 106 144 87L138 100L152 93Q164 116 170 125Q181 152 216 140L203 154Q234 161 246 134Q226 150 212 125L198 69Z" fill={hair}/>
    <path d="M149 87Q168 107 162 125Q148 150 161 164Q149 136 174 125Q174 156 193 162Q220 175 206 186Q228 173 197 147Q185 137 186 100" fill={hair}/>
    <path d="M147 88C176 119 145 130 149 150Q142 137 153 123Q159 112 147 88M189 86Q203 158 241 145Q205 159 189 114" fill="#fff9fd"/>
    <path d="M174 126L174 145" stroke="#e2ae63" strokeWidth="2"/>
    <path d={star} transform="translate(174 145) scale(.7)" fill="#64efe6" stroke="#af773a"/>
    {head === 'helm' ? <>
      <path d="M108 100Q113 45 161 42Q209 44 211 106L178 142L165 91Z" fill={silver} stroke={brass} strokeWidth="3"/>
      <path d="M111 96L130 71L175 91L206 73L205 94L175 127L165 95L130 84Z" fill="#475978" stroke={brass} strokeWidth="3"/>
      <path d="M165 85Q162 53 186 30L185 51L204 34L201 64L223 52Q216 83 182 98Z" fill={silver} stroke={brass} strokeWidth="2"/>
      <path d="M174 80L184 43M178 82L202 38M183 85L217 61" fill="none" stroke="#fff7d2" strokeWidth="2"/>
      <path d={star} transform="translate(174 92) scale(2)" fill={brass}/>
      <path d="M174 83L180 92L174 101L168 92Z" fill="#49e4eb" stroke="#0b5574"/>
    </> : <g transform="rotate(-9 160 86)">
      <path d="M64 84Q101 66 169 72Q222 77 252 66Q254 90 197 92Q124 85 64 94Z" fill="#171630" stroke={brass} strokeWidth="3"/>
      <path d={wizard ? 'M107 79Q134 -1 202 21L222 41Q188 18 183 37L208 77Z' :
        'M109 80Q125 43 162 39Q207 31 211 65Q196 46 182 53L207 80Z'}
        fill={wizard ? '#553384' : '#2d2c62'} stroke="#b2a4f0" strokeWidth="1.4"/>
      <path d="M120 62Q164 56 186 53L155 63L190 62L207 76L110 76Z" fill={wizard ? '#8d5bb6' : '#454888'}/>
      <path d="M116 63Q149 69 195 61L206 78L108 79Z" fill="#136a83" stroke={brass} strokeWidth="2"/>
      <path d="M64 84Q91 100 125 85Q168 75 194 87Q230 97 252 66Q222 80 180 75Q113 72 64 84Z"
        fill={wizard ? '#43216c' : '#363773'} stroke={brass} strokeWidth="2.5"/>
      <path d={star} transform="translate(166 70) scale(1.5)" fill={brass}/>
      <path d={star} transform="translate(166 70) scale(.77)" fill="#abffff"/>
      {wizard ? <>
        <ellipse cx="168" cy="40" rx="47" ry="8" transform="rotate(-7 168 40)" stroke="#ffdf93" strokeWidth="2" fill="none"/>
        <path d="M188 77Q213 121 238 80M222 41V58" stroke={brass} strokeWidth="1.6" fill="none"/>
        <path d="M188 77Q213 121 238 80" stroke="#7afcfa" strokeWidth="4" strokeLinecap="round" strokeDasharray="1 6" fill="none"/>
        <path d={star} fill={brass} transform="translate(222 58) scale(.65)"/>
      </> : <path d="M177 71Q197 38 238 42Q209 48 203 58L216 56Q209 68 177 71Z" fill={hair} stroke={brass}/>}
    </g>}
  </g>
}

function Illustration({ draft, assembling }: { draft: Loadout; assembling: boolean }) {
  return <svg className="v-kit-art" aria-hidden="true" viewBox="0 0 320 194">
    <defs>
      <linearGradient id="outfit-brass" x2=".9" y2=".32">
        <stop stopColor="#bb7541"/><stop offset=".4" stopColor="#fff3b5"/>
        <stop offset=".8" stopColor="#dc9956"/><stop offset="1" stopColor="#ffe7a1"/>
      </linearGradient>
      <linearGradient id="outfit-silver" x2=".6" y2="1">
        <stop stopColor="#8bafdd"/><stop offset=".46" stopColor="#effaff"/>
        <stop offset=".7" stopColor="#7e91c1"/><stop offset="1" stopColor="#435477"/>
      </linearGradient>
    </defs>
    <g transform="translate(160 105)" fill="none" stroke="#f6ce8f" opacity=".53">
      <circle r="79" strokeDasharray="1 4"/><circle r="86"/><circle r="90" strokeDasharray="44 6 1 6"/>
      <ellipse rx="145" ry="52" transform="rotate(-20)" strokeWidth=".65"/>
      <ellipse rx="145" ry="52" transform="rotate(20)" strokeWidth=".65"/>
      {[0, 45, 90, 135, 180, 225, 270, 315].map(a =>
        <path key={a} d="M0 -97L4 -86L0 -75L-4 -86Z" transform={'rotate(' + a + ')'} fill="#27294f"/>)}
    </g>
    {[[34, 69], [77, 35], [250, 134], [286, 87], [112, 137], [53, 115], [269, 163], [214, 149], [247, 32]].map(([x, y], i) =>
      <path key={x} d={star} fill={i % 2 ? '#ffe2a8' : '#c8eaff'} transform={'translate(' + x + ' ' + y + ') scale(' + (.33 + i % 3 * .2) + ')'}/>)}
    {assembling ? <Wand {...draft}/> : <Portrait {...draft}/>}
  </svg>
}

const emblems: Record<Loadout[Slot], [string, string]> = {
  travel: ['#a8a6ff', 'M4 24L9 7L16 4L23 7L28 24L20 22L16 28L12 22ZM9 7L16 14L23 7M16 14V28'],
  plate: ['#cbeaff', 'M4 8L11 4L16 8L21 4L28 8L29 14L24 15L22 25L16 29L10 25L8 15L3 14ZM4 8L11 10L8 15M28 8L21 10L24 15M9 18L16 22L23 18M16 8V27'],
  robe: ['#7ce3c1', 'M10 6L16 4L22 6L29 17L25 21L21 15L24 28H8L11 15L7 21L3 17ZM10 6L16 13L22 6M11 15H21M16 13V28'],
  none: ['#a8b7fe', 'M9 19Q14 1 26 10Q20 9 23 19M10 16Q16 18 22 16M3 22Q4 19 10 19Q16 21 23 19Q28 19 29 22C30 26 2 27 3 22Z'],
  wizard: ['#d3a8ff', 'M8 20Q14 4 17 4Q22 3 25 8L20 7L24 20M3 21Q16 18 29 21Q30 28 3 25ZM11 15Q16 18 22 15M16 12L17 9'],
  helm: ['#cbeaff', 'M6 17C5 0 27 0 26 17L23 27L19 23L20 17L16 21L12 17L13 23L9 27ZM6 12L2 8L4 15L10 16L16 12L22 16L28 15L30 8L26 12M16 12V5'],
  ash: [woods.ash, 'M5 26L22 4L27 8L8 28ZM9 21L12 23M12 17L16 19M15 13L20 15M18 9L23 11'],
  reed: [woods.reed, 'M6 28L19 4L23 6L9 29ZM10 18L16 21M16 10L21 13M14 20Q22 18 26 9Q17 11 14 20Z'],
  oak: [woods.oak, 'M6 26L12 14L12 8L15 7L16 10L22 3L27 8L17 17L10 29ZM17 16L23 7M9 20L13 23'],
  quartz: [stones.quartz, 'M7 11L16 2L25 11L23 22L16 30L9 22ZM16 2L12 12L16 30L20 12ZM7 11L12 12H20L25 11'],
  amber: [stones.amber, 'M6 10L17 4L26 10L28 20L18 28L9 25L4 18ZM11 12L17 9L22 13L19 21L13 20ZM6 10L11 12M26 10L22 13M18 28L19 21'],
  sapphire: [stones.sapphire, 'M4 12L10 5H22L28 12L16 28ZM4 12H28M10 5L11 12L16 28L21 12L22 5M11 12L16 5L21 12'],
  star: ['#ffda8a', 'M16 2L20 12L30 16L20 20L16 30L12 20L2 16L12 12ZM8 11L6 6L11 8M21 8L26 6L24 11M24 21L26 26L21 24M11 24L6 26L8 21'],
  crescent: ['#cddfff', 'M21 4A13 13 0 1 0 28 20A11 11 0 0 1 21 4ZM23 8L25 12L29 13L25 14L23 18L22 14L18 13L22 12Z'],
  sun: ['#ffbe69', 'M16 8A8 8 0 1 1 15.9 8ZM16 2V5M16 27V30M2 16H5M27 16H30M6 6L8 8M24 24L26 26M6 26L8 24M24 8L26 6'],
}

function Choices({ slot, draft, select }: { slot: Slot; draft: Loadout; select(value: Loadout): void }) {
  const items = catalog[slot]
  const chosen = items.find(item => item.id === draft[slot])!
  return <div className="v-kit-group" role="group" aria-label={slots[slot]}>
    <h3>{slots[slot]}<small>{chosen.detail}</small></h3>
    <div>
      {items.map(item => {
        const active = item.id === chosen.id
        const [tone, path] = emblems[item.id]
        return <div className="v-kit-item" key={item.id}>
          <button aria-pressed={active} aria-label={item.name}
            aria-description={item.detail + '，' + item.weight + ' 千克'} title={item.detail}
            onClick={() => select({ ...draft, [slot]: item.id })}>
            <svg viewBox="0 0 32 32" aria-hidden="true" stroke={item.id === 'ash' ? '#c0bdff' : tone}
              strokeLinejoin="round" strokeLinecap="round" fill={tone} fillOpacity=".26">
              <path d={path}/>
            </svg>
            <span>{item.name}</span>
            {active && <Check size={13}/>}
          </button>
          <small aria-hidden="true">{item.weight} kg</small>
        </div>
      })}
    </div>
  </div>
}

function Attributes({ info, stats, assembling }: { info: MenuProps['info']; stats: Stats; assembling: boolean }) {
  const current = info.stats
  function row(label: string, from: number, to: number, unit = '', lower = false, remaining?: number) {
    const changed = to !== from
    const icon = label === '生命' ? <Heart/> : label === '体力' ? <Footprints/> : label === '法力' ? <Gem/> : null
    return <div>
      <dt>{icon}{label}{remaining !== undefined && changed && '上限'}</dt>
      <dd>
        {!changed && remaining !== undefined && <span>{numberText(remaining)} / </span>}
        {changed && <span>{numberText(from)}<ArrowRight size={13} aria-label="变为"/></span>}
        <b data-result={changed ? (to < from) === lower ? 'up' : 'down' : undefined}>{numberText(to)}{unit}</b>
      </dd>
    </div>
  }
  const seconds = (ticks: number) => Math.round(ticks * STEP * 100) / 100
  return <dl className="v-kit-attributes">
    {assembling ? <>
      {row('魔杖重量', current.wandWeight, stats.wandWeight, ' kg', true)}
      {row('法力加成', current.manaBonus, stats.manaBonus, ' MP')}
      {row('单次上限', current.castLimit, stats.castLimit, ' MP')}
      {row('最大阵径', current.radius * 2, stats.radius * 2, ' m')}
      {row('间隔缩短', current.haste, stats.haste, '%')}
      {row('杖术间隔', seconds(current.staffTicks), seconds(stats.staffTicks), ' s', true)}
      {row('布阵间隔', seconds(current.groundTicks), seconds(stats.groundTicks), ' s', true)}
    </> : <>
      {row('生命', current.maxHealth, stats.maxHealth, '', false, info.health)}
      {row('体力', current.maxStamina, stats.maxStamina, '', false, info.stamina)}
      {row('法力', current.maxMana, stats.maxMana, '', false, info.mana)}
      {row('防御', current.defense, stats.defense)}
      {row('步行速度', current.walkSpeed, stats.walkSpeed, ' m/s')}
      {row('奔跑速度', current.runSpeed, stats.runSpeed, ' m/s')}
      {row('施法距离', current.reach, stats.reach, ' m')}
    </>}
    {row('法力消耗', current.manaRate, stats.manaRate, '%', true)}
  </dl>
}

function SpellLimits({ info, session, stats }: Pick<MenuProps, 'info' | 'session'> & { stats: Stats }) {
  const spell = info.spell
  const error = spellError(stats, spell, true)
  const blocked: string[] = [], staffOnly: string[] = []
  for (const item of session.book) {
    if (!item.program) continue
    if (spellError(stats, item, false)) blocked.push(item.title)
    else if (spellError(stats, item, true)) staffOnly.push(item.title)
  }
  return <div className="v-kit-note">
    <SpellGlyph slot={info.slot} spell={spell}/>
    <div>
      <strong>{spell.title} · 预留 {numberText(charge(spell.mana, stats.manaRate))} MP</strong>
      <p>法术上限 {numberText(spell.mana)} MP · 阵径 {spell.radius * 2} m</p>
      {error ? <p className="v-kit-warning">{error}</p> : <>
        {blocked.length > 0 && <p className="v-kit-warning">超过单次上限，无法施放 · {blocked.join('、')}</p>}
        {staffOnly.length > 0 && <p className="v-kit-warning">阵径过大，仅可用杖术 · {staffOnly.join('、')}</p>}
        {!blocked.length && !staffOnly.length && <p>单次上限按节省前的法力判断，阵径只限制布阵。</p>}
      </>}
    </div>
  </div>
}

export function Outfit({ info, session }: MenuProps) {
  const [draft, select] = useState(info.loadout)
  const [tab, chooseTab] = useState<'gear' | 'wand' | 'looks'>('gear')
  const assembling = tab === 'wand', dressing = tab === 'looks'
  const stats = derive(draft)
  const changes = allSlots.filter(slot => draft[slot] !== info.loadout[slot]).length
  const initial = allSlots.every(slot => draft[slot] === defaultLoadout[slot])
  const excess = stats.weight - stats.capacity
  const error = excess > 0 ? '超重 ' + numberText(excess) + ' kg，请减重' : info.equipError
  return <>
    <div className="v-kit-tabs" role="group" aria-label="配装方式">
      <button aria-pressed={tab === 'gear'} onClick={() => chooseTab('gear')}><Shirt size={17}/>穿戴装备</button>
      <button aria-pressed={assembling} onClick={() => chooseTab('wand')}><WandSparkles size={17}/>组装魔杖</button>
      {localWardrobe() && <button aria-pressed={dressing} onClick={() => chooseTab('looks')}><Palette size={17}/>更换外观</button>}
    </div>
    <div className="v-sheet v-kit" key={String(assembling)} data-wand={assembling}>
      {assembling ? <div className="v-kit-preview"><div><Illustration draft={draft} assembling/><h3>魔杖</h3></div></div> :
        <KksWardrobe draft={draft} dressing={dressing}><Illustration draft={draft} assembling={false}/></KksWardrobe>}
      {!dressing && <div className="v-kit-choices">
        {(assembling ? wand : wear).map(slot => <Choices slot={slot} key={slot} draft={draft} select={select}/>)}
        {assembling ? <SpellLimits info={info} session={session} stats={stats}/> :
          <div className="v-kit-note">
            <Shield size={24}/>
            <div>
              <strong>防御减伤 {Math.round(stats.defense / (100 + stats.defense) * 100)}%</strong>
              <p>防御可减轻魔法直击、爆炸、疾跑撞墙和反噬的伤害。</p>
              <p>负重越大，奔跑越费体力。步行或停下可恢复体力。</p>
            </div>
          </div>}
        <details className="v-kit-comparison">
          <summary>查看{assembling ? '魔杖' : '角色'}属性</summary>
          <Attributes info={info} stats={stats} assembling={assembling}/>
        </details>
      </div>}
    </div>
    <footer className="v-kit-actions">
      <div className="v-kit-weight" data-over={excess > 0}>
        <span><Scale size={15}/>总负重 <b>{stats.weight} / {stats.capacity} kg</b></span>
        <i><span style={{ width: Math.min(100, 100 * stats.weight / stats.capacity) + '%' }}/></i>
      </div>
      <p role="status" className={error ? 'v-kit-warning' : ''}>
        {error || (changes ? '暂选 ' + changes + ' 项，应用后生效' : dressing ? '搭配可单独保存' : '选中装备可预览变化')}
      </p>
      <button disabled={initial} onClick={() => select(defaultLoadout)}><RotateCcw size={15}/>恢复初始配装</button>
      <button className="v-kit-apply" disabled={!!error || !changes} onClick={() => session.equip(draft)}>
        <Check size={16}/>应用配装
      </button>
    </footer>
  </>
}
