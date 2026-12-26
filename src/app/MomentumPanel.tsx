import { bodyLabel, magicReading, type Session } from './experiment'
import { energy, materialNames, percent, stateOf, temperature } from './matterReading'
import { format } from './ui'

export function MomentumPanel({ session }: { session: Session }) {
  const { frame, selected, budget, runtime } = session
  const { magic, matter } = frame
  if (!magic) return <p className="debug-empty">当前帧还没有动量与伤害记录。</p>
  const { x, y, z } = selected.velocity
  const p = magic.physics
  const hits = frame.bodies.filter(body => (body.damage ?? 0) > 0)
  return <>
    <dl className="momentum-stats" aria-label="本次施法">
      <div title="本次施法中单个召唤物的最大动量">
        <dt>峰值动量</dt><dd>{magicReading(magic.peakMomentum)} <small>kg·m/s</small></dd>
      </div>
      <div title="超出基础费用的预付款，可以抵扣同一召唤物后续的操控费用">
        <dt>发射预付</dt><dd>{format(magic.launchMana)} <small>MP</small></dd>
      </div>
      <div><dt>注能消耗</dt><dd>{format(magic.chargedMana)} <small>MP</small></dd></div>
      <div title="包含生成、维持、加速、注能、加热和传热在内的全部消耗">
        <dt>总耗魔</dt><dd>{format(budget.mana - runtime.mana)} <small>MP</small></dd>
      </div>
      <div><dt>爆炸次数</dt><dd>{format(magic.explosions)}</dd></div>
      <div><dt>最近爆炸半径</dt><dd>{magic.explosions ? <>{magicReading(magic.lastRadius)} <small>m</small></> : '—'}</dd></div>
      <div><dt>受伤目标</dt><dd>{hits.length} <small>个</small></dd></div>
      <div><dt>总伤害</dt><dd>{magicReading(magic.totalDamage)}</dd></div>
    </dl>
    {selected.material && <div role="group" aria-label="所选材料" className="momentum-body matter-readout">
      <b>{materialNames[selected.material]} #{selected.handle.id} · {stateOf(selected)}</b>
      {selected.temperatureC !== undefined && <strong>{temperature(selected.temperatureC)}</strong>}
      {selected.material === 'Wood' ? <>
        <span>{selected.burning ? '燃烧中' : '未燃烧'}</span>
        {selected.fuelFraction !== undefined && <span>剩余燃料 {percent(selected.fuelFraction)}</span>}
      </> : selected.meltFraction !== undefined && <span>熔化 {percent(selected.meltFraction)}</span>}
      {selected.integrity !== undefined && <span>完整度 {percent(selected.integrity)}</span>}
      {!!selected.vaporFraction && <span>汽化 {percent(selected.vaporFraction)}</span>}
      {!!selected.stressPa && <span>拉应力 {(selected.stressPa / 1e6).toFixed(2)} MPa</span>}
      {selected.flowing && <span>地表水 {((selected.massKg ?? 0) * 1000).toFixed(1)} g</span>}
      {selected.fragment && <span>碎片</span>}
    </div>}
    {matter && <div className="momentum-body" role="group" aria-label="材料收支">
      <b title="各次召唤的基础费用与成形、抬升、制冷所需魔力之和">生成费用 {format(matter.creationMana)} MP</b>
      {!!matter.formationJ && <span>成形 {energy(matter.formationJ)}</span>}
      {!!matter.liftJ && <span>抬升 {energy(matter.liftJ)}</span>}
      {!!matter.coolingJ && <span>制冷 {energy(matter.coolingJ)}</span>}
      {!!matter.fuelImportedJ && <span>带入燃料 {energy(matter.fuelImportedJ)}</span>}
      {!!matter.fuelImportedJ && <span>木料库存 {(matter.fuelStockJ / 14e6).toFixed(2)} kg</span>}
      {!!matter.removedHeatJ && <span>回收带走 {energy(matter.removedHeatJ)}</span>}
      {!!matter.heatingJ && <span>加热 {energy(matter.heatingJ)}</span>}
      {!!matter.transferJ && <span>法术传热 {energy(matter.transferJ)}</span>}
      {!!matter.contactJ && <span>接触传热 {energy(matter.contactJ)}</span>}
      {!!matter.impactJ && <span>撞击生热 {energy(matter.impactJ)}</span>}
      {!!matter.chemicalJ && <span>燃料放热 {energy(matter.chemicalJ)}</span>}
      {!!matter.ambientJ && <span>{matter.ambientJ < 0 ? '从环境吸热' : '向环境散热'} {energy(Math.abs(matter.ambientJ))}</span>}
      {!!matter.vaporJ && <span>汽化潜热 {energy(matter.vaporJ)}</span>}
      {!!matter.evaporatedKg && <span>已汽化 {(matter.evaporatedKg * 1000).toFixed(2)} g</span>}
      {!!matter.escapedSteamKg && <span>逸出蒸汽 {(matter.escapedSteamKg * 1000).toFixed(2)} g</span>}
      {!!matter.oxygenUsedKg && <span>耗氧 {(matter.oxygenUsedKg * 1000).toFixed(2)} g</span>}
      {!!matter.gasWorkJ && <span>膨胀做功 {energy(matter.gasWorkJ)}</span>}
      {!!matter.ignitions && <span>引燃 {matter.ignitions} 次</span>}
      {!!matter.melts && <span>完全熔化 {matter.melts} 次</span>}
      {!!matter.fractures && <span>破裂 {matter.fractures} 次</span>}
    </div>}
    {p && <div className="momentum-body" aria-label="物理收支">
      <b>杖端净反冲 {magicReading(Math.hypot(p.recoil.x, p.recoil.y, p.recoil.z))} N·s</b>
      <span>场与地面 {magicReading(Math.hypot(p.support.x, p.support.y, p.support.z))} N·s</span>
      <span>输入正功 {magicReading(p.workJ)} J</span>
      <span>弹体风阻耗散 {magicReading(p.dragJ)} J</span>
      <span>靶体吸热 {magicReading(p.deliveredJ)} J</span>
      <span>冲击波做功 {magicReading(p.pressureJ)} J</span>
      <span>注能损失 {magicReading(p.dissipatedJ)} J</span>
      {!!p.ventedJ && <span>回收余热 {magicReading(p.ventedJ)} J</span>}
    </div>}
    <div className="momentum-body">
      <b>已选 · {bodyLabel(selected)}</b>
      <span>质量 {selected.massKg ? selected.massKg + ' kg' : '固定或运动学'}</span>
      <span>动能 {magicReading(selected.kineticJ)} J</span>
      <span>{selected.temperatureC === undefined ? '余热' : '相对焓'} {magicReading(selected.thermalJ)} J</span>
      <span>速度 {magicReading(Math.hypot(x, y, z))} m/s</span>
      <span>动量 {magicReading(selected.momentum)} kg·m/s</span>
      <span>名义注能 {selected.charge ?? '—'} MP</span>
      <span>承伤 {magicReading(selected.damage)}</span>
    </div>
    {hits.length ? <dl className="momentum-hits" aria-label="各目标累计承伤">
      {hits.map(body => <div key={body.handle.id}>
        <dt>{bodyLabel(body)}</dt><dd>{magicReading(body.damage)}</dd>
      </div>)}
    </dl> : <p className="momentum-hint">尚无目标受伤。可在试验场选中物体，查看它的实时读数。</p>}
  </>
}
