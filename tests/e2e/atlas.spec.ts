import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from './fixture'
import { ATLAS_KEY, regionIds } from '../../src/field/atlas/routes'

const hud = (page: Page) => page.getByTestId('village-hud')
const auditCity = async (page: Page) => {
  const audit = await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()
  expect(audit.violations.map(v=>[v.id,v.nodes.map(n=>n.target)])).toEqual([])
}
const site = (page: Page, id: string) => page.locator('.atlas-site[data-region="' + id + '"]')
const at = async (page: Page, id: string) => {
  await expect(hud(page)).toHaveAttribute('data-region',id,{ timeout: 30000 })
  await expect(page.getByRole('dialog')).toHaveCount(0)
}
const map = async (page: Page) => {
  await page.keyboard.press('m')
  await expect(page.getByRole('dialog')).toHaveAccessibleName('世界地图')
}
const walk = async (page: Page, key: string, id: string) => {
  await page.keyboard.down('Shift')
  await page.keyboard.down(key)
  try { await at(page,id) } finally {
    await page.keyboard.up(key)
    await page.keyboard.up('Shift')
  }
}

test('地图只为实地探索过的地点开放传送，重访、重试和切关保留发现', async ({ page }) => {
  test.setTimeout(105000)
  await page.goto('/#village')
  await at(page, 'village')
  await page.keyboard.press('3')
  await map(page)
  const tick = await hud(page).getAttribute('data-tick')
  await expect(page.locator('.atlas-site[data-state="locked"]')).toHaveCount(regionIds.length-1)
  await site(page,'sanctum').click()
  await expect(page.locator('.atlas-itinerary')).toContainText('风咏草原')
  await expect(hud(page)).toHaveAttribute('data-region','village')
  await expect(hud(page)).toHaveAttribute('data-tick',tick!)
  await page.getByRole('button', { name: /标记路线/ }).click()
  await expect(page.locator('.v-quest')).toContainText('向北')
  await walk(page,'w','meadow')
  await expect(hud(page)).toHaveAttribute('data-slot','3')
  await expect(hud(page)).toHaveAttribute('data-chapter','free')
  await expect(page.locator('.v-quest')).toContainText('霜冠雪山')
  await map(page)
  await expect(site(page,'snow')).toHaveAttribute('data-state','locked')
  await page.getByRole('button',{name:'传送至 · 星栖村'}).click()
  await at(page,'village')
  await page.reload()
  await at(page,'village')
  await map(page)
  await site(page,'meadow').click()
  await at(page,'meadow')
  // Keep a persistent ring for the restart check. A bolt can hit the
  // streamside props and expire between two browser frames.
  await page.keyboard.press('2')
  await expect(hud(page)).toHaveAttribute('data-slot','2')
  await page.keyboard.press('q')
  await expect(hud(page)).toHaveAttribute('data-circles','0.00,6.00')
  await page.keyboard.press('r')
  await expect(hud(page)).toHaveAttribute('data-circles','')
  await at(page,'meadow')
  await page.keyboard.press('j')
  await page.getByTitle('进入双生花庭').click()
  await at(page,'village')
  await expect(hud(page)).toHaveAttribute('data-chapter','twins')
  await map(page)
  await expect(site(page,'meadow')).toHaveAttribute('data-state','open')
  await page.keyboard.press('m')
  await at(page,'village')
})

test('全部地区可连续载入，切换地形不会带入旧场景的法阵和目标', async ({ page }) => {
  test.setTimeout(105000)
  const errors: string[] = []
  page.on('pageerror', err => errors.push(err.message))
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
  await page.addInitScript(([key,list]) => localStorage.setItem(key,list),[ATLAS_KEY,JSON.stringify(regionIds)])
  await page.goto('/#village')
  await at(page,'village')
  await page.keyboard.press('e')
  await page.keyboard.press('f')
  await expect(hud(page)).toHaveAttribute('data-prepared','1')
  for (const id of [...regionIds.filter(id => id !== 'village'),'village']) {
    await map(page)
    await site(page,id).click()
    await at(page,id)
    await expect(hud(page)).toHaveAttribute('data-chapter','free')
    await expect(hud(page)).toHaveAttribute('data-prepared','0')
    await expect(hud(page)).toHaveAttribute('data-active','0')
    await expect(hud(page)).toHaveAttribute('data-mode','staff')
    await expect(page.locator('.v-world')).toBeFocused()
    if (id === 'capital') {
      await page.keyboard.down('w')
      try {
        await expect(hud(page)).toHaveAttribute('data-y','1.540',{timeout:22000})
      } finally { await page.keyboard.up('w') }
    }
    if (id === 'snow' || id === 'desert') {
      await page.keyboard.press('t')
      const precipitation = id === 'snow' ? '雨' : '雪'
      await expect(page.locator('.v-odds div').filter({hasText:precipitation}).locator('dd')).toHaveText('0%')
      await page.keyboard.press('Escape')
    }
    if (id === 'academy') {
      const viewport = page.viewportSize()!
      for (const width of [320,390,412]) {
        await page.setViewportSize({width,height:740})
        await expect.poll(() => page.locator('.v-location h1').evaluate(title =>
          title.getBoundingClientRect().right < document.querySelector('.v-tools button')!.getBoundingClientRect().left
        )).toBe(true)
      }
      await page.setViewportSize(viewport)
    }
  }
  expect(errors).toEqual([])
})

