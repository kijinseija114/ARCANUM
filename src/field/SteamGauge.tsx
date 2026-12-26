import { steamRules, type SteamProgress } from './objectives/steam'

export function steamHint(run: SteamProgress, slot: number) {
  const c = run.chamber
  if (!c) return
  if (run.outcome === 'ruptured') return '破裂时舱壁应力 ' + (c.stressPa / 1e6).toFixed(2) + ' MPa'
  if (run.outcome === 'depleted') return '舱内氧气 ' + (c.oxygen * 100).toFixed(1) + '% · 低于 17%'
  if (run.outcome) return '蒸汽 ' + (c.steamKg * 1000).toFixed(1) + ' g · ' + run.mana + ' MP'
  if (c.oxygen < .18) return '舱内氧气 ' + (c.oxygen * 100).toFixed(1) + '%，暂停加热。'
  if (run.gaugePa > steamRules.highPa) return '压力过高！停火，开阀或用汽鸣布阵。'
  if (run.streak) return '暂停加热 · 稳压 ' + (run.streak / 60).toFixed(1) + ' / 4 s'
  if (slot === 1) return c.valve > 0 ? '挥杖关阀，切回汽鸣加热。' : '挥杖开阀 · 布阵小火补热'
  if (c.valve < .02) return '挥杖加热，进入绿区后停手。'
}

export function SteamGauge({ run }: { run: SteamProgress }) {
  const c = run.chamber
  if (!c) return null
  const ratio = (pa: number) => Math.max(0, Math.min(100, 100 * pa / c.burstPa)) + '%'
  return <span className="v-pressure" role="img" aria-label={'目标表压 8 至 12 千帕，破裂阈值 ' + c.burstPa / 1000 + ' 千帕'}>
    <span>8–12</span>
    <span className="v-pressure-track" aria-hidden="true">
      <i style={{ left: ratio(steamRules.lowPa), right: ratio(c.burstPa - steamRules.highPa) }}/>
      <b style={{ left: ratio(run.gaugePa) }}/>
    </span>
    <span>{c.burstPa / 1000} kPa</span>
  </span>
}

export function SteamStats({ run }: { run: SteamProgress }) {
  const c = run.chamber
  if (!c) return null
  return <>
    <p>先用汽鸣布阵调阀，再挥杖给水加热。进入 8 至 12 kPa 的绿区后停手。也可以用旋阀手动开关阀门，或布阵小火补热。表压越接近 10 kPa、舱体越完好、消耗越低，得分越高。</p>
    <p className="v-stats">表压 {(run.gaugePa / 1000).toFixed(2)} kPa　破裂阈值 {c.burstPa / 1000} kPa　完好度 {Math.round(c.integrity * 100)}%<br/>
      舱温 {c.temperatureC.toFixed(1)}°C　蒸汽 {(c.steamKg * 1000).toFixed(1)} g　氧气 {(c.oxygen * 100).toFixed(1)}%<br/>
      阀门 {Math.round(c.valve * 100)}%　排气 {(c.outflowKgS * 1000).toFixed(1)} g/s　应力 {(c.stressPa / 1000).toFixed(1)} kPa</p>
  </>
}
