import type { Opcode } from '../contracts'
import { TAU, coord, north, point, polygon } from './layout'

// Each glyph is an independent stroke drawing in a 20 × 20 square.
export const glyphs: Record<Opcode, string> = {
  CONST: 'M0-9 6 0 0 9-6 0ZM0-4V4',
  LOAD: 'M-7-7 0-2 7-7M0-2V9M-5 1 0 5 5 1',
  STORE: 'M-7 7 0 2 7 7M0 2V-9M-5-1 0-5 5-1',
  NEG: 'M-8 0H8M0-7-4 0 0 7',
  NOT: 'M0-9V2M-3 6 0 3 3 6 0 9Z',
  ADD: 'M-7 0H7M0-8V8M-4-4Q0-8 4-4',
  SUB: 'M-8 0H8M-4 4Q0 8 4 4',
  MUL: 'M-6-6 6 6M-6 6 6-6M0-9V9',
  DIV: 'M-7 7 7-7M-7-5-5-7-3-5-5-3ZM3 5 5 3 7 5 5 7Z',
  MOD: 'M-7-5 0-9 7-5 0 0 7 5 0 9-7 5 0 0Z',
  EQ: 'M-7-3H7M-7 3H7M0-8V-3M0 3V8',
  NE: 'M-7-3H7M-7 3H7M-4 8 4-8',
  LT: 'M6-7-6 0 6 7M-6 0H2',
  LE: 'M5-8-6-2 5 4M-6 7H6',
  GT: 'M-6-7 6 0-6 7M6 0H-2',
  GE: 'M-5-8 6-2-5 4M-6 7H6',
  AND: 'M-7 6 0-7 7 6M-5-6 0 2 5-6',
  OR: 'M-7-6 0 7 7-6M-5 6 0-2 5 6',
  ARRAY: 'M-3-7H-7V7H-3M3-7H7V7H3M0-4V4',
  GET: 'M-6-7V7H6V-7M0-8V3M-3 0 0 3 3 0',
  SET: 'M-6 7V-7H6V7M0 8V-3M-3 0 0-3 3 0',
  LEN: 'M-7-5V5M-7 0H7M7-5V5M0-3V3',
  PUSH: 'M-7-7V7H7V-7M-3-2H3M0-6V2',
  FIELD: 'M-6-7 5 0-6 7ZM4 0H9M-1-8V8',
  BUILTIN: 'M0-9 8 5H-8ZM0-2V9M-4 0H4',
  HOST: 'M0-9 7-4V4L0 9-7 4V-4ZM-7-4 0 0 7-4M0 0V9',
  CALL: 'M-7 0 0-8 7 0 0 8ZM-7 0H7M0-8V8',
  FORK: 'M0 9V-1L-7-8M0-1 7-8M-7-2V-8H-1M1-8H7V-2',
  JOIN: 'M0-9V1L-7 8M0 1 7 8M-7 2V8H-1M1 8H7V2',
  WAIT: 'M-6-8H6L-6 8H6ZM-7-8H7M-7 8H7',
  SUBSCRIBE: 'M0-9 3-3 9 0 3 3 0 9-3 3-9 0-3-3ZM0-2V2',
  UNSUBSCRIBE: 'M-7-7 7 7M0-9 3-3 9 0 3 3 0 9-3 3-9 0-3-3Z',
  JUMP: 'M-8 0H7M0-7 7 0 0 7M-6-5-1 0-6 5',
  BRANCH: 'M0 9V2L-6-4M0 2 6-4M-6 1V-7H-1M1-7H6V1',
  RET: 'M-6-7V7M7-7V0H-2M2-5-3 0 2 5',
}