async function visitCapital(page: Page) {
  await page.addInitScript(key => localStorage.setItem(key,JSON.stringify(['village','capital'])),ATLAS_KEY)
  const elaina = process.env.ARCANUM_KKS === '1' && process.env.ARCANUM_OFFLINE === '1'
  await page.goto(elaina ? '/?avatar=kks#village' : '/#village')
  await at(page,'village')
  await map(page)
  await site(page,'capital').click()
  await at(page,'capital')
}

test('皇城坊图可引路，G 进殿登阶并从原门返回，室内可直接使用世界地图',async ({page})=>{
  test.setTimeout(130000)
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  await visitCapital(page)
  const view=hud(page)
  await page.keyboard.press('3')
  await page.keyboard.press('n')
  await expect(page.getByRole('dialog')).toHaveAccessibleName('皇城坊图')
  const tick=await view.getAttribute('data-tick')
  expect(await page.locator('[data-building]').count()).toBeGreaterThanOrEqual(39)
  await page.getByRole('button',{name:'查看摘星台'}).click()
  await expect(page.locator('.city-entry')).toContainText('浑天仪')
  await page.keyboard.press('g')
  await expect(view).toHaveAttribute('data-tick',tick!)
  await expect(view).not.toHaveAttribute('data-room',/.+/)
  await page.getByRole('button',{name:'查看承天殿'}).click()
  await page.getByRole('button',{name:'标记步行路线'}).click()
  await expect(view).toHaveAttribute('data-address','hall')
  const move=async (key:string,attribute:string,value:string)=>{
    await page.keyboard.down(key)
    try { await expect(view).toHaveAttribute(attribute,value,{timeout:28000}) }
    finally { await page.keyboard.up(key) }
  }
  await move('w','data-door','hall')
  await expect(page.locator('.v-door')).toHaveAttribute('aria-keyshortcuts','G')
  await page.keyboard.press('n')
  await expect(page.locator('.city-entry')).toContainText('已到门前')
  await page.keyboard.press('n')
  await auditCity(page)
  await page.keyboard.press('g')
  await expect(view).toHaveAttribute('data-room','hall')
  await expect(view).toHaveAttribute('data-slot','3')
  await expect(view).toHaveAttribute('data-explored','village capital')
  await expect(page.locator('.v-world')).toBeFocused()
  await move('w','data-y','1.130')
  await move('s','data-door','hall')
  const air = page.getByRole('group', {name: '室内通风'})
  await expect(air).toContainText('密闭')
  await expect(air.getByText('相对外界气压')).toBeHidden()
  await air.locator('summary').click()
  await expect(air.getByText('相对外界气压')).toBeVisible()
  await air.getByRole('button', {name: '开南门'}).click()
  await expect(air).toContainText('通风')
  if (process.env.ARCANUM_CAPTURE) await page.screenshot({path:test.info().outputPath('hall-air.png')})
  await air.getByRole('button', {name: '关南门'}).click()
  await expect(air).toContainText('密闭')
  await page.keyboard.press('n')
  await expect(page.getByRole('button',{name:'查看承天殿'})).toHaveAttribute('aria-pressed','true')
  await expect(page.locator('.city-entry')).toContainText('室内')
  await page.keyboard.press('n')
  await page.getByRole('button',{name:'离开承天殿'}).click()
  await expect(view).not.toHaveAttribute('data-room','hall')
  await expect(view).toHaveAttribute('data-y','1.540')
  await expect(view).toHaveAttribute('data-z','-13.680')
  await page.keyboard.press('g')
  await expect(view).toHaveAttribute('data-room','hall')
  await page.keyboard.press('r')
  await expect(view).toHaveAttribute('data-room','hall')
  await map(page)
  await expect(page.locator('.atlas-site[data-state="locked"]')).toHaveCount(regionIds.length-2)
  await site(page,'village').click()
  await at(page,'village')
  await expect(view).not.toHaveAttribute('data-room',/.+/)
  await expect(view).toHaveAttribute('data-explored','village capital')
  expect(errors).toEqual([])
})

