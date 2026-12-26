import { useState, type ReactNode } from 'react'
import { BookOpen, Search } from 'lucide-react'
import { findOperations, guideGroups } from './referenceIndex'
import { Modal } from './ui'

const shortcuts = [
  ['F5', '从头施法'], ['F8', '暂停或继续'], ['Shift + F5', '停止施法'],
  ['Ctrl + Enter', '编译'], ['F10', '单步执行'], ['Ctrl + S', '保存'],
  ['Ctrl + Space', '补全'], ['F12', '转到定义'], ['Esc', '退出放大视图或关闭弹窗'],
]

function Topic({ title, children }: { title: string; children: ReactNode }) {
  return <details className="guide-step" name="workshop-guide">
    <summary>{title}</summary><p>{children}</p>
  </details>
}

function GettingStarted() {
  return <>
    <p className="guide-lead">点「施法」让星光动起来。要换个目标，先点中央的晶体或地上的测试物。</p>
    <Topic title="怎样看清一次施法？">
      拖动转向，滚轮拉近，按住右键拖动平移。按 F8 暂停，再点选物体，打开「查看读数」。点到召唤物时，只查看它的状态，下一发的目标不变。
    </Topic>
    <Topic title="在哪里做反冲和水压实验？">
      点「物理装配」，换一颗岩石试射，看看法杖受到多少反冲。用「选择实验」找水锤，比较快关和慢关的压力曲线。手机上点「调整条件」改参数。
    </Topic>
    <Topic title="哪里能让法术一起起作用？">
      进入星栖村，按 J 选「自由漫游」。在星灯广场按 V 打开「环境施法」，先放下钢球，再开水闸，观察冰块和水流。按 M 看世界地图，H 查旅行手册。
    </Topic>
    <Topic title="怎样把自己的法术带进村？">
      工坊里当前的法术会放进第六格。进入星栖村后按 6 装备，空格从杖尖施法。按 E 预览地面法阵，再按 E 确认。
      也可以在法术库中选「村庄法术」，打开「编写法术」调整星花庭的花瓣数或翡翠环的星数。试放后再看实测峰值。
    </Topic>
    <Topic title="怎样改变星光的轨迹？">
      在法术库选「天体风暴」，点「编写法术」。把 <code>let radius = 5.0</code> 中的数改成 <code>3.0</code>，再次施法。每次施法都会重置场地。「返回试验场」保留当前草稿。
    </Topic>
    <Topic title="怎样用符文图改法术？">
      在编辑器里点符文查看指令和端口。点「常量」，改好数值并应用，就能单独运行符文图。此时左侧显示反汇编。可导出 JSON 或 SVG，重新导入后继续使用。「返回源码」可以找回原稿。
    </Topic>
    <Topic title="法力和运算预算有什么区别？">
      造物、加速或加热会用掉法力（MP）。执行指令还需要运算预算（Gas）。超出预算时，点调试器中的错误定位。按 F10 执行一条指令，所有任务都在等待时会前进一个物理步，每秒 60 步。
    </Topic>
  </>
}

function Operations({ entries }: { entries: ReturnType<typeof findOperations> }) {
  return <>{entries.map(e => <details key={e.title} className="reference-entry" name="guide-operation">
    <summary>{e.label !== e.name && <span>{e.label}</span>}
      <code>{e.label === e.name ? e.title : e.name}</code>
    </summary>
    {e.label !== e.name && <code>{e.title}</code>}
    <p>{e.help}</p>
  </details>)}</>
}

export default function WorkshopGuide({ onClose }: { onClose(): void }) {
  const [tab, setTab] = useState(0)
  const [query, setQuery] = useState('')
  const results = query.trim() && findOperations(query)
  return <Modal icon={BookOpen} title="工坊手册" onClose={onClose} className="workshop-guide">
    <div className="modal-tabs">
      {['快速上手', '原语参考', '快捷键'].map((name, i) => <button key={name} aria-pressed={tab === i} onClick={() => setTab(i)}>{name}</button>)}
    </div>
    {tab === 1 && <label className="search"><Search size={16}/>
      <input aria-label="查找原语" type="search" placeholder="查反冲、开窗、ice_at…" value={query}
        onChange={e => setQuery(e.target.value)}/>
    </label>}
    <div className="modal-body" key={tab}>
      {tab === 0 && <GettingStarted/>}
      {tab === 1 && (results ? results.length ? <Operations entries={results}/> :
        <p role="status">没找到相关原语。<button className="text-link" onClick={() => setQuery('')}>按主题浏览</button></p>
        : guideGroups.map(g => <details className="guide-group" key={g.topic} name="reference-topic">
          <summary>{g.topic}</summary><Operations entries={g.entries}/>
        </details>))}
      {tab === 2 && shortcuts.map(([key, description]) =>
        <div className="shortcut" key={key}><span>{description}</span><kbd>{key}</kbd></div>)}
    </div>
  </Modal>
}
