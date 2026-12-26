import {expect,test} from './fixture'

const cup=`mtllib https://cavity.invalid/materials.mtl
v 0 0 0
v 1 0 0
v 1 0 1
v 0 0 1
v 0 1 0
v 1 1 0
v 1 1 1
v 0 1 1
f 1 2 3 4
f 1 2 6 5
f 2 3 7 6
f 3 4 8 7
f 4 1 5 8
`

test('模型内腔识别、本地导入、截面预览和零冲量试放',async({page})=>{
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{if(r.url().includes('cavity.invalid')) errors.push('unexpected network request')})
  await page.goto('/#workshop')
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  await button('物理装配').click()
  await button('选择实验').click()
  await button('动态容器').click()
  const panel=page.locator('.pour')
  await expect(panel).toContainText('末态保留',{timeout:25000})
  await panel.getByText('从模型识别内腔',{exact:true}).click()
  const preview=panel.locator('.cavity')
  await expect(preview).toContainText('开放 1 腔 · 密闭 0 腔 · 4 个开口面')
  await expect(preview.getByRole('img')).toBeVisible()
  await preview.getByRole('slider',{name:'内腔水平切片'}).fill('3')
  await expect(preview.getByRole('slider',{name:'内腔水平切片'})).toHaveAttribute('aria-valuetext',/^第 4 层，共 \d+ 层$/)
  if(process.env.ARCANUM_CAPTURE) await page.screenshot({path:test.info().outputPath('cavity.png')})
  await button('密闭方罐').click()
  await expect(preview).toContainText('密闭 1 腔 · 0 个开口面')
  const file=page.getByLabel('本地容器模型')
  await file.setInputFiles({name:'solid.obj',mimeType:'text/plain',buffer:Buffer.from(cup+'f 5 6 7 8\n')})
  await expect(preview.getByRole('alert')).toContainText('未识别出可用内腔')
  await expect(button('零冲量试放')).toHaveCount(0)
  await file.setInputFiles({name:'open.obj',mimeType:'text/plain',buffer:Buffer.from(cup)})
  await expect(preview).toContainText('36 个开口面')
  await preview.getByLabel('最长边').selectOption('30')
  await expect(preview).toContainText('容量约 27.00 L')
  await page.setViewportSize({width:360,height:720})
  await button('调整条件').click()
  expect(await panel.evaluate(p=>p.scrollWidth<=p.clientWidth+1)).toBe(true)
  await button('零冲量试放').click()
  await expect(panel).toContainText('自定义内腔已选用')
  await expect(panel).toContainText('末态保留 100.0%',{timeout:25000})
  await panel.getByText('自定义内腔已选用').click()
  await expect(panel.getByLabel('内腔截面')).toHaveValue(/\^{6}/)
  await expect(panel).toContainText('每格边长 5.00 cm')
  await panel.getByText('装填与封口',{exact:true}).click()
  await panel.getByLabel('封闭所有开口').check()
  await button('油水与冰').click()
  await expect(panel).toContainText('壶内油 2.938 kg',{timeout:25000})
  await expect(panel).toContainText(/气压 101\.3[23] kPa/)
  expect(await panel.evaluate(p=>p.scrollWidth<=p.clientWidth+1)).toBe(true)
  expect(errors).toEqual([])
})
