import type { AirProgress } from './objectives/airplay'

export function airplayHint(run: AirProgress, slot: number, active: boolean) {
  if (run.outcome) return (run.broken ? '房屋受损' : '结构完好') + ' · 峰值气流 ' + run.peakSpeed.toFixed(1) + ' m/s'
  if (run.ready && run.sealed) return slot === 1 ? '挥杖击穿窗下墙板，也可切回启扉。' : '挥杖开右窗泄压，或用破风击穿墙板。'
  if (run.ready) return '保持通风 · ' + (run.streak / 60).toFixed(1) + ' / 1.5 s'
  if (run.streak) return '保持密闭 · 蒸制 ' + (run.streak / 60).toFixed(1) + ' / 1.5 s'
  if (run.window) return '用启扉关闭右窗，防止漏汽。'
  if (run.sealed) return active ? '密闭加热中，等表压达到 450 Pa。' : '挥杖重开左门，再用启扉布阵加热。'
  if (active) return '用启扉挥杖关左门，地阵将自动加热。'
  if (slot === 1) return '蒸制前勿破墙。切回启扉，在屋内布阵。'
}

export function AirplayStats({ run }: { run: AirProgress }) {
  return <>
    <p>用第 1 格启扉，从敞开的左门向室内布阵，再挥杖关门。密闭后，蒸汽至少 40 g、表压在 450 至 1,500 Pa 之间，连续保持 1.5 秒完成蒸制。</p>
    <p>再挥杖开右窗，或用第 2 格破风击穿窗下墙板。通风后让压差小于 100 Pa、氧气至少 18%，保持 1.5 秒。也可直接点击门窗与墙板选择目标。</p>
    <p className="v-stats">室温 {run.temperatureC.toFixed(1)}°C　氧气 {(100 * run.oxygen).toFixed(1)}%　蒸汽 {(1000 * run.steamKg).toFixed(1)} g<br/>
      峰值表压 {Math.round(run.peakPa)} Pa　峰值气流 {run.peakSpeed.toFixed(1)} m/s　破损 {run.broken} 处</p>
  </>
}
