import { memo, type CSSProperties } from 'react'
import type { Inscription } from './grimoire'
import type { FieldState } from './session'
import { houses, stalls, trees } from './village/map'

const points = (count: number) => Array.from({ length: count }, (_, i) => i * 360 / count)
const star = 'M0 -13 Q1 -2 10 0 Q1 2 0 13 Q-1 2 -10 0 Q-1 -2 0 -13'
const glyphs = [
  <g key="flare" transform="rotate(26)">
    <path d="M-7 7Q-18 3 -17 -15Q-10 -9 -3 -9M7 7Q18 3 17 -15Q10 -9 3 -9M-4 10L0 20L4 10"/>
    <path d={star} fill="currentColor" stroke="none" transform="scale(1.32)"/>
    <path d="M0 -20V-16M-16 9L-12 7M16 9L12 7"/>
  </g>,
  <g key="ward">
    <ellipse rx="19" ry="8" transform="rotate(-34)"/>
    <ellipse rx="19" ry="8" transform="rotate(34)"/>
    <path d={star} fill="currentColor" stroke="none" transform="scale(.8)"/>
    <path d="M-5 -13L0 -19L5 -13M5 13L0 19L-5 13"/>
  </g>,
  <g key="flower">
    {points(6).map(angle => <path key={angle} d="M0 -4Q-9 -11 0 -19Q9 -11 0 -4Z" transform={'rotate(' + angle + ')'}/>)}
    <circle r="3" fill="currentColor"/><circle r="12" strokeDasharray="2 11" opacity=".6"/>
  </g>,
  <g key="rain">
    <path d="M-15 15Q-21 10 -14 3L4 -13L-2 1L12 -7L-3 13Q-10 21 -15 15Z"/>
    <path d={star} fill="currentColor" stroke="none" transform="translate(-9 9) scale(.65)"/>
    <path d="M-17 -3L-8 -13M4 15L16 2M7 11L12 10M7 -2L19 -16"/>
    <path d={star} fill="currentColor" stroke="none" transform="translate(13 -12) scale(.53)"/>
  </g>,
  <g key="eclipse">
    <path d="M6 -16A16.7 16.7 0 1 0 16 5A14.4 14.4 0 0 1 6 -16Z" fill="currentColor" fillOpacity=".5"/>
    <circle cx="7" cy="-6" r="6"/><path d={star} transform="translate(7 -6) scale(.34)" fill="currentColor"/>
    <path d="M-19 11Q-3 10 16 -17 M-15 16Q-1 12 18 -10" strokeWidth="1"/>
    <circle r="1.5" cx="-13" cy="2" fill="currentColor"/>
  </g>,
  <g key="graph">
    <path d="M0 -19L17 -9V9L0 19L-17 9V-9Z M0 -14L13 8H-13Z M0 14L13 -8H-13Z"/>
    <circle r="3.2" fill="currentColor"/>
  </g>,
]

export const SpellGlyph = memo(function SpellGlyph({ slot, spell }: { slot: number; spell: Inscription }) {
  return <span className="v-glyph" style={{ '--tone': spell.tint } as CSSProperties} aria-hidden="true">
    <svg viewBox="-25 -25 50 50" fill="none" stroke="currentColor" strokeLinejoin="round" strokeLinecap="round">
      <circle r="23" opacity=".34" strokeWidth=".8" strokeDasharray="16 3 1 3"/>
      {glyphs[slot]}
    </svg>
  </span>
})

const mapBase = <g>
  <circle r="24.8" fill="#162939"/>
  <g stroke="#6c8385" opacity=".61" fill="none" strokeWidth="2.7">
    <path d="M0 -25V-5M-2 -4L-16 -8L-22 -4M-5 0L-22 -6M2 -5L15 -13L21 -10M5 2L13 6L23 0M0 5L0 12L-13 13L-16 18M0 12L3 24M1 10L14 12L17 17M-13 -22L-14 15M13 -22L14 9"/>
    <circle r="6.95" fill="#3b5162" strokeWidth=".6"/>
    <circle r="5.9" strokeWidth=".3"/>
  </g>
  {trees.map(([x,z], i) => <g key={i}>
    <circle cx={x} cy={z} r="1.55" fill={i % 3 === 0 ? '#ac7882' : '#507d76'}/>
    <circle cx={x - .32} cy={z - .31} r=".86" fill={i % 3 === 0 ? '#d2a0a5' : '#699e86'}/>
  </g>)}
  {[...houses, ...stalls].map((b,i) => <g key={i} transform={'translate(' + b.x + ' ' + b.z + ') rotate(' + (-b.yaw * 180 / Math.PI) + ')'}>
    <rect x={-b.halfX} y={-b.halfZ} width={b.halfX * 2} height={b.halfZ * 2} rx=".34"
      fill={i >= houses.length ? '#ca8659' : '#456384'} stroke="#dec694" strokeWidth=".22"/>
    <path d={'M-' + b.halfX + ' 0h' + b.halfX * 2} stroke="#adadac" strokeWidth=".3"/>
  </g>)}
