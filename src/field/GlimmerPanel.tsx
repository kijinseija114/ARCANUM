import { useState } from 'react'
import { FileCode2, Flower2, Orbit, RotateCcw, Save } from 'lucide-react'
import { endingText, RevisionPair, RevisionShelf } from '../app/RevisionShelf'
import { numberText } from './expedition'
import { glimmerRules, type GlimmerProgress, type SealReading } from './objectives/glimmer'
import type { MenuProps } from './Panels'
import './glimmer.css'

const { min, max, steps } = glimmerRules
export const glimmerGoal = '每印 ' + min + ' 至 ' + max + ' 星，两印同时维持 ' + steps + ' 步（1 秒）。'

function reason(seal: SealReading) {
  if (seal.reason === 'bright') return '过亮 · 多 ' + seal.difference + ' 星'
  if (seal.reason === 'dim') return '还差 ' + seal.difference + ' 星'
  return seal.reason === 'ready' ? '亮度合适' : '等待地阵'
}

export function glimmerHint(progress: GlimmerProgress) {
  const wrong = progress.sides.findIndex(s => s.reason === 'bright' || s.reason === 'dim')
  if (wrong >= 0) return (wrong ? '右印' : '左印') + reason(progress.sides[wrong]) + '，点此改写'
  if (progress.streak) return '两印亮度合适，保持地阵'
  return '每印 ' + min + ' 至 ' + max + ' 星，点此改写法术'
}

export function GlimmerPanel({ info, session, leave }: MenuProps) {
  const progress = info.progress.glimmer!
  const { outcome } = info, actions = session.revisions
  const score = outcome?.summary
  const save = info.saveState
  const incomplete = save === 'saved' && info.receiptFailed
  const saved = save === 'saved' && !incomplete
  const label = save === 'pending' ? '保存中…' : saved ? '已保存到委托修订'
    : save === 'failed' || incomplete ? '重试保存' : '保存这一版'
  const [history, setHistory] = useState(false)
  const sun = session.book.find(spell => spell.workRef?.workId === 'builtin:Sunbloom')
  const jade = session.book.find(spell => spell.workRef?.workId === 'builtin:JadeWard')

  return <div className="v-glimmer">
    <p className="v-intro">双生花庭 · 规则 v{info.challenge.ruleVersion}　{glimmerGoal}</p>
    <div className="v-seals">
      {progress.sides.map((seal, i) => <section key={i} data-reason={progress.finished ? 'ready' : seal.reason}>
        <strong>{i ? '右印' : '左印'} <b>{progress.finished?.counts[i] ?? seal.count}</b> 星</strong>
        <span>{progress.finished ? '达标时 · 第 ' + progress.finished.castIds[i] + ' 式' : reason(seal)}</span>
        <small>{progress.finished && '当前 ' + seal.count + ' 星 · '}峰值 {seal.peak} 星</small>
      </section>)}
    </div>
    <p className="v-stability">{progress.finished ? '已连续维持 ' + steps : '连续 ' + progress.streak + ' / ' + steps} 步　最长 {progress.longest} 步</p>
    {outcome && score && <>
      <h3>委托达标 · 第 {score.tick} 步</h3>
      <p>首次达标 <strong>{numberText(score.firstMana)} MP</strong>　{endingText(score, true)}</p>
      {actions && <>
        <RevisionPair summary={score} works={outcome.works} actions={actions}/>
        <div className="v-glimmer-actions">
          <button className="v-keep" disabled={save === 'pending' || saved} onClick={() => void session.saveOutcome()}>
            <Save size={16}/>{label}
          </button>
          <button onClick={session.retry}><RotateCcw size={15}/>重新挑战</button>
        </div>
        {save === 'failed' ? <p role="alert">保存失败。请检查本机存储后重试，也可直接导出两印的作品。</p>
          : incomplete ? <p role="alert">作品已保存，结束成绩未写入。请重试保存以补录成绩。</p>
          : info.receiptFailed ? <p role="alert">成绩暂未写入本机，请手动保存或导出。</p>
            : <p role="status">{saved ? '可在法术库的「委托修订」中查看。' : '保存将保留达标时两印的作品，原稿不变。'}</p>}
      </>}
    </>}
    <details open={!outcome}>
      <summary>{outcome ? '换种解法' : '去工坊改写法术'}</summary>
      <p>改写示例或自己的法术后回村重开，优先装备第六格。</p>
      <div className="v-glimmer-actions">
        {sun && <button onClick={() => leave(sun)}><Flower2 size={16}/>调整花瓣数</button>}
        {jade && <button onClick={() => leave(jade)}><Orbit size={16}/>调整每圈星数</button>}
        <button onClick={() => leave()}><FileCode2 size={16}/>通用工坊</button>
      </div>
    </details>
    {actions && <details onToggle={e => setHistory(e.currentTarget.open)}>
      <summary>已保存的委托修订</summary>
      {!outcome && <p>点「留阵」将这份修订布在空闲金印，再用随身法术布另一印，最后一起启阵。</p>}
      {history && <RevisionShelf key={save} actions={actions} inscribe={outcome ? undefined :
        spell => session.inscribeRevision(info.attemptId!, spell)}/>}
    </details>}
    <div className="v-glimmer-actions">
      {(!outcome || !actions) && <button onClick={session.retry}><RotateCcw size={15}/>重新挑战</button>}
      <button onClick={() => session.input.open('journey')}>选择关卡</button>
    </div>
  </div>
}
