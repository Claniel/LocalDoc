import { expect, test } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { readFile } from 'node:fs/promises'

test('explains when Japanese model verification is unavailable without blocking built-in OCR', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(crypto, 'subtle', { value: undefined }))
  await page.goto('/#ocr')
  await page.getByRole('button', {name: '试用示例'}).click()
  await expect(page.getByRole('textbox', {name: '提取的文字'})).toHaveValue(/13800138000/, {timeout: 45_000})
  await expect(page.getByRole('button', {name: '重新识别'})).toBeEnabled()
  await expect(page.getByRole('button', {name: '选择日语模型'})).toBeDisabled()
  await expect(page.getByText(/当前环境无法校验日语模型/)).toBeVisible()
  await page.locator('.language-switch').click()
  await expect(page.getByText(/cannot verify Japanese models/)).toBeVisible()
})

test('a rejected Japanese model leaves the document and edits intact offline', async ({ page, context }) => {
  const pdf = await PDFDocument.create()
  pdf.addPage().drawText('Original')
  await page.goto('/#ocr')
  await page.locator('input[type=file]').setInputFiles({
    name: 'sample.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()),
  })
  const field = page.getByRole('textbox', {name: '提取的文字'})
  await expect(field).toHaveValue('Original')
  await expect(page.getByText('tessdata_fast 88169441')).toBeVisible()
  await field.fill('校对内容')
  await context.setOffline(true)
  const picker = page.waitForEvent('filechooser')
  await page.getByRole('button', {name: '选择日语模型'}).click()
  await (await picker).setFiles({
    name: 'jpn.traineddata.gz', mimeType: 'application/gzip', buffer: Buffer.from([0x1f, 0x8b]),
  })
  await expect(page.getByRole('alert')).toContainText('日语模型不可用')
  await expect(field).toHaveValue('校对内容')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', {name: '选择日语模型'})).toBeEnabled()
})

test('OCR 优先保留 PDF 文字，逐页编辑、切换语言并按页序复制和导出', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text: string) => { document.body.dataset.copy = text } },
    })
  })
  const pdf = await PDFDocument.create()
  pdf.addPage().drawText('First line\nNext line', {x:60,y:600})
  pdf.addPage().drawText('Page two', {x:60,y:510})
  await page.goto('/#ocr')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.locator('input[type="file"]').setInputFiles({
    name:'会议资料.pdf', mimeType:'application/pdf', buffer:Buffer.from(await pdf.save()),
  })
  const field = page.getByRole('textbox', {name:'提取的文字'})
  await expect(field).toHaveValue('First line\nNext line')
  await button('下一页').click()
  await expect(field).toHaveValue('Page two')
  await field.fill('第二页校对结果')
  await button('整份 OCR').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await button('取消').click()
  await expect(field).toHaveValue('第二页校对结果')
  await button('上一页').click()
  await page.locator('.language-switch').click()
  await expect(page.getByRole('textbox',{name:'Extracted text'})).toHaveValue('First line\nNext line')
  await button('Copy all').click()
  const expected = 'First line\nNext line\n\n第二页校对结果'
  expect(await page.locator('body').getAttribute('data-copy')).toBe(expected)
  const download = page.waitForEvent('download')
  await button('Export TXT').click()
  const txt = await download
  expect(txt.suggestedFilename()).toBe('会议资料.txt')
  expect((await readFile(await txt.path(),'utf8')).replace(/^\ufeff/, '')).toBe(expected)
  await page.getByRole('navigation').getByText('History',{exact:true}).click()
  await expect(button('Delete entry for 会议资料.pdf')).toBeVisible()
  const saved = await page.evaluate(async () => {
    const request = indexedDB.open('localdoc')
    return new Promise<string>((resolve, reject) => {
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        const tasks = db.transaction('tasks').objectStore('tasks').getAll()
        tasks.onsuccess = () => resolve(JSON.stringify(tasks.result))
        tasks.onerror = () => reject(tasks.error)
        db.close()
      }
    })
  })
  expect(saved).toContain('会议资料.pdf')
  expect(saved).not.toMatch(/First line|第二页校对结果/)
})