function times(n: number, draw: (i: number) => string) {
  return Array.from({ length: n }, (_, i) => draw(i)).join('')
}
function ticks(n: number, r: number, length: (i: number) => number) {
  return times(n, i => {
    const angle = TAU * i / n
    return 'M' + point(r, angle) + 'L' + point(r - length(i), angle)
  })
}
const star = (r: number, points: number, step: number, angle = north) =>
  '<polygon points="' + polygon(r, points, angle, step) + '"/>'
const rim = (r: number, width: number, opacity = 1, dash?: string) =>
  `<circle cx="500" cy="500" r="${r}" stroke-width="${width}" opacity="${opacity}"${dash ? ' stroke-dasharray="' + dash + '"' : ''}/>`

export function definitions(id: string) {
  return `<defs>
    <linearGradient id="${id}-gold" x1="0" y1="0" x2=".8" y2="1">
      <stop stop-color="#ae6d31"/><stop offset=".23" stop-color="#fff0b7"/>
      <stop offset=".43" stop-color="#db923d"/><stop offset=".67" stop-color="#ffdb85"/>
      <stop offset=".87" stop-color="#bd7737"/><stop offset="1" stop-color="#ffda8a"/>
    </linearGradient>
    <radialGradient id="${id}-aura">
      <stop stop-color="#fff7cc"/><stop offset=".16" stop-color="#ffdc87" stop-opacity=".9"/>
      <stop offset=".43" stop-color="#ffac38" stop-opacity=".28"/><stop offset="1" stop-color="#ff932c" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="${id}-sky">
      <stop stop-color="#d5ffff" stop-opacity=".94"/><stop offset=".25" stop-color="#38cfff" stop-opacity=".58"/>
      <stop offset="1" stop-color="#1987e0" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="${id}-halo">
      <stop offset=".74" stop-color="#f4a646" stop-opacity="0"/>
      <stop offset=".867" stop-color="#f4a646" stop-opacity=".12"/>
      <stop offset="1" stop-color="#f4a646" stop-opacity="0"/>
    </radialGradient>
  </defs>`
}

export function foundation(id: string) {
  return `<g class="arc-foundation" fill="none">
    <circle cx="500" cy="500" r="498" fill="url(#${id}-halo)"/>
    <g stroke="#eab55d" stroke-width="1.45" opacity=".52">
      ${star(398, 12, 5)}${star(392, 12, 5)}
    </g>
    <g stroke="#c39956" stroke-width="1.1" opacity=".53">
      ${star(398, 6, 1)}${star(398, 6, 1, 0)}${star(396, 4, 1)}${star(396, 4, 1, north / 2)}
    </g>
    <g stroke="#e6af60" opacity=".5" stroke-width="1.2" stroke-dasharray="3 8">
      <path d="${ticks(12, 395, () => 300)}"/>
    </g>
  </g>`
}

