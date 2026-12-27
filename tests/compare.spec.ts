import { expect, test, type Page } from '@playwright/test'
import { PDFDocument, rgb } from 'pdf-lib'
import { chineseText } from '../src/lib/exampleText'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

// Use a standard CJK PDF encoding and the bundled PDF.js CMaps, without installing fonts.
async function chinesePdf(name:string, pages:string[]){
  const doc=await PDFDocument.create()
  const draw=chineseText(doc)
  for(const body of pages){
    const page=doc.addPage([440,240])
    draw(page,body,32,138,18,rgb(0,0,0))
  }
  return {name, mimeType:'application/pdf', buffer:Buffer.from(await doc.save())}
}

test('中文合同插入一页后仍定位到对应页，并标出删去的否定词',async({page},info)=>{
  await page.goto('/#compare')
  await page.locator('input[type=file]').setInputFiles([
    await chinesePdf('合同原稿.pdf',['第一条：服务范围。','第二条：乙方不得向第三方转让。']),
    await chinesePdf('合同修订.pdf',['第一条：服务范围。','新增条款：双方须书面确认。','第二条：乙方得向第三方转让。']),
  ])
  const items=page.locator('.change-item')
  await expect(items).toHaveCount(2)
  await expect(items.first().locator('mark')).toContainText('双方须书面确认')
  await expect(items.last().locator('mark')).toHaveText('不')
  await items.last().click()
  await expect(page.getByLabel('原稿页码',{exact:true})).toHaveValue('1')
  await expect(page.getByLabel('修订稿页码',{exact:true})).toHaveValue('2')
  await expect(page.locator('canvas.compare-canvas')).toHaveCount(2)
  await page.screenshot({path:info.outputPath('chinese-contract.png'),fullPage:true})
})

async function pdf(name: string, ...pages: string[]) {
  const doc = await PDFDocument.create()
  for (const text of pages) doc.addPage([550, 220]).drawText(text, { x: 25, y: 135, size: 24 })
  return { name, mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) }
}

async function scan(page: Page, ink: string) {
  const data = await page.evaluate(color => {
    const canvas = document.createElement('canvas')
    canvas.width = 1100
    canvas.height = 160
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = color
    ctx.font = '60px Arial'
    ctx.fillText('13800138000', 50, 105)
    return canvas.toDataURL().split(',')[1]
  }, ink)
  return { name: ink + '.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') }
}