test('multi-page OCR totals use current Unicode text and reset after a rescan', async ({ page, context }) => {
  const pdf = await PDFDocument.create()
  pdf.addPage().drawText('AB', {x:60,y:600})
  pdf.addPage().drawText('CD', {x:60,y:600})
  await page.goto('/#ocr')
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await context.setOffline(true)
  await page.reload()
  await page.locator('input[type="file"]').setInputFiles({
    name:'sample.pdf', mimeType:'application/pdf', buffer:Buffer.from(await pdf.save()),
  })
  const field = page.getByRole('textbox', {name:'提取的文字'})
  const total = (text: string) => page.getByText(text, {exact:true})
  await expect(field).toHaveValue('AB')
  await expect(total('合计：4 个字符')).toBeVisible()
  await page.getByRole('button', {name:'下一页'}).click()
  await expect(field).toHaveValue('CD')
  await field.fill('文😀')
  await expect(total('本页：2 个字符')).toBeVisible()
  await expect(total('合计：4 个字符')).toBeVisible()
  await page.getByRole('button', {name:'上一页'}).click()
  await field.fill('B')
  await expect(total('本页：1 个字符')).toBeVisible()
  await expect(total('合计：3 个字符')).toBeVisible()
  await page.getByRole('button', {name:'下一页'}).click()
  await expect(field).toHaveValue('文😀')
  await expect(total('合计：3 个字符')).toBeVisible()

  await page.locator('.language-switch').click()
  await expect(total('Page: 2 characters')).toBeVisible()
  await expect(total('Total: 3 characters')).toBeVisible()
  await page.setViewportSize({width:320,height:720})
  await expect(total('Total: 3 characters')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)

  await page.getByRole('button', {name:'Scan again'}).click()
  await page.getByRole('button', {name:'Replace and scan'}).click()
  await expect(page.getByRole('textbox', {name:'Extracted text'})).toHaveValue('CD')
  await expect(total('Total: 4 characters')).toBeVisible()
  await page.getByRole('button', {name:'Previous page'}).click()
  await expect(page.getByRole('textbox', {name:'Extracted text'})).toHaveValue('AB')
  await expect(total('Total: 4 characters')).toBeVisible()
})

test.describe('an incomplete multi-page scan', () => {
  test.use({serviceWorkers:'block'})

  test('shows a partial total for processed pages even if an earlier page is pending', async ({ page }) => {
    const pdf = await PDFDocument.create()
    pdf.addPage()
    pdf.addPage().drawText('AB', {x:60,y:600})
    // Hold the OCR worker request so the later page's PDF text is processed
    // while the empty first page is still waiting for OCR.
    let release!: () => void
    const paused = new Promise<void>(resolve => { release = resolve })
    await page.route('**/ocr/worker.min.js', async route => {
      await paused
      await route.continue()
    })
    try {
      await page.goto('/#ocr')
      await page.locator('input[type="file"]').setInputFiles({
        name:'sample.pdf', mimeType:'application/pdf', buffer:Buffer.from(await pdf.save()),
      })
      const field = page.getByRole('textbox', {name:'提取的文字'})
      const total = (text: string) => page.getByText(text, {exact:true})
      await expect(total('部分合计：2 个字符（已处理 1/2 页）')).toBeVisible()
      await expect(field).not.toBeEditable()
      await page.getByRole('button', {name:'下一页'}).click()
      await expect(field).toHaveValue('AB')
      await field.fill('文😀C')
      await expect(total('部分合计：3 个字符（已处理 1/2 页）')).toBeVisible()
      await page.locator('.language-switch').click()
      await expect(total('Partial total: 3 characters (1/2 pages processed)')).toBeVisible()
      await page.getByRole('button', {name:'Stop scan'}).click()
      await expect(page.getByRole('alert')).toContainText('Scan stopped.')
      await expect(total('Partial total: 3 characters (1/2 pages processed)')).toBeVisible()
    } finally {
      release()
    }
  })
})

test('损坏文件可重新选择，断网 OCR 真正读取图片并支持手动复制', async ({ page, context }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {value:undefined}))
  await page.goto('/#ocr')
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await context.setOffline(true)
  await page.reload()
  await page.locator('input[type="file"]').setInputFiles({
    name:'损坏.png', mimeType:'image/png', buffer:Buffer.from('invalid'),
  })
  await expect(page.getByText(/无法读取此文件/)).toBeVisible()
  await page.getByRole('button',{name:'关闭文件'}).click()
  await page.getByRole('button',{name:'试用示例'}).click()
  const field = page.getByRole('textbox',{name:'提取的文字'})
  await expect(field).toHaveValue(/13800138000/, {timeout:45_000})
  await field.fill('手动校对')
  await expect(page.getByText('4 个字符', {exact:true})).toBeVisible()
  await expect(page.getByText(/合计：/)).toHaveCount(0)
  await page.getByRole('button',{name:'复制文字'}).click()
  await expect(page.getByRole('textbox',{name:'待复制文字'})).toHaveValue('手动校对')
  await page.keyboard.press('Escape')
  await page.setViewportSize({width:320,height:720})
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})
