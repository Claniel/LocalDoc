import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

async function expectLanguage(page: Page, language: 'en' | 'zh-CN') {
  await expect(page.locator('html')).toHaveAttribute('lang', language)
  await expect(page.locator('.language-switch')).toHaveText(language === 'en' ? '中文' : 'English')
}

test.describe('English browser', () => {
  test.use({ locale: 'en-US' })

  test.afterEach(async ({ page }, info) => {
    if (!info.project.metadata.testingbot || page.isClosed()) return
    const result = { action: 'setSessionStatus', arguments: { passed: info.status === 'passed', reason: info.status } }
    await page.evaluate(_ => {}, 'testingbot_executor: ' + JSON.stringify(result))
  })

  test('History resets both filters from an empty result without removing entries', async ({ page }) => {
    await page.goto('/#pdf')
    await page.getByRole('button', { name: 'Try sample' }).click()
    const pdf = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export merged PDF' }).click()
    expect(await (await pdf).failure()).toBeNull()

    await page.goto('/#images')
    const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
    await page.locator('input[type=file]').setInputFiles({
      name: 'sample.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
    })
    const zip = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download ZIP' }).click()
    expect(await (await zip).failure()).toBeNull()

    await page.goto('/#history')
    await page.setViewportSize({ width: 360, height: 800 })
    const rows = page.getByRole('button', { name: /^Delete entry for / })
    await expect(rows).toHaveCount(2)
    const names = () => rows.evaluateAll(items => items.map(item => item.getAttribute('aria-label')))
    const before = await names()
    const tool = page.getByRole('combobox')
    const search = page.getByRole('searchbox')
    await tool.selectOption('compress')
    await search.fill('no-such-file')
    await expect(page.getByText('No matching entries')).toBeVisible()
    const reset = page.getByRole('button', { name: 'Reset filters' })
    await expect(reset).toBeInViewport()
    await reset.press('Enter')
    await expect(search).toHaveValue('')
    await expect(tool).toHaveValue('')
    await expect(rows).toHaveCount(2)
    expect(await names()).toEqual(before)
    await page.locator('.language-switch').click()
    await search.fill('sample')
    await page.getByRole('button', { name: '重置筛选' }).click()
    await expect(search).toHaveValue('')
  })

  test('language choice persists and PDF range validation updates without losing edits', { tag: '@testingbot' }, async ({ page }) => {
    await page.goto('/')
    await expectLanguage(page, 'en')
    await expect(page).toHaveTitle(/Home/)
    await page.locator('main').getByRole('button',{name:/PDF Merge & Split/}).click()
    await expect(page).toHaveTitle(/PDF Merge & Split/)
    await page.getByRole('button', { name: 'Try sample' }).click()
    await expect(page.getByRole('button', { name: 'Export merged PDF' })).toBeEnabled()
    await page.getByRole('button', { name: 'Split by range' }).click()
    const ranges = page.getByRole('textbox', { name: 'Page ranges' })
    await ranges.fill('2-1')
    await expect(ranges).toHaveAccessibleDescription(/ascending/i)
    await expect(page.getByRole('button', { name: 'Export split PDF' })).toBeDisabled()

    await page.locator('.language-switch').click()
    await expectLanguage(page, 'zh-CN')
    await expect(page).toHaveTitle(/PDF 合并与拆分/)
    const translated = page.getByRole('textbox', { name: '页码范围' })
    await expect(translated).toHaveValue('2-1')
    await expect(translated).toHaveAccessibleDescription(/从小到大/)
    await translated.fill('1-2')
    await expect(page.getByRole('button', { name: '导出拆分 PDF' })).toBeEnabled()
    await page.reload()
    await expectLanguage(page, 'zh-CN')
    await expect(page.getByRole('button', { name: '选择 PDF 文件' })).toBeVisible()
  })

  test('redaction review keeps exclusions and the selected mask style', async ({ page },info) => {
    await page.setViewportSize({width:1380,height:988})
    await page.goto('/#redact')
    await page.getByRole('button', { name: 'Try sample' }).click()
    await expect(page.getByText('5 marked', { exact: true })).toBeVisible()
    await page.getByRole('button',{name:'Fit page',exact:true}).click()
    await expect.poll(()=>page.locator('.redaction-canvas-frame').evaluate(el=>el.scrollHeight<=el.clientHeight+1)).toBe(true)
    await page.mouse.move(0,0)
    await page.screenshot({path:info.outputPath('demo-en.png'),animations:'disabled'})
    await page.getByRole('checkbox', { name: /Email address/ }).uncheck()
    await page.getByRole('button', { name: 'Mosaic' }).click()
    await page.locator('.language-switch').click()
    await expect(page.getByText('已标记 4 处')).toBeVisible()
    await expect(page.getByRole('checkbox', { name: /电子邮箱/ })).not.toBeChecked()
    await expect(page.getByRole('button', { name: '马赛克' })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('button', { name: '导出脱敏 PDF' })).toBeEnabled()
  })

  test('English mobile pages fit a narrow screen and keep the language switch accessible', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    const routes = [
      ['pdf', 'PDF Merge & Split'],
      ['images', 'Image & PDF Compressor', 'Image compression'],
      ['compress', 'Image & PDF Compressor', 'PDF compression'],
      ['convert', 'Image & PDF Converter', 'Images to PDF'],
      ['toImages', 'Image & PDF Converter', 'PDF to Images'],
      ['toPdf', 'Image & PDF Converter', 'Images to PDF'],
      ['redact', 'Smart Redaction'],
      ['watermark', 'Image & PDF Watermark'],
      ['compare', 'Image & PDF Compare'],
      ['ocr', 'Extract Text (OCR)'],
      ['history', 'History'],
    ]
    for (const [tab, title, mode] of routes) {
      await page.goto('/#' + tab)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
      if (mode) await expect(page.getByRole('button',{name:mode,exact:true})).toHaveAttribute('aria-pressed','true')
      await expect(page.locator('.language-switch')).toBeInViewport()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
    }
    await page.locator('.language-switch').click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('历史记录')
  })
})

