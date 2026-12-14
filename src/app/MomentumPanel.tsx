import { bodyLabel, magicReading, type Session } from './experiment'
import { format } from './ui'

export function MomentumPanel({ session }: { session: Session }) {
  const { frame, selected, budget, runtime } = session
  const { magic } = frame
  if (!magic) return <p className="debug-empty">当前帧还没有动量与伤害记录。</p>
  const { x, y, z } = selected.velocity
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
      <div title="包含召唤、维持、加速和注能在内的全部消耗">
        <dt>总耗魔</dt><dd>{format(budget.mana - runtime.mana)} <small>MP</small></dd>
      </div>
      <div><dt>爆炸次数</dt><dd>{format(magic.explosions)}</dd></div>
      <div><dt>最近爆炸半径</dt><dd>{magic.explosions ? <>{magicReading(magic.lastRadius)} <small>m</small></> : '—'}</dd></div>
      <div><dt>受伤目标</dt><dd>{hits.length} <small>个</small></dd></div>
      <div><dt>总伤害</dt><dd>{magicReading(magic.totalDamage)}</dd></div>
    </dl>
    <div className="momentum-body">
      <b>已选 · {bodyLabel(selected)}</b>
      <span>速度 {magicReading(Math.hypot(x, y, z))} m/s</span>
      <span>动量 {magicReading(selected.momentum)} kg·m/s</span>
      <span>储能 {selected.charge ?? '—'} MP</span>
      <span>承伤 {magicReading(selected.damage)}</span>
    </div>
    {hits.length ? <dl className="momentum-hits" aria-label="各目标累计承伤">
      {hits.map(body => <div key={body.handle.id}>
        <dt>{bodyLabel(body)}</dt><dd>{magicReading(body.damage)}</dd>
      </div>)}
    </dl> : <p className="momentum-hint">尚无目标受伤。用「星爆术」命中中心晶体后，可在这里比较各目标的承伤。</p>}
  </>
}
