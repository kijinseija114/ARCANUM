import {test,expect,type Page} from './fixture'
import {PROPERTIES} from '../../src/contracts/materials'
import {ATLAS_KEY} from '../../src/field/atlas/routes'

const hud=(page:Page)=>page.getByTestId('village-hud')
const read=async(page:Page,key:string)=>Number(await hud(page).getAttribute('data-'+key))
const tool=(page:Page,name:string)=>page.getByRole('button',{name,exact:true}).click()
const watch=(page:Page,key:string)=>expect.poll(()=>read(page,key),{timeout:38_000})
async function aim(page:Page,x:number,y:number,surface:string){
  await page.mouse.move(x,y)
  await expect(hud(page)).toHaveAttribute('data-surface',surface,{timeout:24_000})
}
async function hold(page:Page,ms:number){
  await page.mouse.down()
  await page.waitForTimeout(ms)
}
async function capture(page:Page,name:string){
  if(process.env.ARCANUM_CAPTURE)await page.screenshot({path:test.info().outputPath(name+'.png')})
}
// Crossing used to leave every state assertion green even when the
// entire follow camera was inside a neighbouring crown. Exclude the HUD
// and measure adjacent-pixel contrast on a small central thumbnail.
async function checkSight(page:Page,name:string){
  const frame=await page.screenshot({path:process.env.ARCANUM_CAPTURE?test.info().outputPath(name+'.png'):undefined})
  const contrast=await page.evaluate(async data=>{
    const img=new Image()
    img.src='data:image/png;base64,'+data
    await img.decode()
    const canvas=document.createElement('canvas')
    canvas.width=48
    canvas.height=32
    const ctx=canvas.getContext('2d')!
    ctx.drawImage(img,.25*img.width,.25*img.height,.5*img.width,.5*img.height,0,0,48,32)
    const pixels=ctx.getImageData(0,0,48,32).data
    let difference=0
    for(let i=4;i<pixels.length;i+=4)if(i%(4*48)){
      for(let c=i;c<i+3;c++)difference+=Math.abs(pixels[c]-pixels[c-4])
    }
    return difference/(3*47*32)
  },frame.toString('base64'))
  expect(contrast,'越过交界后中央视野应当保持可见').toBeGreaterThan(3)
}
// Change the view through the normal camera controls after a cast.
// Turning and approaching the breach must not spend another spell.
async function look(page:Page,dx:number,dy:number,approach=0){
  const spent=await read(page,'spent')
  await page.mouse.move(714,370)
  await page.mouse.down({button:'right'})
  await page.mouse.move(714+dx,370+dy,{steps:4})
  await page.mouse.up({button:'right'})
  const tick=await read(page,'tick')
  if(approach)await page.keyboard.down('w')
  try{
    await watch(page,'tick').toBeGreaterThan(tick+(approach||9))
  }finally{
    if(approach)await page.keyboard.up('w')
  }
  expect(await read(page,'spent')).toBe(spent)
}
const errors=new WeakMap<Page,string[]>()
test.beforeEach(async({page})=>{
  test.setTimeout(180_000)
  if(test.info().tags.includes('@timed'))await page.clock.install()
  const issues:string[]=[]
  errors.set(page,issues)
  page.on('pageerror',e=>issues.push(e.message))
  page.on('console',m=>{if(m.type()==='error'||/Shader Error|GL_INVALID/.test(m.text()))issues.push(m.text())})
  await page.addInitScript(({key,city})=>{
    localStorage.setItem(key,JSON.stringify(['village','farm','meadow',...(city?['capital']:[])]))
    localStorage.setItem('arcanum.village.clock.v1',JSON.stringify({
      ticks:Date.UTC(2026,3,8,15,16)/60000*30,seed:1,
    }))
  },{key:ATLAS_KEY,city:test.info().tags.includes('@street')})
  const local=process.env.ARCANUM_KKS==='1'&&process.env.ARCANUM_OFFLINE==='1'
  const url=local?'/?avatar=kks':'/'
  if(test.info().tags.includes('@script')){
    await page.goto(url+'#workshop')
    await page.getByTestId('phase').waitFor({timeout:30000})
    await page.locator('input[type=file]').setInputFiles('docs/examples/WatchEmbers.arc')
    await expect(page.locator('.filename')).toContainText('WatchEmbers.arc')
    await tool(page,'进入星栖村')
    await expect(hud(page)).toHaveAttribute('data-slot','6',{timeout:45000})
    if(await hud(page).getAttribute('data-chapter')!=='free'){
      await page.keyboard.press('j')
      await page.getByTitle('进入自由漫游',{exact:true}).click()
    }
  }else await page.goto(url)
  await expect(hud(page)).toHaveAttribute('data-chapter','free',{timeout:45000})
  await watch(page,'tick').toBeGreaterThan(12)
})
test.afterEach(async({page})=>{
  expect(errors.get(page)).toEqual([])
  await expect(page.locator('.v-lab-panel,[role=dialog]')).toHaveCount(0)
  // A visit to the workshop keeps the draft mounted in a hidden editor.
  const editor=page.locator('.monaco-editor')
  if(test.info().tags.includes('@script'))await expect(editor).toBeHidden()
  else await expect(editor).toHaveCount(0)
})