test('合同示例逐字标出改价、改期、删词和新增条款，支持导出对比报告', async ({ page }, info) => {
  await page.goto('/')
  await page.locator('.home-grid').getByText('图片与 PDF 对比', { exact: true }).click()
  await expect(page).toHaveURL(/#compare$/)
  await button(page, '试用示例').click()
  const changes = page.locator('.change-item')
  await expect(changes.first().locator('mark')).toHaveText(['2', '8'])
  await expect(changes.nth(1).locator('mark')).toHaveText(['30', '15'])
  await expect(changes.nth(2).locator('mark')).toHaveText('不')
  await expect(changes.last().locator('mark')).toContainText('转让前须书面通知乙方')
  await expect(page.locator('canvas.compare-canvas')).toHaveCount(2)
  await page.waitForFunction(() => Array.from(document.querySelectorAll<HTMLCanvasElement>('canvas.compare-canvas'))
    .every(canvas => canvas.width > 300 && canvas.height > 300))
  await page.mouse.move(0, 0)
  await page.screenshot({ path: info.outputPath('compare.png'), fullPage: true, animations: 'disabled' })
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    button(page, '导出 TXT').click(),
  ])
  expect(download.suggestedFilename()).toMatch(/\.txt$/i)
  const report = await readFile(await download.path(), 'utf8')
  expect(report).toContain('人民币12,500元')
  expect(report).toContain('人民币18,500元')
  expect(report).toContain('转让前须书面通知乙方')
  expect(report).toContain('甲方不得向第三方转让使用权')
  await page.setViewportSize({ width: 360, height: 800 })
  await page.screenshot({ path: info.outputPath('compare-mobile.png'), fullPage: true, animations: 'disabled' })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  await page.locator('.language-switch').click()
  await expect(page.locator('h1')).toHaveText('Image & PDF Compare')
  await expect(changes.first().locator('mark')).toHaveText(['2', '8'])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

test('重点标签、类型和复核状态交叉筛选，切换语言和画面模式保留进度', async ({ page }) => {
  await page.goto('/#compare')
  await button(page, '试用示例').click()
  const items = page.locator('.change-item')
  const category = (key:string) => page.locator('.focus-strip [data-focus='+key+']')
  const type = page.getByLabel('差异类型',{exact:true})
  const status = page.getByLabel('复核状态',{exact:true})
  await expect(items).toHaveCount(5)
  await expect(page.locator('.focus-strip strong')).toHaveText(['5','1','1','1','1','1'])
  await category('amount').click()
  await type.selectOption('edit')
  await status.selectOption('pending')
  await expect(items).toHaveCount(1)
  await button(page, '标记为已复核 · 1').click()
  await expect(items).toHaveCount(0)
  await expect(page.locator('.review-progress')).toContainText('已复核 1 / 5')
  await category('percent').click()
  await expect(items.locator('mark')).toHaveText(['5', '8'])
  for (const label of ['原稿页码','修订稿页码']) await expect(page.getByLabel(label,{exact:true})).toHaveValue('1')
  await type.selectOption('remove')
  await expect(items).toHaveCount(0)
  await button(page, '清除筛选').click()
  await expect(items).toHaveCount(5)
  await status.selectOption('reviewed')
  await expect(items.locator('mark')).toHaveText(['2', '8'])
  await button(page, '画面差异').click()
  await expect(page.locator('.visual-finding')).toHaveCount(2)
  await page.locator('.visual-finding').last().click()
  await page.locator('.language-switch').click()
  await button(page, 'Text changes').click()
  await expect(page.getByLabel('Review status')).toHaveValue('reviewed')
  await expect(button(page,'Mark as pending · 1')).toHaveAttribute('aria-pressed','true')
  await expect(page.getByLabel('Original page',{exact:true})).toHaveValue('0')
  await page.locator('.language-switch').click()
  await button(page,'交换左右').click()
  await button(page,'取消').click()
  await page.locator('input[type=file]').setInputFiles([await pdf('a.pdf','A'),await pdf('b.pdf','B')])
  await button(page,'取消').click()
  await button(page,'画面差异').click()
  await expect(page.getByLabel('原稿页码',{exact:true})).toHaveValue('0')
  await button(page,'文字差异').click()
  await page.getByLabel('整份 OCR',{exact:true}).click()
  await button(page, '取消').click()
  await expect(button(page,'取消复核 · 1')).toHaveAttribute('aria-pressed','true')
  await page.getByLabel('忽略空白').click()
  await button(page, '重新对比').click()
  await expect(status).toHaveValue('all')
  await expect(page.locator('.review-progress progress')).toHaveJSProperty('value',0)
})

test('长合同手动翻页不丢失当前组，在待复核列表中可逐项完成复核',async ({page})=>{
  await page.goto('/#compare')
  const pages = Array.from({length:52},(_,i)=>'Section '+i+' next payment USD ')
  await page.locator('input[type=file]').setInputFiles([
    await pdf('old.pdf',...pages.map(x=>x+'120')),
    await pdf('new.pdf',...pages.map(x=>x+'150')),
  ])
  await button(page,'下一组').click()
  await expect(page.locator('.change-item')).toHaveCount(2)
  await button(page,'原稿上一页').click()
  await expect(page.locator('.change-item')).toHaveCount(2)
  await button(page,'下一处').click()
  await expect(page.getByLabel('原稿页码',{exact:true})).toHaveValue('51')
  await button(page,'标记为已复核 · 52').click()
  await button(page,'清空').click()
  await button(page,'清除标记并继续').click()
  await button(page,'试用示例').click()
  await button(page,'待复核 5').click()
  for (let i=1;i<=5;i++) await button(page,'标记为已复核 · '+i).click()
  await expect(page.getByText('已完成全部复核',{exact:true})).toBeVisible()
  await button(page,'清除筛选').click()
  await button(page,'取消复核 · 2').click()
  await expect(button(page,'待复核 1')).toBeVisible()
})

test('筛选后仍导出所有文字变化和复核状态，A4 报告可在本地重新打开', async ({page},info) => {
  await page.goto('/#compare')
  await button(page,'试用示例').click()
  await button(page,'标记为已复核 · 1').click()
  await button(page,'标记为已复核 · 3').click()
  await page.getByLabel('复核状态',{exact:true}).selectOption('pending')
  await expect(page.locator('.change-item')).toHaveCount(3)
  const download = async (name:string) => {
    const [file] = await Promise.all([page.waitForEvent('download'),button(page,name).click()])
    return file
  }
  const text = await readFile(await (await download('导出 TXT')).path(),'utf8')
  expect(text).toContain('文字差异共 5 · 已复核 2 · 待复核 3')
  expect(text).toContain('1. 修改 · 金额 · 已复核')
  expect(text).toContain('3. 删除 · 否定词 · 已复核')
  expect(text).toContain('4. 修改 · 百分比 · 待复核')
  expect(text).toContain('5. 新增 · 其他 · 待复核')
  const file = await download('导出 PDF 报告')
  expect(file.suggestedFilename()).toMatch(/文字对比报告\.pdf$/)
  const path = info.outputPath('LocalDoc-report.pdf')
  await file.saveAs(path)
  const doc = await PDFDocument.load(await readFile(path))
  expect(doc.getTitle()).toBe('LocalDoc · 文字对比报告')
  expect(doc.getPage(0).getWidth()).toBeCloseTo(595.28,1)
  expect(doc.getPage(0).getHeight()).toBeCloseTo(841.89,1)
  await page.goto('/#toImages')
  await page.locator('input[type=file]').setInputFiles(path)
  const rendered = await download('下载当前页')
  await rendered.saveAs(info.outputPath('report-page.png'))
  const { PNG } = createRequire(import.meta.url)('pngjs')
  const {data} = PNG.sync.read(await readFile(await rendered.path()))
  let red = 0, green = 0
  for (let i=0;i<data.length;i+=4) {
    if (data[i] > data[i+1]+65 && data[i] > data[i+2]+35) red++
    if (data[i+1] > data[i]+50 && data[i+1] > data[i+2]+15) green++
  }
  expect(red).toBeGreaterThan(100)
  expect(green).toBeGreaterThan(100)
})

test('画面逐页扫描可跳过相同页，定位修改和单侧多出的页面', async ({page},info) => {
  await page.goto('/#compare')
  await page.locator('input[type=file]').setInputFiles([
    await pdf('A.pdf','Identical page','Amount USD 110'),
    await pdf('B.pdf','Identical page','Amount USD 170','Additional appendix'),
  ])
  await button(page,'画面差异').click()
  await expect(page.locator('.visual-summary')).toContainText('已检查 3 / 3 页')
  await expect(page.locator('.visual-finding')).toHaveCount(2)
  await page.locator('.visual-finding[data-kind=changed]').click()
  await expect(page.getByLabel('原稿页码',{exact:true})).toHaveValue('1')
  await page.locator('.visual-finding[data-kind=revision]').click()
  await expect(page.getByLabel('修订稿页码',{exact:true})).toHaveValue('2')
  await expect(page.getByText('此侧无对应页',{exact:true})).toBeVisible()
  await button(page,'重新检查').click()
  await expect(page.locator('.visual-finding')).toHaveCount(2)
  await page.setViewportSize({width:320,height:680})
  await page.locator('.language-switch').click()
  await expect(page.getByText('Revision only',{exact:true})).toBeVisible()
  await page.screenshot({path:info.outputPath('visual-mobile.png'),fullPage:true})
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})

test('双页合同的差异定位、交换原稿和修订稿、清空和相同文件复核', async ({ page }) => {
  await page.goto('/#compare')
  const original = await pdf('原稿.pdf', 'Fee USD 3456', 'Warranty 12 months')
  const revision = await pdf('修订稿.pdf', 'Fee USD 3956', 'Warranty 18 months')
  const input = page.locator('input[type=file]')
  await input.setInputFiles(original)
  await expect(button(page, '更换原稿')).toContainText(original.name)
  await input.setInputFiles(revision)
  const changes = page.locator('.change-item')
  await expect(changes).toHaveCount(2)
  await expect(changes.first().locator('mark')).toHaveText(['4', '9'])
  await changes.first().click()
  const checkPages = async (index: number) => {
    for (const side of ['原稿页码', '修订稿页码']) {
      await expect(page.getByLabel(side, { exact: true })).toHaveJSProperty('selectedIndex', index)
    }
  }
  await button(page, '下一处').click()
  await checkPages(1)
  await button(page, '上一处').click()
  await checkPages(0)
  await changes.last().click()
  await checkPages(1)
  await button(page, '交换左右').click()
  await expect(changes.first().locator('mark')).toHaveText(['9', '4'])
  await button(page, '清空').click()
  await expect(button(page, '试用示例')).toBeVisible()
  await expect(changes).toHaveCount(0)
  await input.setInputFiles([original, { ...original, name: '副本.pdf' }])
  await expect(page.getByText(/未发现文字差异/)).toBeVisible()
  await expect(changes).toHaveCount(0)
})

test('修订稿先添加，原稿损坏时只替换错误的一侧', async ({ page }) => {
  await page.goto('/#compare')
  const revision = await pdf('有效修订稿.pdf', 'Rate 25%')
  const original = await pdf('有效原稿.pdf', 'Rate 20%')
  async function select(label: string, file: typeof original) {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button(page, label).click()])
    await chooser.setFiles(file)
  }
  await select('选择修订稿', revision)
  await expect(button(page, '更换修订稿')).toContainText(revision.name)
  await select('选择原稿', { name: '损坏.png', mimeType: 'image/png', buffer: Buffer.from('broken') })
  await expect(page.getByRole('alert').filter({ hasText: '无法打开文件' })).toContainText('原稿')
  await select('更换原稿', original)
  await expect(page.locator('.change-item mark')).toHaveText(['0', '5'])
  await expect(button(page, '更换修订稿')).toContainText(revision.name)
})

test('离线从首页混选图片和 PDF，通过 OCR 找到一位数字的变化', async ({ page, context }) => {
  await page.goto('/')
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await context.setOffline(true)
  await page.reload()
  await page.locator('input[type=file]').setInputFiles([
    await scan(page, 'black'),
    await pdf('修订稿.pdf', '13800139000'),
  ])
  await page.getByRole('dialog').getByText('图片与 PDF 对比', { exact: true }).click()
  await expect(page.locator('.change-item mark')).toHaveText(['8', '9'], { timeout: 45_000 })
})

test('同一段文字的两张图片可切换到画面差异检查墨色变化', async ({ page }) => {
  await page.goto('/#compare')
  await page.locator('input[type=file]').setInputFiles([await scan(page, 'black'), await scan(page, 'navy')])
  await expect(page.getByText(/未发现文字差异/)).toBeVisible({ timeout: 55_000 })
  await button(page, '画面差异').click()
  await expect(page.getByText(/像素变化/).first()).toBeVisible()
  await expect(page.getByText(/像素变化/).first()).toContainText(/[1-9]/)
  await button(page, '文字差异').click()
  await expect(page.getByText(/未发现文字差异/)).toBeVisible()
})
