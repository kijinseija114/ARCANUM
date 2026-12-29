import type {Focus} from './hand'
import type {Art} from './touchSpells'

const words={
  heat:'点向物体施法，按住蓄力',
  cold:'按住水面，稍停再划出冰路',
  push:'按住物体，稍停再划向想推的方向',
  toss:'把热石划向水面，光点会标出它可能落水的位置',
  stone:'从发红的石头拖到冰上，借它的热融冰',
  bridge:'按住再拖到另一件东西上，热会流向冷处',
  handle:'轻点铜扣，松开托架',
  sluice:'轻点水车或铜轮，开关水闸',
  vent:'从开口往里划送风，往外划抽风',
  window:'轻点门窗开合',
  vessel:'轻点壶口开合，按住再划就能倾倒',
  oil:'水上这层油能点着，也会顺水漂走',
  ice:'冰越透越薄，脚下发黑开裂就往回走',
  wall:'用御风蓄力冲击墙面',
  bank:'对准堤岸蓄力，水会从缺口流向低处',
  field:'对准一丛麦穗按住引火，潮湿的麦秆更难点着',
  wood:'按住御风击断支撑，划动则送风',
  shower:'按住水面划向岸上，扬水浇湿落点',
  gust:'贴地划动送风，划向天空托起热气',
  draft:'按住烟柱往上挑，或向下压',
  dew:'凉气会下沉，贴地的水汽能凝成露水',
  plume:'热气会上升，烟里没烧尽的油气也可能着火',
  river:'顺水划动加速，向侧面划动改变水流',
  furrow:'长划送风，蓄满后短划可调整开沟方向',
  cool:'沿着火线划过，给草木降温',
  sink:'把火头拖到冷石或水面，带走余热',
} as const
type Cue=keyof typeof words

function about(art:Art,f?:Focus):Cue|undefined {
  const hit=f?.hit
  if(!hit || f?.blocked) return
  if(art==='push' && hit.ref.kind==='vessel') return 'vessel'
  if(hit.ref.kind==='draft')return art==='push'?'draft':art==='cold'?'dew':'plume'
  if(art==='push'&&hit.ref.kind==='runoff')return 'river'
  if(art==='push'&&hit.soil)return 'furrow'
  if(art!=='push'&&hit.burning&&(hit.surface==='cover'||hit.surface==='member'))return 'sink'
  switch(hit.surface) {
    case 'ground':return 'gust'
    case 'cover':return art==='push'?'gust':art==='heat'?'field':'cool'
    case 'member':return art==='push'?(hit.detached?'gust':'wood'):'bridge'
    case 'body':
      if(art==='push' && hit.prop?.material==='Rock' && (hit.temperature??0)>520)return 'toss'
      if(art!=='push') {
        if(hit.prop?.material==='Rock' && (hit.temperature??0)>520) return 'stone'
        if(hit.burning || (hit.temperature??0)>95) return 'bridge'
      }
      break
    case 'gate': return 'sluice'
    case 'latch': return 'handle'
    case 'vent': return 'vent'
    case 'door': case 'window': return art==='push' && hit.opened?'vent':'window'
    case 'oil': if(art==='heat' && !hit.burning && hit.ref.kind==='basin') return 'oil'
      break
    case 'water':if(art==='push'&&hit.ref.kind==='basin')return 'shower'
      break
    case 'ice': return 'ice'
    case 'wall': if(art==='push' && !f?.blocked) return hit.bank?'bank':'wall'
  }
}

// A glance is not a request for help. Wait for a steady aim, remember
// lessons across districts, and never rotate suggestions over an idle view.
export class HandGuide {
  private seen=new Set<Cue>()
  private since=0
  private ready=0
  private focus?:Cue
  private active?:{key:Cue;until:number}
  private previous?:Art
  read(now:number,art:Art,f?:Focus,busy=false) {
    const topic=about(art,f)
    if(busy || f?.charging) {
      this.active=undefined
      this.focus=undefined
      this.ready=now+1
      return
    }
    const changed=this.previous!==art
    this.previous=art
    if(changed || topic!==this.focus) {
      this.since=now
      this.focus=topic
      if(changed || (this.active && !['heat','cold','push'].includes(this.active.key))) this.active=undefined
    }
    const key=changed?art:now>=this.ready && now-this.since>=.5?topic:undefined
    if(key && !this.seen.has(key)) {
      this.seen.add(key)
      this.active={key,until:now+(key==='heat'?4.8:3.6)}
      this.ready=now+6
    }
    if(this.active && now<this.active.until) return words[this.active.key]
  }
}