// Exercise the same HUD and pointer input as a normal traveller. Only the
// animation clock is controlled, to keep charged strokes independent of GPU.
async function outdoors(page:Page,region:'meadow'|'capital'='meadow'){
  test.setTimeout(240_000)
  await page.keyboard.press('m')
  await page.locator('.atlas-site[data-region="'+region+'"]').click()
  await expect(hud(page)).toHaveAttribute('data-region',region,{timeout:38_000})
  await watch(page,'tick').toBeGreaterThan(12)
  await page.clock.pauseAt(await page.evaluate(()=>Date.now())+3500)
  const skip=async(ms:number)=>{
    for(let left=ms;left>0;left-=175)await page.clock.fastForward(Math.min(175,left))
  }
  // Drain any catch-up ticks from the map transition with the keys up.
  // Otherwise the first walking gesture may inherit two extra steps.
  await skip(75)
  const move=async(keys:string,ms:number,after=290)=>{
    for(const key of keys)await page.keyboard.down(key)
    try{await skip(ms)}finally{for(const key of keys)await page.keyboard.up(key)}
    await skip(after)
  }
  const turn=async(dx:number,dy=0)=>{
    await page.mouse.move(721,420)
    await page.mouse.down({button:'right'})
    await page.mouse.move(721+dx,420+dy,{steps:4})
    await page.mouse.up({button:'right'})
    await skip(325)
  }
  const cast=async(x:number,y:number,surface:string,ms:number,after:number,dy=0,dx=0)=>{
    await page.mouse.move(x,y)
    await skip(156)
    await expect(hud(page)).toHaveAttribute('data-surface',surface)
    await page.mouse.down()
    await skip(ms)
    if(dy||dx)await page.mouse.move(x+dx,y+dy,{steps:2})
    await page.mouse.up()
    await skip(after)
  }
  return {skip,move,turn,cast}
}

test('临街施法，轻点栖霞茶楼门窗开合，划动送风，长按击破窗框',{tag:['@timed','@street']},async({page})=>{
  const {move,turn,cast}=await outdoors(page,'capital')
  try{
    await move('d',1010)
    await turn(314,21)
    await tool(page,'御风')
    expect(await read(page,'front-open')).toBe(0)
    await cast(558,437,'window',81,750)
    expect(await read(page,'front-open')).toBe(1)
    expect(await read(page,'spent')).toBe(16)
    await cast(770,474,'door',86,750)
    expect(await read(page,'front-open')).toBe(2)
    expect(await read(page,'spent')).toBe(32)
    await checkSight(page,'open-street')
    await cast(550,426,'window',420,500,53,103)
    expect(await read(page,'front-open')).toBe(2)
    expect(await read(page,'gust')).toBeGreaterThan(1)
    const spent=await read(page,'spent')
    await cast(550,447,'window',90,690)
    expect(await read(page,'front-open')).toBe(1)
    expect(await read(page,'spent')).toBe(spent+16)
    await cast(550,447,'window',1130,1000)
    expect(await read(page,'spent')).toBe(spent+16+4096)
    expect(await read(page,'front-broken')).toBe(1)
    await expect(hud(page)).toHaveAttribute('data-surface','vent')
    await checkSight(page,'breached-window')
  }finally{await page.clock.resume()}
})