</g>

export function Compass({ info }: { info: FieldState }) {
  const { position: p, progress, circles, facing, yaw } = info
  return <svg className="v-compass" viewBox="-30 -30 60 60" aria-hidden="true">
    <defs>
      <clipPath id="v-map-mask"><circle r="24.65"/></clipPath>
      <linearGradient id="v-bezel" x2="0" y2="1">
        <stop stopColor="#fff3c9"/><stop offset=".42" stopColor="#b18351"/>
        <stop offset=".74" stopColor="#ffdba1"/><stop offset="1" stopColor="#cc9760"/>
      </linearGradient>
    </defs>
    <circle r="27" fill="#101b30" stroke="url(#v-bezel)" strokeWidth=".6"/>
    <g clipPath="url(#v-map-mask)">
      {mapBase}
      <path d="M0 0L-5 -9Q0 -12 5 -9Z" fill="#b9f8ff" opacity=".28"
        transform={'translate(' + p.x + ' ' + p.z + ') rotate(' + (-facing * 180 / Math.PI) + ')'}/>
      {circles.map((pt, i) => <circle key={i} cx={pt.x} cy={pt.z} r="1.9" fill="#9bb4ff3b" stroke="#b3bcff" strokeWidth=".47"/>)}
      {progress.marks.map(({ position, done, primary }, i) => <path key={i} transform={'translate(' + position.x + ' ' + position.z + ')'}
        d="M0 -1.65L1.28 0L0 1.65L-1.28 0Z" stroke="#392e36" strokeWidth=".32" fill={done ? '#68f3c2' : primary ? '#ffda70' : '#dce4ef'}/>)}
      <g transform={'translate(' + p.x + ' ' + p.z + ') rotate(' + (-yaw * 180 / Math.PI) + ')'}>
        <path d="M0 -2.5L1.72 1.85L0 1L-1.72 1.85Z" fill="#f3ffff" stroke="#234362" strokeWidth=".45" strokeLinejoin="round"/>
      </g>
    </g>
    <circle r="24.65" fill="none" stroke="#e9c598" strokeWidth=".27"/>
    {points(48).map((angle,i) => <path key={angle} d={'M0 25.1V' + (i%4 === 0 ? 26.55 : 25.9)}
      stroke="#f8d496" strokeWidth=".27" transform={'rotate(' + angle + ')'}/>)}
    <path d="M0 -29L3 -25L0 -21L-3 -25Z" fill="#172136" stroke="#f8d496" strokeWidth=".3"/>
    <text x="0" y="-23.96" textAnchor="middle" fontFamily="serif" fontWeight="bold" fontSize="3.5" fill="#ffe6a8">N</text>
    <path d={star} fill="#ffdda6" transform="translate(0 26.5) scale(.19)"/>
  </svg>
}

export function CircleGlyph({ staff = false }: { staff?: boolean }) {
  return <svg viewBox="-24 -24 48 48" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {staff ? <g transform="rotate(41)">
      <path d="M-1.2 5V25L0 27L1.2 25V5M-3 5H3L4 2H-4Z"/>
      <circle cy="-8" r="9.5"/><circle cy="-8" r="12.5" strokeWidth=".9" strokeDasharray="11 2"/>
      <path d={star} fill="currentColor" transform="translate(0 -8) scale(.55)"/>
      <path d="M0 -20V-24M-14 -8H-17M14 -8H17"/>
    </g> : <>
      <ellipse rx="21" ry="8" cy="8"/><ellipse rx="16" ry="5" cy="8" strokeWidth="1"/>
      <path d="M0 -20L6 -9L0 2L-6 -9Z M-5 3L0 10L5 3"/>
      <path d={star} transform="translate(13 -6) scale(.37)" fill="currentColor"/>
      <path d={star} transform="translate(-14 -2) scale(.29)" fill="currentColor"/>
    </>}
  </svg>
}
