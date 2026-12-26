// Build only the embedded prompt catalogue. The offline shell remains in dispatch.html.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
const dir = new URL('.', import.meta.url)
const read = path => readFileSync(new URL(path, dir), 'utf8').replaceAll('\r\n', '\n')
const stages = { G:'项目总控', A:'基线与修复', B:'微光试玩', C:'复用与成长', D:'村庄与交换', E:'方向决策' }
const order = Object.keys(stages)
const parts = read('COMMON.md').trim().split(/^## /m).slice(1)
const common = title => {
  const section = parts.find(p => p.startsWith(title))
  assert(section, '未找到约定 ' + title)
  return '## ' + section.trim()
}
const jobs = []
const manual = read('README.md')
for (const file of readdirSync(dir).filter(n => /^\d\d-.*\.md$/.test(n)).sort()) {
  assert(manual.includes('](' + file + ')'), '未列入部门表 ' + file)
  const [head,...cards] = read(file).trim().split(/^## /m)
  const [,dept,team,role] = head.match(/^# (\d\d) · (.+)\n\n([\s\S]+)$/)
  assert(file.startsWith(dept+'-') && cards.length, file)
  for (const card of cards) {
    const match = card.trim().match(/^([GABCDE]\d+) · (.+)\n前置｜(.+)\n\n([\s\S]+)$/)
    assert(match, file+' 工单标记格式不正确')
    const [,id,title,depsText,body] = match
    const deps = depsText==='无' ? [] : depsText.split('、')
    assert.equal(new Set(deps).size,deps.length,id+' 重复依赖')
    jobs.push({id,dept,team,stage:id[0],title,deps,role:role.trim(),body})
  }
}
jobs.sort((a,b)=>order.indexOf(a.stage)-order.indexOf(b.stage)||Number(a.id.slice(1))-Number(b.id.slice(1)))
const byId = new Map(jobs.map(job=>[job.id,job]))
assert.equal(jobs.length, byId.size, '工单号重复')
const seen = new Set()
const deptNames = new Map()
function visit(job, path=[]) {
  assert(!path.includes(job.id),'依赖环路 '+[...path,job.id].join(' → '))
  if (seen.has(job.id)) return
  for(const id of job.deps){
    const before=byId.get(id)
    assert(before,job.id+' 缺少上游 '+id)
    assert(order.indexOf(before.stage)<=order.indexOf(job.stage),job.id+' 依赖后续阶段 '+id)
    visit(before,[...path,job.id])
  }
  seen.add(job.id)
}
for (const job of jobs) {
  visit(job)
  if(deptNames.has(job.dept)) assert.equal(deptNames.get(job.dept),job.team)
  deptNames.set(job.dept,job.team)
}
const plan = jobs.filter(j=>j.stage!=='G').map(j=>j.id+'　'+j.dept+' '+j.team+' · '+j.title+'　← '+(j.deps.join('、')||'无')).join('\n')
const fullChecks = new Set(['A1','A10','B10','C6','D9'])
const compiled=jobs.map(({role,body,...job})=>{
  const {id,stage,dept,team,title,deps}=job
  const start = dept==='00' ? '请只读执行本次总控任务，输出中文决策建议。' : '请在 ARCANUM 项目中执行下列单张工单，只交付本单范围。'
  const prior = deps.map(k=>k+'（'+byId.get(k).team+' · '+byId.get(k).title+'）').join('、') || '无'
  const lines=[
    '【ARCANUM · '+id+'】'+title+'\n'+start,
    '## '+dept+' '+team+'\n'+role,
    '## 当前工单\n前置交付｜'+prior+'\n\n'+body,
    common('接单与交付'),common('核心不变量')
  ]
  if (fullChecks.has(id)) lines.push(common('全量验收'))
  if (stage==='A'||['B10','D9'].includes(id)) lines.push(common('A ·'))
  if (['B','C'].includes(stage)) lines.push(common('B ·'))
  if(!['G','E'].includes(stage)) lines.push(common('跨组接入'))
  if(stage==='G') lines.push('## 工单清单 · 箭头右侧为前置编号\n'+plan)
  if(dept!=='00') lines.push('## 交接位置\n将本单结果交接到 docs/delivery/'+id+'.md。若用户只要求方案，在对话中给出同等信息。')
  const prompt=lines.join('\n\n')
  return {...job,prompt}
})
const json=JSON.stringify({stages,jobs:compiled}).replaceAll('<','\\u003c')
const original=read('dispatch.html')
const marker='data:image/svg+xml;base64,'+Buffer.from(read('../../public/arcanum.svg').trim()).toString('base64')
const block=/(<script type="application\/json" id="dispatch-data">)[\s\S]*?(<\/script>)/
assert(block.test(original),'缺少离线页数据块')
const updated=original.replace(/<header><img src="[^"]*"/,()=>'<header><img src="'+marker+'"')
  .replace(block,(_,start,end)=>start+json+end)
if(process.argv.includes('--check')) assert.ok(updated===original,'请先重新生成派工台')
else if(updated!==original) writeFileSync(new URL('dispatch.html',dir),updated)
console.log(deptNames.size+' 组 · '+jobs.length+' 单 · '+jobs.reduce((s,j)=>s+j.deps.length,0)+' 条依赖 · '+seen.size+' 单通过检查')