test('归燕楼街边摊棚着火，开窗双向换气，关窗进屋仍有积烟',{tag:['@timed','@street']},async({page})=>{
  const {move,turn,cast,skip}=await outdoors(page,'capital')
  try{
    await move('s',3180)
    await move('d',695)
    await turn(314,15)
    await tool(page,'御风')
    await cast(811,415,'window',85,720)
    expect(await read(page,'front-open')).toBe(1)
    expect(await read(page,'front-in')).toBe(0)
    await tool(page,'引火')
    // The near post on the pottery stall (booth5--1) is only 13.6 cm
    // wide. A single walking step shifts it by about 7 pixels. Aim using
    // the reticle, without casting on another part of the stall.
    const post='member-21'
    let postX=884
    for(const dx of [0,-8,8,-16,16,-24,24]){
      postX=884+dx
      await page.mouse.move(postX,471)
      await skip(125)
      if(await hud(page).getAttribute('data-contact')===post)break
    }
    expect(await hud(page).getAttribute('data-contact')).toBe(post)
    await cast(postX,471,'member',1130,1870)
    expect(await read(page,'spent')).toBe(32784)
    expect(await read(page,'scorched')).toBeGreaterThan(.1)
    expect(await read(page,'front-in')).toBeGreaterThan(.00001)
    await tool(page,'御风')
    await cast(810,425,'window',410,1260,-121)
    expect(await read(page,'front-out')).toBeGreaterThan(.000005)
    expect(await read(page,'front-in')).toBeGreaterThan(await read(page,'front-out'))
    expect(await read(page,'gust')).toBeGreaterThan(1)
    await checkSight(page,'market-smoke')
    await cast(808,429,'window',87,680)
    expect(await read(page,'front-open')).toBe(0)
    expect(await read(page,'front-in')).toBe(0)
    expect(await read(page,'front-out')).toBe(0)
    expect(await read(page,'soot')).toBeGreaterThan(.01)
    // Approach through the side alley. No teleport, preset fire, or
    // room loading until the original street-side cast opens the window.
    await move('w',1170)
    await move('d',702)
    await expect(hud(page)).toHaveAttribute('data-door','swallow')
    await page.keyboard.press('g')
    for(let i=0;i<36&&!(await hud(page).getAttribute('data-room'));i++)await skip(178)
    await expect(hud(page)).toHaveAttribute('data-room','swallow')
    await skip(730)
    const smoke=await read(page,'indoor-smoke')
    expect(smoke).toBeGreaterThan(.0001)
    await checkSight(page,'kept-smoke')
    await skip(950)
    expect(await read(page,'indoor-smoke')).toBeCloseTo(smoke,9)
  }finally{await page.clock.resume()}
})

test('顺风飞火穿过林缘，徒步进村能遇见同一股烟和新火头',{tag:'@timed'},async({page})=>{
  const {skip,move,turn,cast}=await outdoors(page)
  try{
    await move('s',1640)
    await move('d',3435)
    await move('s',730)
    await turn(-628,72)
    await cast(737,372,'cover',545,206)
    await tool(page,'御风')
    await cast(737,372,'cover',1050,425,-158)
    expect(await read(page,'field-fire')).toBeGreaterThan(0)
    expect(await read(page,'gust')).toBeGreaterThan(.25)
    await skip(1575)
    await capture(page,'forest-wind')
    await skip(3800)
    expect(await read(page,'sent-ash')).toBeGreaterThan(0)
    await move('w',2565)
    await expect(hud(page)).toHaveAttribute('data-region','village')
    await skip(2900)
    await turn(-106,-34)
    await skip(330)
    expect(await read(page,'arrived-ash')).toBeGreaterThan(0)
    expect(await read(page,'arrived-smoke')).toBeGreaterThan(.0001)
    expect(await read(page,'field-fire')).toBeGreaterThan(0)
    expect(await read(page,'scorched')).toBeGreaterThan(.01)
    expect(await read(page,'spent')).toBe(0)
    await checkSight(page,'spot-fire')
  }finally{await page.clock.resume()}
})

