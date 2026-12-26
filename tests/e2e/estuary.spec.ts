import {expect,test} from './fixture'

test('动态容器倾转、三维回放、静放对照与窄屏',async({page})=>{
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error') errors.push(m.text())})
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  await page.goto('/#workshop')
  await button('物理装配').click()
  await button('选择实验').click()
  await button('动态容器').click()
  const panel=page.locator('.pour')
  await expect(panel).toContainText('留量达标',{timeout:22000})
  await expect(panel.locator('canvas')).toBeVisible()
  await page.getByLabel('倾转时间轴').fill('12')
  if(process.env.ARCANUM_CAPTURE) await page.screenshot({path:test.info().outputPath('pour.png')})
  await page.getByLabel('倾倒力度（角冲量）',{exact:true}).fill('0')
  await button('八角杯').click()
  await expect(panel).toContainText('末态保留 100.0%')
  await panel.getByText('自定义内腔',{exact:true}).click()
  const custom=page.getByLabel('内腔截面')
  await custom.fill('### #.# ###\n\n^^^ ^.^ ^^^')
  await button('按截面试放').click()
  await expect(panel).toContainText('自定义内腔已选用')
  await expect(panel).toContainText('末态保留 100.0%')
  await panel.getByText('自定义内腔已选用').click()
  await page.setViewportSize({width:360,height:720})
  await panel.getByText('查看地阵与质量收支').click()
  await expect(panel).toContainText('vessel_mass_at')
  expect(await panel.evaluate(p=>p.scrollWidth<=p.clientWidth+1)).toBe(true)
  expect(errors).toEqual([])
})

test('踏冰渡渠中伊蕾娜直接踏破薄冰，补冰后步行过河',async({page})=>{
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  const local=process.env.ARCANUM_KKS==='1'&&process.env.ARCANUM_OFFLINE==='1'
  const model=local&&page.waitForResponse(r=>r.url().endsWith('/.local/kks-look/avatar.glb')&&r.ok())
  await page.goto(local?'/?avatar=kks#village':'/#village')
  if(model) await model
  const hud=page.getByTestId('village-hud'), goal=page.getByTestId('journey-goal')
  await expect(hud).toBeVisible({timeout:30000})
  await page.keyboard.press('j')
  await page.getByTitle('进入踏冰渡渠',{exact:true}).click()
  await expect(hud).toHaveAttribute('data-chapter','crossing',{timeout:20000})
  const walk=async(name:RegExp)=>{
    await page.keyboard.down('w')
    const result=page.getByRole('button',{name})
    try {await expect(result).toBeVisible({timeout:16000})}
    finally {await page.keyboard.up('w')}
    return result
  }
  const lost=await walk(/冰面失稳落水/)
  await lost.click()
  await expect(goal).toContainText(/薄带 [56]\./,{timeout:18000})
  await page.keyboard.press('1')
  for(const t of [/薄带 (19|20)\./,/薄带 3\d\./]){
    await page.keyboard.press('Space')
    await expect(goal).toContainText(t)
    await expect(page.getByLabel('施法操作',{exact:true})).not.toHaveAttribute('data-gesture','staff')
  }
  await page.keyboard.down('w')
  await expect(goal).toContainText(/脚载 [6-9]\d\d N/)
  await page.keyboard.up('w')
  if(process.env.ARCANUM_CAPTURE) await page.screenshot({path:test.info().outputPath('crossing.png')})
  await walk(/踏冰渡渠成功/)
  expect(errors).toEqual([])
})
