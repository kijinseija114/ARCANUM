import type {CSSProperties} from 'react'
import type {FieldState} from './session'
import {artName,arts,artTint,type Art} from './touchSpells'
import './hand.css'

export function Rune({art}:{art:Art}) {
  return <svg viewBox="-25 -25 50 50" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
    {art==='heat'?<>
      <path d="M-6 16C-22 7 -7 -1 -9 -11Q-4 -8 -5 -4C3 -10 3 -16 1 -20C12 -14 13 -4 11 0L15 -5Q20 10 6 16"/>
      <path fill="currentColor" fillOpacity=".48" d="M0 18C-9 13 -2 4 3 -4C2 6 12 8 0 18Z"/>
    </>:art==='cold'?<>
      {[0,60,120,180,240,300].map(i=><path key={i} transform={'rotate('+i+')'} d="M0 -6V-20M-4 -16L0 -12L4 -16M-5 -8L0 -6L5 -8"/>)}
      <path d="M0 -6L5 0L0 6L-5 0Z" fill="currentColor" fillOpacity=".46"/>
    </>:<>
      <path d="M-19 3C-8 4 -7 -9 3 -7C12 -5 17 -9 13 -14C10 -18 4 -15 5 -12M-16 10C-9 10 -6 1 5 1Q15 1 19 -5"/>
      <path d="M-10 15Q-3 7 5 8C14 9 12 19 5 16M-16 -5L-6 -14Q-7 -7 -16 -5Z" fill="currentColor" fillOpacity=".48"/>
    </>}
  </svg>
}

export function HandBelt({info,choose}:{info:FieldState;choose:(a:Art)=>void}) {
  const art=info.art!
  const hint=info.hint
  return <div className="v-hand" aria-label="直接施法" role="group" data-gesture={info.gesture}>
    {arts.map(a=><button key={a} onClick={()=>choose(a)} aria-label={artName[a]} aria-pressed={a===art}
      onPointerDown={e=>{if(e.pointerType==='touch' && !e.isPrimary){e.preventDefault();choose(a)}}}
      title={info.region==='village'?undefined:artName[a]+' · 右键或 Z 切换'} style={{'--ink':artTint[a]} as CSSProperties}>
      <i><Rune art={a}/></i><span>{artName[a]}</span>
    </button>)}
    {info.region!=='village' && <kbd>Z</kbd>}
    {!info.charging && !info.gesture && !info.notice && !info.door && hint &&
      <div className="v-dwell">{hint}</div>}
  </div>
}