for(const burning of [false,true]){
  const name=burning?'草缝里点着木箱，决堤后沿河入村能见到冲来的木箱与烟尘':'从草原上游亲手决堤，沿河越界看泥沙入村与地基失稳'
  test(name,{tag:'@timed'},async({page})=>{
    const {skip,move,turn,cast}=await outdoors(page)
    try{
      await move('s',2520)
      await move('a',1175)
      await turn(-163,36)
      if(burning){
        await turn(-284,27)
        await cast(785,352,'body',1150,430)
        expect(await read(page,'spent')).toBe(32768)
        expect(await read(page,'fire')).toBe(0)
        await cast(785,352,'body',470,510)
        expect(await read(page,'fire')).toBe(1)
        expect(await read(page,'soot')).toBeGreaterThan(0)
        await capture(page,'burning-crate')
        await turn(284,-27)
      }
      await tool(page,'御风')
      expect(await read(page,'flood')).toBeGreaterThan(88000)
      expect(await read(page,'fallen')).toBe(0)
      await cast(707,355,'member',1100,1150)
      expect(await read(page,'fallen')).toBe(1)
      await skip(490)
      if(burning){
        expect(await read(page,'scorched')).toBeGreaterThan(0)
        expect(await read(page,'field-fire')).toBeGreaterThan(0)
      }else await capture(page,'dam-breach')
      await turn(-467,2)
      // Cross on the open west bank, clear of the corner shop.
      await move('wd',1110,185)
      await move('d',1490,215)
      await turn(-99,11)
      expect(await read(page,'sent-water')).toBeGreaterThan(300)
      expect(await read(page,'sent-load')).toBeCloseTo(6.2,6)
      if(burning){
        expect(await read(page,'fire')).toBe(0)
        expect(await read(page,'field-fire')).toBe(0)
        expect(await read(page,'wet-soot')).toBeGreaterThan(0)
        await capture(page,'quenched-shore')
      }else await capture(page,'high-water')
      await turn(99)
      await move('w',1040,365)
      await expect(hud(page)).toHaveAttribute('data-region','village')
      await turn(-176,6)
      const passed=await read(page,'arrived-water')
      expect(passed).toBeGreaterThan(3000)
      await skip(2230)
      expect(await read(page,'arrived-water')).toBeGreaterThan(passed+2000)
      expect(await read(page,'arrived-silt')).toBeGreaterThan(100)
      expect(await read(page,'scour')).toBeGreaterThan(50)
      expect(await read(page,'fallen')).toBeGreaterThanOrEqual(3)
      expect(await read(page,'spent')).toBe(0)
      // The crossing must keep the fuel left in the wood. A fresh
      // instance of each crate would have exactly the unburned stock.
      const load=await read(page,'arrived-load'),fuel=await read(page,'arrived-fuel')
      expect(load).toBeCloseTo(6.2,6)
      if(burning){
        expect(fuel).toBeGreaterThan(0)
        expect(fuel).toBeLessThan(load*PROPERTIES.Wood.fuel)
        expect(await read(page,'arrived-smoke')).toBeGreaterThan(0)
        expect(await read(page,'arrived-soot')).toBeGreaterThan(0)
        expect(await read(page,'arrived-steam')).toBeGreaterThan(0)
        expect(await read(page,'wet-soot')).toBeGreaterThan(0)
        expect(await read(page,'fire')).toBe(0)
      }else expect(fuel).toBeCloseTo(load*PROPERTIES.Wood.fuel,3)
      await checkSight(page,burning?'downstream-cargo':'undercut')
    }finally{await page.clock.resume()}
  })
}

async function farm(page:Page){
  await page.keyboard.press('m')
  await page.locator('.atlas-site[data-region="farm"]').click()
  await expect(hud(page)).toHaveAttribute('data-region','farm',{timeout:38000})
  await watch(page,'tick').toBeGreaterThan(15)
}

async function advance(page:Page,ms:number){
  for(let left=ms;left>0;left-=120)await page.clock.fastForward(Math.min(left,120))
}

test('在工坊装入守烬，杖尖对准起火麦穗，抽热保住原处的麦秆',{tag:['@script','@timed']},async({page})=>{
  await farm(page)
  if(!await hud(page).getAttribute('data-hand'))await page.keyboard.press('z')
  await expect(hud(page)).toHaveAttribute('data-hand','heat')
  await aim(page,1162,428,'cover')
  const plant=await hud(page).getAttribute('data-contact')
  await page.clock.pauseAt(await page.evaluate(()=>Date.now())+5000)
  await page.mouse.down()
  await advance(page,445)
  await page.mouse.up()
  await advance(page,420)
  expect(await read(page,'field-fire')).toBe(1)
  const spent=await read(page,'spent')
  await page.keyboard.press('6')
  await expect(hud(page)).toHaveAttribute('data-slot','6')
  await page.mouse.down()
  await advance(page,110)
  expect(await hud(page).getAttribute('data-contact')).toBe(plant)
  await page.mouse.up()
  await advance(page,1850)
  const cost=await read(page,'spent')-spent
  expect(cost).toBeGreaterThan(0)
  expect(cost%2048).toBe(0)
  expect(cost).toBeLessThanOrEqual(12288)
  expect(await read(page,'field-fire')).toBe(0)
  expect(await read(page,'scorched')).toBeLessThan(.2)
  await page.clock.resume()
  await watch(page,'active').toBe(0)
  expect(await read(page,'field-fire')).toBe(0)
})