test.describe('小屏地图', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 568 } })
  test('触屏可选择门牌、用摇杆进店、从室内引路去对街，再返回门外',async ({page})=>{
    test.setTimeout(100000)
    await visitCapital(page)
    await page.locator('.v-quest').tap()
    await expect(page.getByRole('dialog')).toHaveAccessibleName('皇城坊图')
    await auditCity(page)
    for (const [width,height] of [[320,568],[844,390],[390,844]]) {
      await page.setViewportSize({width,height})
      await expect.poll(()=>page.locator('.city-body').evaluate(e=>
        e.scrollWidth<=e.clientWidth && e.scrollHeight<=e.clientHeight+1)).toBe(true)
      await expect.poll(()=>page.locator('[data-building]').evaluateAll(list=>list.every(b=>{
        const r=b.getBoundingClientRect()
        return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('button')===b
      }))).toBe(true)
      await expect(page.locator('[data-building="hall"]')).toHaveText('承天殿',{useInnerText:true})
    }
    const walkAhead=async(id:string)=>{
      await expect(hud(page)).toHaveAttribute('data-address',id)
      const stick=(await page.locator('.v-joystick').boundingBox())!
      await page.mouse.move(stick.x+stick.width*.5,stick.y+stick.height*.25)
      await page.mouse.down()
      try { await expect(hud(page)).toHaveAttribute('data-door',id,{timeout:21000}) }
      finally { await page.mouse.up() }
      await page.locator('.v-door').tap()
      await expect(hud(page)).toHaveAttribute('data-room',id)
    }
    await page.getByRole('button',{name:'查看栖霞茶楼'}).tap()
    await page.getByRole('button',{name:'标记步行路线'}).tap()
    await walkAhead('teahouse')
    await page.locator('.v-quest').tap()
    await page.getByRole('combobox',{name:'按街巷选择建筑'}).selectOption('dyer')
    await page.getByRole('button',{name:'出门并引路'}).tap()
    await walkAhead('dyer')
    await page.locator('.v-quest').tap()
    await page.getByRole('dialog').getByRole('button',{name:'回到门外',exact:true}).tap()
    await expect(hud(page)).not.toHaveAttribute('data-room',/.+/)
    await expect(hud(page)).toHaveAttribute('data-door','dyer')
    await expect(page.locator('.v-world')).toBeFocused()
    await page.locator('.v-door').tap()
    await expect(hud(page)).toHaveAttribute('data-room','dyer')
    await page.getByRole('button',{name:'打开世界地图'}).tap()
    await page.getByRole('dialog').getByRole('button',{name:/皇城坊图/}).tap()
    await expect(page.getByRole('dialog')).toHaveAccessibleName('皇城坊图')
    await page.getByRole('dialog').getByRole('button',{name:'世界地图',exact:true}).tap()
    await site(page,'mine').tap()
    await page.getByRole('button',{name:'出门并引路'}).tap()
    await expect(hud(page)).not.toHaveAttribute('data-room',/.+/)
    await expect(hud(page)).toHaveAttribute('data-door','dyer')
    await expect(page.locator('.v-quest')).toContainText('晶脉矿山')
    await expect(hud(page)).toHaveAttribute('data-explored','village capital')
  })
  test('限制存储时仍能从南门探索、使用小地图并点按传送', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', { get() { throw new Error('disabled') } })
    })
    await page.goto('/#village')
    await at(page,'village')
    await walk(page,'s','farm')
    await expect(page.getByRole('status')).toContainText('仅本次旅途有效')
    await page.getByRole('button',{name:'打开世界地图'}).tap()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toHaveAccessibleName('世界地图')
    await expect(site(page,'village')).toHaveAttribute('data-state','open')
    for (const [width,height] of [[320,568],[640,360],[390,844]]) {
      await page.setViewportSize({width,height})
      await expect.poll(() => dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
      await expect.poll(() => page.locator('.atlas-site').evaluateAll(sites => sites.every(node => {
        const r = node.getBoundingClientRect()
        return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('button') === node
      }))).toBe(true)
    }
    await site(page,'village').tap()
    await at(page,'village')
  })
})
