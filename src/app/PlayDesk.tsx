import {
  BookOpen, ChartNoAxesCombined, CircleHelp, Feather, Gauge, Map, Orbit, Pause, Play, RotateCcw, Scan, Square, Trophy,
} from 'lucide-react'
import { bodyLabel, magicReading, phaseTitle, type Experiment, type Session } from './experiment'
import { energy, percent, stateOf, temperature } from './matterReading'
import { stageObservation, stageSpell, type StageSpell } from './stageReading'
import { BodyPicker, TrialProgress, type DialogName } from './Workbench'
import { format, IconButton, Modal, Sigil } from './ui'
import './play-desk.css'

function CastSeal() {
  return <svg viewBox="0 0 132 132" aria-hidden="true" fill="none" stroke="currentColor">
    <circle cx="66" cy="66" r="57" strokeWidth=".7"/>
    <circle cx="66" cy="66" r="50" strokeDasharray="1 3.3633" strokeWidth="2.5"/>
    <circle cx="66" cy="66" r="45" strokeWidth="1"/>
    {[0, 90, 180, 270].map(deg => <g key={deg} transform={'rotate(' + deg + ' 66 66)'}>
      <path d="M50 11Q61 10 66 1Q71 10 82 11L66 19Z" fill="#172331"/>
      <path d="m66 6 3 5-3 5-3-5Z" fill="currentColor" stroke="none"/>
      <path d="M33 28l-9-4 4 9"/>
    </g>)}
  </svg>
}

export function PlayDesk({ session, experiment, draft, dirty, busy, open, village, write, cast, reset }: {
  session: Session; experiment: Experiment; draft: StageSpell; dirty: boolean; busy: boolean
  open(name: DialogName): void; village(): void; write(): void; cast(): void; reset(): void
}) {
  const { title } = stageSpell(draft)
  const { phase, runtime } = session
  const active = runtime.status === 'running'
  const running = phase === 'running'
  return <div className="play-desk">
    <header className="play-sky">
      <div className="play-wordmark"><Sigil size={44}/><h1>ARCANUM</h1></div>
      <nav aria-label="试验场">
        <button onClick={() => open('library')} disabled={busy}><BookOpen/>法术库</button>
        <button onClick={() => open('physics')} disabled={busy} title="选择实验，改变条件并观察结果"><Orbit/>物理装配</button>
        <button onClick={() => open('trials')} disabled={busy}><Trophy/>试炼</button>
      </nav>
      <button onClick={village} disabled={busy} className="play-trip" aria-label="进入星栖村" title="进入星栖村"><Map/>星栖村</button>
      <IconButton icon={CircleHelp} size={20} label="工坊手册" onClick={() => open('guide')}/>
    </header>
    <TrialProgress session={session} openTrials={() => open('trials')}/>
    <aside className="play-focus" aria-label="场景">
      <BodyPicker session={session} select={handle => experiment.select(handle)}/>
      <IconButton icon={Scan} label="复位相机" size={19} onClick={() => experiment.resetCamera()}/>
    </aside>
    <div className="play-floor">
      <div className="play-caption">
        <div className="play-name">
          <h2 title={title}>{title}</h2>
          <span className={'runtime-status phase-' + phase} data-testid="phase" aria-live="polite">
            <i/>{phaseTitle[phase]}
          </span>
        </div>
        <p>{stageObservation(session, draft, dirty)}</p>
        <div className="play-tools">
          <button onClick={() => open('readings')}><Gauge/>查看读数</button>
          <button onClick={write} disabled={busy}><Feather/>编写法术</button>
        </div>
      </div>
      <div className="play-actions">
        <div className="play-clock">
          {active && <IconButton icon={running ? Pause : Play} label={running ? '暂停' : '继续'}
            shortcut="F8" onClick={() => experiment.togglePause()} disabled={busy}/>}
          {active && phase !== 'preview' && <IconButton icon={Square} className="play-stop" size={15} label="停止"
            shortcut="Shift + F5" onClick={() => experiment.stop()}/>}
          <IconButton icon={RotateCcw} label="重置世界" onClick={reset} disabled={busy}/>
        </div>
        <button className="play-cast" aria-label="施法 F5" title="从头施法  F5" aria-keyshortcuts="F5" onClick={cast} disabled={busy}>
          <CastSeal/><span>施法<kbd>F5</kbd></span>
        </button>
      </div>
    </div>
  </div>
}

export function ReadingDialog({ session, close, inspect }: { session: Session; close(): void; inspect(): void }) {
  const { frame: { magic, matter }, runtime, selected: body, budget } = session
  const p = magic?.physics
  const { x, y, z } = body.velocity
  return <Modal title="现场读数" className="stage-readings" onClose={close} icon={Gauge}>
    <div className="modal-body">
      <h3>{bodyLabel(body)}{body.material && ' · ' + stateOf(body)}</h3>
      <dl>
        <div><dt>速度</dt><dd>{magicReading(Math.hypot(x, y, z))} m/s</dd></div>
        {!!body.massKg && <div><dt>质量</dt><dd>{body.massKg} kg</dd></div>}
        {body.temperatureC !== undefined && <div><dt>温度</dt><dd>{temperature(body.temperatureC)}</dd></div>}
        {body.integrity !== undefined && <div><dt>完整度</dt><dd>{percent(body.integrity)}</dd></div>}
        {!!body.meltFraction && <div><dt>已熔化</dt><dd>{percent(body.meltFraction)}</dd></div>}
        {body.burning && body.fuelFraction !== undefined && <div><dt>剩余燃料</dt><dd>{percent(body.fuelFraction)}</dd></div>}
        {!!body.damage && <div><dt>受到伤害</dt><dd>{magicReading(body.damage)}</dd></div>}
      </dl>
      <h3>本次施法</h3>
      <dl>
        <div><dt>消耗魔力</dt><dd>{format(budget.mana - runtime.mana)} MP</dd></div>
        {p && !!Math.hypot(p.recoil.x, p.recoil.y, p.recoil.z) && <div><dt>杖端净反冲</dt><dd>{magicReading(Math.hypot(p.recoil.x, p.recoil.y, p.recoil.z))} N·s</dd></div>}
        {!!p?.deliveredJ && <div><dt>靶体吸热</dt><dd>{energy(p.deliveredJ)}</dd></div>}
        {!!matter?.heatingJ && <div><dt>加热</dt><dd>{energy(matter.heatingJ)}</dd></div>}
        {!!matter?.transferJ && <div><dt>法术传热</dt><dd>{energy(matter.transferJ)}</dd></div>}
        {!!matter?.chemicalJ && <div><dt>燃烧放热</dt><dd>{energy(matter.chemicalJ)}</dd></div>}
        {!!magic?.totalDamage && <div><dt>造成伤害</dt><dd>{magicReading(magic.totalDamage)}</dd></div>}
      </dl>
    </div>
    <footer><button className="btn" onClick={inspect}><ChartNoAxesCombined size={16}/>打开调试器</button>
      <button className="btn gold" onClick={close}>返回场景</button></footer>
  </Modal>
}