test('金穗原直接点燃麦穗，沿火线划一道风',async({page})=>{
  await farm(page)
  await aim(page,1162,428,'cover')
  await hold(page,790)
  await page.mouse.up()
  await watch(page,'scorched').toBeGreaterThan(.005)
  await tool(page,'御风')
  await aim(page,1160,414,'cover')
  await hold(page,280)
  await page.mouse.move(1323,410)
  await page.mouse.up()
  await watch(page,'gust').toBeGreaterThan(.05)
  await watch(page,'soot').toBeGreaterThan(.002)
  await watch(page,'scorched').toBeGreaterThan(.55)
  expect(await read(page,'earth')).toBe(0)
  await capture(page,'wind-on-wheat')
  // Follow the head of the fire with the normal controls. A sustained
  // crosswind carries the plume past the next row as the crop burns.
  await page.keyboard.press('F2')
  await look(page,170,43)
  const smoke=await read(page,'soot')
  const burnt=await read(page,'scorched')
  await watch(page,'scorched').toBeGreaterThan(burnt+1.5)
  expect(smoke).toBeGreaterThan(0)
  await capture(page,'field-plume')
})

for(const reverse of [false,true])test('金穗原在渠水与麦穗之间引热，先选'+(reverse?'渠水':'麦穗'),async({page})=>{
  await farm(page)
  await aim(page,1162,428,'cover')
  await page.mouse.click(1162,428)
  await watch(page,'spent').toBeGreaterThanOrEqual(8192)
  const before=await read(page,'spent')
  const field=[1162,428,'cover'] as const,canal=[998,480,'water'] as const
  const first=reverse?canal:field,last=reverse?field:canal
  await aim(page,first[0],first[1],first[2])
  await hold(page,360)
  await page.mouse.move(last[0],last[1],{steps:3})
  await capture(page,reverse?'from-water':'to-water')
  await page.mouse.up()
  await watch(page,'transfer').toBeGreaterThan(15000)
  // Redrawing a hot line is a thermal contact, never a second ignition.
  expect(await read(page,'spent')-before).toBeLessThanOrEqual(4096)
  expect(await read(page,'flood')).toBe(0)
})

test('金穗原把麦穗的余热拖向木栏，两端之间的麦行没有被当作一笔引火',async({page})=>{
  await farm(page)
  await aim(page,1182,524,'member')
  await aim(page,1162,428,'cover')
  await page.mouse.click(1162,428)
  await watch(page,'spent').toBeGreaterThanOrEqual(8192)
  const before=await read(page,'spent')
  await hold(page,410)
  await page.mouse.move(1182,524,{steps:5})
  await capture(page,'wood-link')
  await page.mouse.up()
  await watch(page,'transfer').toBeGreaterThan(10000)
  expect(await read(page,'spent')-before).toBeLessThanOrEqual(4096)
  expect(await read(page,'scorched')).toBe(0)
})

test('金穗原点着岸边的麦穗后亲手决堤，水赶到时仍有麦秆留下',{tag:'@timed'},async({page})=>{
  await farm(page)
  await aim(page,1162,428,'cover')
  // Between two real pointer releases a slow GPU or Playwright trace
  // can cost six seconds. Advance the browser's animation clock in
  // sub-200 ms frames so the game processes the entire elapsed interval.
  await page.clock.pauseAt(await page.evaluate(()=>Date.now())+5000)
  await page.mouse.down()
  await advance(page,445)
  await page.mouse.up()
  await advance(page,420)
  await watch(page,'field-fire').toBeGreaterThan(0)
  await page.keyboard.press('z')
  await page.keyboard.press('z')
  await page.mouse.move(1032,480)
  await advance(page,105)
  await expect(hud(page)).toHaveAttribute('data-surface','wall')
  await page.mouse.down()
  await advance(page,880)
  await page.mouse.up()
  await page.clock.resume()
  await watch(page,'flood').toBeGreaterThan(4)
  await watch(page,'soil').toBeGreaterThan(.05)
  await watch(page,'field-fire').toBe(0)
  // A spent stalk goes out on its own after burning 0.44 kg. The point
  // of this test is that the plants actually survive the advancing water.
  const fuel=await read(page,'scorched')
  expect(fuel).toBeGreaterThan(0)
  expect(fuel).toBeLessThan(.44)
  await capture(page,'field-rescued')
})