test.describe('Chinese browser', () => {
  test.use({ locale: 'zh-CN' })

  test('image quality, existing errors, history filters and original names survive switching', async ({ page }) => {
    await page.goto('/#images')
    await expectLanguage(page, 'zh-CN')
    const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
    const name = '样本-LocalDoc.png'
    await page.locator('input[type=file]').setInputFiles([
      { name, mimeType: 'image/png', buffer: Buffer.from(png, 'base64') },
      { name: 'broken.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('invalid') },
    ])
    const quality = page.getByRole('slider', { name: '画质', exact: true })
    const initial = await quality.inputValue()
    await quality.press('ArrowLeft')
    const value = await quality.inputValue()
    expect(value).not.toBe(initial)
    await page.getByRole('combobox', { name: '长边上限' }).selectOption('1920')
    await expect(page.getByRole('button', { name: '打包下载 ZIP' })).toBeEnabled()
    const failed = page.getByRole('listitem').filter({ hasText: 'broken.jpg' })
    await expect(failed).toContainText('请使用 PNG')
    await page.locator('.language-switch').click()
    await expectLanguage(page, 'en')
    await expect(page.getByRole('slider', { name: 'Quality', exact: true })).toHaveValue(value)
    await expect(page.getByRole('combobox', { name: 'Max long edge' })).toHaveValue('1920')
    await expect(failed).toContainText('Choose a PNG')
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download ZIP' }).click()
    const zip = await download
    expect(await zip.failure()).toBeNull()

    await page.getByRole('navigation').getByRole('button', { name: 'History' }).click()
    await page.getByRole('searchbox', { name: 'Search by file name' }).fill('LocalDoc')
    await page.getByRole('combobox', { name: 'Filter by tool' }).selectOption('compress')
    const details = page.getByRole('main').getByRole('paragraph')
    await expect(details.filter({ hasText: name })).toHaveText(name)
    await expect(details.filter({ hasText: /Image Compressor ·/ })).toBeVisible()
    await page.locator('.language-switch').click()
    await expect(page.getByRole('searchbox', { name: '搜索文件名' })).toHaveValue('LocalDoc')
    await expect(page.getByRole('combobox', { name: '按工具筛选' })).toHaveValue('compress')
    await expect(details.filter({ hasText: name })).toHaveText(name)
    await expect(details.filter({ hasText: /图片压缩与转换 ·/ })).toBeVisible()
  })

  test('history exports the filtered entries as a CSV without file names', async ({ page }) => {
    await page.goto('/#history')
    await expect(page.getByRole('button', { name: '导出 CSV' })).toBeDisabled()
    await page.goto('/#images')
    const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
    const buffer = Buffer.from(png, 'base64')
    await page.locator('input[type=file]').setInputFiles(['=SUM(1,2).png', '样本.png'].map(name => ({ name, mimeType: 'image/png', buffer })))
    const archive = page.waitForEvent('download')
    await page.getByRole('button', { name: '打包下载 ZIP' }).click()
    expect(await (await archive).failure()).toBeNull()

    await page.goto('/#history')
    const search = page.getByRole('searchbox')
    const tool = page.getByRole('combobox')
    await search.fill('sum(1')
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: '导出 CSV' }).click()
    const csv = await download
    expect(csv.suggestedFilename()).toBe('LocalDoc-history.csv')
    const [header, row, ...rest] = (await readFile(await csv.path(), 'utf8')).split('\r\n')
    expect(header).toBe('\uFEFFtime_utc,tool,files,input_bytes,output_bytes,saved_bytes')
    expect(row).toMatch(new RegExp(`^\\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d:\\d\\d,images,2,${buffer.length * 2},\\d+,\\d+$`))
    expect(rest).toEqual([''])
    await search.fill('')
    await expect(page.getByRole('main').locator('details')).toHaveCount(1)

    await page.locator('.language-switch').click()
    await tool.selectOption('ocr')
    await expect(page.getByRole('button', { name: 'Export CSV' })).toBeDisabled()
  })
})