// Engraved outer band. One decorative seal per hour and one long mark for
// every five minutes. No text, font, image URL or filter dependencies.
export function bezel(id: string) {
  const hours = times(12, i => {
    const size = i % 3 === 0 ? 1.14 : 0.83
    return `<g transform="rotate(${i * 30} 500 500) translate(500 69) scale(${size})">
      <path d="M-39 0Q-18-7 0-27Q18-7 39 0Q18 7 0 27Q-18 7-39 0Z" fill="#101627" stroke="#e3ad58" stroke-width="1.8"/>
      <path d="M-28 0 0-19 28 0 0 19Z" stroke="#ffdc8c" stroke-width="1.4"/>
      <circle r="13" stroke="#d3994a" stroke-width="1.5"/>
      <path d="M0-27 3-4 25 0 3 4 0 27-3 4-25 0-3-4Z" fill="#ffd378"/>
      <circle r="26" fill="url(#${id}-aura)"/>
      <circle r="3" fill="#fffde0"/>
    </g>`
  })
  const flourishes = times(12, i =>
    `<g transform="rotate(${i * 30 + 15} 500 500) translate(500 69)">
      <path d="M-82 6Q-53-10-18-3L0-13 18-3Q53-10 82 6M-82 6Q-38-4-19 5L0 15 19 5Q38-4 82 6M-70-4Q-61-11-40-9M70-4Q61-11 40-9"/>
      <path d="M0-20 5-2 21 2 5 6 0 22-5 6-21 2-5-2ZM-49-6-43 2-49 10-55 2ZM49-6 43 2 49 10 55 2Z" fill="#172134"/>
      <path d="M0-8V12M-7 2H7" stroke="#ffecbf"/>
      <circle cx="-30" cy="0" r="2.6" fill="#ffdb84"/><circle cx="30" cy="0" r="2.6" fill="#ffdb84"/>
    </g>`)
  return `<g class="arc-bezel" fill="none">
    <g stroke="url(#${id}-gold)">
      ${rim(475, 2.2)}${rim(468.5, 1.2)}${rim(454, 2.4)}${rim(449, 1.1, 0.68)}
      ${rim(409, 1.4)}${rim(403, 3.5)}${rim(396, 1.2)}
      <path d="${ticks(288, 468, i => i % 6 === 0 ? 14 : i % 2 === 0 ? 10 : 6)}" stroke-width="2"/>
    </g>
    <g stroke="#e4ad59" stroke-width="1.85">${flourishes}</g>
    ${hours}
    ${times(12, i => `<g transform="rotate(${i * 30} 500 500)">
      <path d="M488 32 500 14 512 32 500 47Z" fill="#33283a" stroke="#ffc766" stroke-width="2"/>
      <path d="M500 17 504 31 500 43 496 31Z" fill="#ffdf98"/>
      <path d="M478 95 500 117 522 95 500 105Z" fill="#edb35a"/>
      <circle cx="500" cy="100" r="24" fill="url(#${id}-aura)"/>
    </g>`)}
  </g>`
}

export function compass(id: string) {
  return `<g class="arc-compass" fill="none">
    <circle cx="500" cy="500" r="101" fill="#091322" fill-opacity=".88"/>
    <circle cx="500" cy="500" r="114" fill="url(#${id}-sky)" opacity=".65"/>
    <g stroke="url(#${id}-gold)">
      ${rim(102, 2.6)}${rim(96, 1.1)}${rim(84, 2)}${rim(72, 1.6)}${rim(49, 2)}
      <path d="${ticks(96, 95, i => i % 4 === 0 ? 11 : 5)}" stroke-width="1.95"/>
      ${star(81, 8, 3)}${star(76, 8, 3, north / 2)}
    </g>
    ${times(8, i => `<g transform="rotate(${coord(i * 45)} 500 500) translate(500 500) scale(${i % 2 ? 0.68 : 1})">
      <path d="M-14-34 0-115 14-34 0-17Z" stroke="#ffd079" fill="#442e1f" stroke-width="2"/>
      <path d="M0-115 13-34 0-17Z" fill="#f7b34c"/>
      <path d="M0-115V-19M-14-34 0-43 14-34" stroke="#fff4be" stroke-width="2.3"/>
      <circle cy="-101" r="14" fill="url(#${id}-aura)"/>
    </g>`)}
    <circle cx="500" cy="500" r="43" fill="#11182a" stroke="#ffe59d" stroke-width="1.8"/>
    <circle cx="500" cy="500" r="81" fill="url(#${id}-sky)"/>
    <g transform="translate(500 500)">
      <path d="M0-46 26 0 0 46-26 0Z" fill="#277bb0" stroke="#d1faff" stroke-width="2"/>
      <path d="M0-46-26 0-5-5 26 0Z" fill="#a7f8ff"/>
      <path d="M0 46-5-5 26 0Z" fill="#4be4ff"/>
      <path d="M0-46-5-5 0 46 6-5Z" fill="#e1feff"/>
      <path d="M-41 0-5-4 0-29 5-4 41 0 5 4 0 31-5 4Z" fill="#fff"/>
    </g>
  </g>`
}