test('金穗原蓄力定沟向，击穿一段渠岸后低地积水',async({page})=>{
  await farm(page)
  await tool(page,'御风')
  await aim(page,1162,428,'cover')
  await hold(page,1120)
  await page.mouse.move(1215,427,{steps:3})
  await capture(page,'furrow-guide')
  await page.mouse.up()
  await watch(page,'earth').toBeGreaterThan(350)
  expect(await read(page,'flood')).toBe(0)
  await aim(page,1032,480,'wall')
  await hold(page,1100)
  await page.mouse.up()
  await watch(page,'flood').toBeGreaterThan(3)
  await watch(page,'soil').toBeGreaterThan(.15)
  await capture(page,'broken-bank')
  await page.keyboard.press('F2')
  await expect(hud(page)).toHaveAttribute('data-quiet','true')
  await look(page,131,124,54)
  await watch(page,'flood').toBeGreaterThan(16)
  await capture(page,'ditch-flow')
})

test('金穗原从水面向麦田拖曳，扬出的水落在岸上',async({page})=>{
  await farm(page)
  await tool(page,'御风')
  await aim(page,998,480,'water')
  await hold(page,420)
  await page.mouse.move(1162,428,{steps:5})
  await capture(page,'water-trajectory')
  await page.mouse.up()
  await watch(page,'soil').toBeGreaterThan(.1)
  expect(await read(page,'earth')).toBe(0)
  expect(await read(page,'spent')).toBeLessThanOrEqual(32)
  await capture(page,'irrigated')
})

test('风咏草原上瞄准树干施放御风，树干与冠层失支且没有生成火源',async({page})=>{
  await page.keyboard.press('m')
  await page.locator('.atlas-site[data-region="meadow"]').click()
  await expect(hud(page)).toHaveAttribute('data-region','meadow',{timeout:38_000})
  await watch(page,'tick').toBeGreaterThan(15)
  await tool(page,'御风')
  await look(page,-146,30)
  await page.keyboard.press('F2')
  await aim(page,783,258,'member')
  await capture(page,'oak-standing')
  await hold(page,1150)
  await page.mouse.up()
  await watch(page,'fallen').toBeGreaterThanOrEqual(2)
  const tick=await read(page,'tick')
  await watch(page,'tick').toBeGreaterThan(tick+250)
  expect(await read(page,'field-fire')).toBe(0)
  expect(await read(page,'earth')).toBe(0)
  await capture(page,'oak-fallen')
})

test.describe('田间触屏',()=>{
  test.use({hasTouch:true,viewport:{width:844,height:390},reducedMotion:'reduce'})
  test('触屏引火后换御风，即使蓄满，长划仍然送风',{tag:'@timed'},async({page})=>{
    await page.getByRole('button',{name:'打开世界地图'}).tap()
    await page.locator('.atlas-site[data-region="farm"]').tap()
    await expect(hud(page)).toHaveAttribute('data-region','farm',{timeout:38000})
    await watch(page,'tick').toBeGreaterThan(15)
    const touch=await page.context().newCDPSession(page)
    const press=()=>touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:614,y:185,id:1}]})
    const lift=()=>touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
    try{
      await page.clock.pauseAt(await page.evaluate(()=>Date.now())+5000)
      await press()
      await advance(page,485)
      expect(await hud(page).getAttribute('data-surface')).toBe('cover')
      await lift()
      await advance(page,710)
      expect(await read(page,'field-fire')).toBeGreaterThan(0)
      await page.getByRole('button',{name:'御风',exact:true}).tap()
      await press()
      await advance(page,1150)
      expect(await hud(page).getAttribute('data-surface')).toBe('cover')
      await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:742,y:180,id:1}]})
      await advance(page,95)
      await capture(page,'wheat-touch')
      await lift()
      await advance(page,460)
      expect(await read(page,'gust')).toBeGreaterThan(.05)
      expect(await read(page,'earth')).toBe(0)
      expect(await read(page,'soot')).toBeGreaterThan(0)
    }finally{
      await page.clock.resume()
      await touch.detach()
    }
  })
})

test('星栖村店面起火和相邻构件坍塌，隐藏界面仍能施法',async({page})=>{
  await aim(page,97,344,'member')
  await page.keyboard.press('F2')
  await expect(hud(page)).toHaveAttribute('data-quiet','true')
  await hold(page,1140)
  await page.mouse.up()
  await watch(page,'scorched').toBeGreaterThan(1)
  await watch(page,'fallen').toBeGreaterThan(2)
  await look(page,-141,34)
  await capture(page,'timber-collapse')
})
