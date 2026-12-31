import { readFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { degrees, PDFDocument, PDFName, PDFString, rgb } from 'pdf-lib'
import { unzipSync } from 'fflate'
import { predictedStream } from './pdf-fixtures'

test.use({ viewport: { width: 1360, height: 900 } })

async function pdf(name: string, widths: number[]) {
  const doc = await PDFDocument.create()
  for (const width of widths) doc.addPage([width, 500]).drawText('LocalDoc ' + width)
  return { name, mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) }
}

async function download(page: Page, button: Locator) {
  const [file] = await Promise.all([page.waitForEvent('download'), button.click()])
  return readFile(await file.path())
}

async function zippedWidths(data: Buffer) {
  const entries = Object.values(unzipSync(data))
  return Promise.all(entries.map(async (bytes) => {
    const doc = await PDFDocument.load(bytes)
    return doc.getPages().map((p) => p.getWidth())
  }))
}

test('PDF thumbnails, preview, mouse reorder, rotate, undo, delete and append survive merging', async ({ page }) => {
  await page.goto('/#pdf')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const editor = page.getByRole('region', { name: 'PDF 页面整理' })
  const external: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (/^https?:$/.test(url.protocol) && url.origin !== new URL(page.url()).origin) external.push(url.origin)
  })
  await button('试用示例').click()
  await expect(editor.getByText('2 个文件 · 6 页')).toBeVisible()
  await expect(editor.locator('article img')).toHaveCount(6)
  await button('预览第 1 页').click()
  const modal = page.getByRole('dialog')
  await expect(modal.locator('img')).toBeVisible()
  await expect.poll(() => modal.locator('img').evaluate((img: HTMLImageElement) => img.naturalHeight)).toBeGreaterThan(750)
  await page.keyboard.press('Escape')
  await expect(modal).toBeHidden()

  const first = button('拖动第 1 页排序')
  const second = button('拖动第 2 页排序')
  await first.hover()
  const destination = (await second.boundingBox())!
  await page.mouse.down()
  await page.mouse.move(destination.x + destination.width / 2, destination.y + destination.height / 2, { steps: 16 })
  await page.mouse.up()
  await expect(first.locator('img')).toHaveAttribute('alt', '原文件第 2 页')
  // dnd-kit captures clicks for 50 ms after a pointer drop. Perform a distinct click.
  await button('旋转第 1 页').click({delay:80})
  await expect(first.locator('img')).toHaveAttribute('style', /rotate\(90deg\)/)
  await button('删除第 3 页').click()
  await expect(editor.locator('article')).toHaveCount(5)
  await button('撤销').click()
  await expect(editor.locator('article')).toHaveCount(6)
  await button('删除第 3 页').click()
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), button('添加 PDF').click()])
  await picker.setFiles(await pdf('Append.pdf', [311]))
  await expect(editor.getByText('3 个文件 · 6 页')).toBeVisible()
  const result = await PDFDocument.load(await download(page, button('导出合并 PDF')))
  expect(result.getPageCount()).toBe(6)
  expect(result.getPage(0).getRotation().angle).toBe(90)
  expect(result.getPage(1).getRotation().angle).toBe(0)
  expect(result.getPage(5).getWidth()).toBe(311)
  expect(external).toEqual([])
})

test('PDF split ranges, ZIP and recovery after malformed inputs', async ({ page }) => {
  await page.goto('/#pdf')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const input = page.locator('input[type=file]')
  await input.setInputFiles({ name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('broken') })
  await expect(page.getByText(/broken.pdf.*无法读取/)).toBeVisible()
  await input.setInputFiles([await pdf('A.pdf', [311, 322]), await pdf('B.pdf', [333, 344])])
  await expect(page.getByText('2 个文件 · 4 页')).toBeVisible()
  await button('按范围拆分').click()
  const range = page.getByRole('textbox', { name: '页码范围' })
  await range.fill('1-9')
  await expect(button('导出拆分 PDF')).toBeDisabled()
  await range.fill('2')
  const part = await PDFDocument.load(await download(page, button('导出拆分 PDF')))
  expect(part.getPages().map((p) => p.getWidth())).toEqual([322])
  await range.fill('2+4，1-2')
  const archive = await download(page, button('导出 ZIP (2)'))
  expect(await zippedWidths(archive)).toEqual([[322, 344], [311, 322]])
  await button('逐页拆分').click()
  const singles = await download(page, button('导出 ZIP (4)'))
  expect(await zippedWidths(singles)).toEqual([[311], [322], [333], [344]])
  await button('清空').click()
  await expect(button('选择 PDF 文件')).toBeVisible()
  await expect(page.getByText(/broken.pdf.*无法读取/)).toHaveCount(0)
})

test('PDF compression reduces a scanned image and preserves its rotated dimensions', async ({ page }) => {
  await page.goto('/#pdf')
  const scan = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 600
    canvas.height = 800
    const context = canvas.getContext('2d')!
    const pixels = context.createImageData(canvas.width, canvas.height)
    let seed = 13
    for (let i = 0; i < pixels.data.length; i++) {
      seed = seed * 16807 % 2147483647
      pixels.data[i] = i % 4 === 3 ? 255 : seed % 256
    }
    context.putImageData(pixels, 0, 0)
    return canvas.toDataURL()
  })
  const doc = await PDFDocument.create()
  const image = await doc.embedPng(scan)
  doc.addPage([300, 400]).drawImage(image, { width: 300, height: 400 })
  const buffer = Buffer.from(await doc.save())
  await page.locator('input[type=file]').setInputFiles({ name: 'scan.pdf', mimeType: 'application/pdf', buffer })
  await page.getByRole('button', { name: '旋转第 1 页' }).click()
  await page.getByRole('switch', { name: '压缩 PDF' }).click()
  await expect(page.getByText(/文字将无法复制/)).toBeVisible()
  const result = await download(page, page.getByRole('button', { name: '导出合并 PDF' }))
  expect(result.length).toBeLessThan(buffer.length)
  expect(result.length).toBeGreaterThan(10_000)
  expect(result.includes('/DCTDecode')).toBe(true)
  const compressed = await PDFDocument.load(result)
  expect(compressed.getPage(0).getSize()).toEqual({ width: 400, height: 300 })
})

/** Two pages that both read "red, then blue" from left to right, at 0 and 90 degrees. The fills are gradients. */
async function markers(link = false) {
  const doc = await PDFDocument.create()
  for (const angle of [0, 90]) {
    const page = doc.addPage(angle ? [300, 400] : [400, 300])
    page.setRotation(degrees(angle))
    // At 90 degrees the bottom of the content is on the left.
    const axis = angle ? [0, 0, 0, 400] : [0, 0, 400, 0]
    const pattern = doc.context.obj({
      Type: 'Pattern', PatternType: 2,
      Shading: {
        ShadingType: 2, ColorSpace: 'DeviceRGB', Coords: axis,
        Function: { FunctionType: 2, Domain: [0, 1], C0: [1, 0, 0], C1: [0, 0, 1], N: 1 },
      },
    })
    page.drawText('Selectable', { x: 20, y: 20, size: 8, color: rgb(1, 1, 1) })
    page.node.Resources()!.set(PDFName.of('Pattern'), doc.context.obj({ Fade: pattern }))
    const fill = doc.context.register(doc.context.flateStream('/Pattern cs /Fade scn 0 0 400 400 re f'))
    page.node.normalizedEntries().Contents!.insert(0, fill)
    if (link) {
      page.node.set(PDFName.of('Annots'), doc.context.obj([{
        Type: 'Annot', Subtype: 'Link', Rect: [10, 10, 60, 30],
        A: { Type: 'Action', S: 'URI', URI: PDFString.of('https://example.com/') },
      }]))
    }
  }
  return Buffer.from(await doc.save())
}

/** Whether the left and the right of an image are red or blue. */
function sides(image: Locator) {
  return image.evaluate(async (img: HTMLImageElement) => {
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const context = canvas.getContext('2d')!
    context.drawImage(img, 0, 0)
    return [0.1, 0.9].map((x) => {
      const [r, , b] = context.getImageData(canvas.width * x, canvas.height / 2, 1, 1).data
      return r > b + 80 ? 'red' : b > r + 80 ? 'blue' : 'other'
    })
  })
}

async function previewSides(page: Page, count: number) {
  const result: string[][] = []
  for (let i = 1; i <= count; i++) {
    await page.getByRole('button', { name: `预览第 ${i} 页`, exact: true }).click()
    const image = page.getByRole('dialog').locator('img')
    await expect(image).toBeVisible()
    result.push(await sides(image))
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()
  }
  return result
}

test('PDF pages flip as shown, in the thumbnail, the preview and the reopened export', async ({ page }) => {
  await page.goto('/#pdf')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const thumbnail = page.locator('article img')
  const input = page.locator('input[type=file]')
  await input.setInputFiles({ name: 'scan.pdf', mimeType: 'application/pdf', buffer: await markers() })
  await expect(thumbnail).toHaveCount(2)
  expect(await previewSides(page, 2)).toEqual([['red', 'blue'], ['red', 'blue']])

  await button('水平翻转第 1 页').click()
  await button('水平翻转第 2 页').click()
  await expect(button('水平翻转第 2 页')).toHaveAttribute('aria-pressed', 'true')
  for (const i of [0, 1]) await expect(thumbnail.nth(i)).toHaveAttribute('style', /scaleX\(-1\)/)
  expect(await previewSides(page, 2)).toEqual([['blue', 'red'], ['blue', 'red']])
  await expect(page.getByRole('alert')).toHaveCount(0)
  // A half turn on top of the flip puts red back on the left.
  await button('旋转第 2 页').click()
  await button('旋转第 2 页').click()
  expect(await previewSides(page, 2)).toEqual([['blue', 'red'], ['red', 'blue']])

  const flipped = await download(page, button('导出合并 PDF'))
  await button('水平翻转第 1 页').click()
  await expect(thumbnail.first()).toHaveAttribute('style', /scaleX\(1\)/)
  await button('撤销').click()
  await expect(thumbnail.first()).toHaveAttribute('style', /scaleX\(-1\)/)

  await button('清空').click()
  await input.setInputFiles({ name: 'flipped.pdf', mimeType: 'application/pdf', buffer: flipped })
  await expect(thumbnail).toHaveCount(2)
  expect(await previewSides(page, 2)).toEqual([['blue', 'red'], ['red', 'blue']])
})

test('flipped PDF pages with annotations warn and can be exported as images', async ({ page }) => {
  await page.goto('/#pdf')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.locator('input[type=file]').setInputFiles({
    name: 'links.pdf', mimeType: 'application/pdf', buffer: await markers(true),
  })
  await expect(page.locator('article img')).toHaveCount(2)
  await button('水平翻转第 1 页').click()
  await button('水平翻转第 2 页').click()
  const warning = page.getByRole('alert')
  await expect(warning).toContainText('链接、批注或表单')
  await expect(warning.getByRole('switch')).toHaveCount(2)
  await warning.getByRole('switch', { name: '第 2 页转为图片' }).click()
  // The warning can be out of sight, so the export asks about the pages again.
  await button('导出合并 PDF').click()
  const dialog = page.getByRole('dialog', { name: '检查翻转的页面' })
  await expect(dialog.getByRole('switch', { name: '第 1 页转为图片' })).not.toBeChecked()
  await expect(dialog.getByRole('switch', { name: '第 2 页转为图片' })).toBeChecked()
  const result = await PDFDocument.load(await download(page, dialog.getByRole('button', { name: '继续导出' })))
  expect(result.getPages().map((p) => p.node.Annots()?.size() ?? 0)).toEqual([1, 0])
  expect(result.getPage(1).getSize()).toEqual({ width: 400, height: 300 })
  // Compression turns every page into an image, so there is nothing left to choose.
  await page.getByRole('switch', { name: '压缩 PDF' }).click()
  await expect(warning).toHaveCount(0)
  await page.getByRole('switch', { name: '压缩 PDF' }).click()
  await button('水平翻转第 1 页').click()
  await button('水平翻转第 2 页').click()
  await expect(warning).toHaveCount(0)
})

const redBar = '1 0 0 rg 35 100 20 40 re f'

/** The first and last column of the red pixels in an image, as points of a page of the given width. */
function redColumns(image: Locator, width: number) {
  return image.evaluate(async (img: HTMLImageElement, points) => {
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const context = canvas.getContext('2d')!
    context.drawImage(img, 0, 0)
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
    let first = Infinity, last = -Infinity
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] < 200 || data[i + 1] > 80 || data[i + 2] > 80) continue
      const x = i / 4 % canvas.width
      first = Math.min(first, x)
      last = Math.max(last, x + 1)
    }
    return [first, last].map((x) => Math.round(x / canvas.width * points))
  }, width)
}

test('flipped PDF pages keep their content with swapped boxes and predictor streams', async ({ page }) => {
  const doc = await PDFDocument.create()
  const cropped = doc.addPage([400, 300])
  cropped.node.set(PDFName.of('CropBox'), doc.context.obj([220, 25, 20, 225]))
  cropped.node.set(PDFName.Contents, doc.context.register(doc.context.flateStream(redBar)))
  const encoded = doc.addPage([400, 300])
  encoded.node.set(PDFName.Contents, doc.context.register(predictedStream(doc, redBar)))
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const columns = async () => {
    const result: number[][] = []
    for (const [i, width] of [200, 400].entries()) {
      await button(`预览第 ${i + 1} 页`).click()
      const image = page.getByRole('dialog').locator('img')
      await expect(image).toBeVisible()
      result.push(await redColumns(image, width))
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toBeHidden()
    }
    return result
  }
  await page.goto('/#pdf')
  const input = page.locator('input[type=file]')
  await input.setInputFiles({ name: 'boxes.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
  await expect(page.locator('article img')).toHaveCount(2)
  expect(await columns()).toEqual([[15, 35], [35, 55]])
  await button('水平翻转第 1 页').click()
  await button('水平翻转第 2 页').click()
  const flipped = await download(page, button('导出合并 PDF'))
  await button('清空').click()
  await input.setInputFiles({ name: 'flipped.pdf', mimeType: 'application/pdf', buffer: flipped })
  await expect(page.locator('article img')).toHaveCount(2)
  expect(await columns()).toEqual([[165, 185], [345, 365]])
})

test('a flipped PDF page that cannot be flipped faithfully is only exported as an image', async ({ page }) => {
  const doc = await PDFDocument.create()
  const split = doc.addPage([400, 300])
  const parts = ['1 0 0 rg', '35 100 20 40 re f'].map((text) => doc.context.register(predictedStream(doc, text)))
  split.node.set(PDFName.Contents, doc.context.obj(parts))
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/#pdf')
  const input = page.locator('input[type=file]')
  await input.setInputFiles({ name: 'split.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
  await expect(page.locator('article img')).toHaveCount(1)
  await button('水平翻转第 1 页').click()
  await button('导出合并 PDF').click()
  const dialog = page.getByRole('dialog', { name: '检查翻转的页面' })
  await expect(dialog).toContainText('只能转为图片')
  await expect(dialog.getByRole('button', { name: '继续导出' })).toBeDisabled()
  await dialog.getByRole('switch', { name: '第 1 页转为图片' }).click()
  const flipped = await download(page, dialog.getByRole('button', { name: '继续导出' }))
  await button('清空').click()
  await input.setInputFiles({ name: 'flipped.pdf', mimeType: 'application/pdf', buffer: flipped })
  await button('预览第 1 页').click()
  expect(await redColumns(page.getByRole('dialog').locator('img'), 400)).toEqual([345, 365])
})

async function stampedPdf(oversized = false) {
  const doc = await PDFDocument.create()
  const stamped = doc.addPage([400, 300])
  // Force a 100 KB target to rasterize this page without needing a large image fixture.
  if (oversized) {
    const content = doc.context.stream('% padding\n'.repeat(12000) + redBar)
    stamped.node.set(PDFName.Contents, doc.context.register(content))
  }
  const appearance = doc.context.register(doc.context.flateStream('0 0 1 rg 0 0 40 20 re f', {
    Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 40, 20],
  }))
  stamped.node.set(PDFName.of('Annots'), doc.context.obj([
    { Type: 'Annot', Subtype: 'Stamp', F: 36, Rect: [20, 20, 60, 40], AP: { N: appearance } },
  ]))
  return { name: 'stamp.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) }
}

test('a print-only stamp on a flipped PDF page is named before the export', async ({ page }) => {
  await page.goto('/#pdf')
  await page.locator('input[type=file]').setInputFiles(await stampedPdf())
  await page.getByRole('button', { name: '水平翻转第 1 页', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('仅在打印时显示')
  await page.getByRole('button', { name: '导出合并 PDF', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '检查翻转的页面' })
  await expect(dialog).toContainText('转为图片则会丢失')
  await dialog.getByRole('button', { name: '返回' }).click()
  await expect(dialog).toBeHidden()
  await page.getByRole('switch', { name: '压缩 PDF' }).click()
  await page.getByRole('button', { name: '导出合并 PDF' }).click()
  await expect(page.getByRole('dialog', { name: '检查仅打印内容' })).toContainText('仅在打印时显示')
})

test('普通压缩提醒未翻转页的仅打印印章，返回后可排除该页直接导出', async ({ page }) => {
  await page.goto('/#pdf')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const downloads: string[] = []
  page.on('download', (file) => downloads.push(file.suggestedFilename()))
  await page.locator('input[type=file]').setInputFiles([await pdf('clean.pdf', [310]), await stampedPdf()])
  await page.getByRole('switch', { name: '压缩 PDF' }).click()
  await button('导出合并 PDF').click()
  const dialog = page.getByRole('dialog', { name: '检查仅打印内容' })
  await expect(dialog).toContainText('仅在打印时显示')
  await expect(dialog).toContainText('第 2 页')
  await expect(dialog).toContainText('stamp.pdf')
  await dialog.getByRole('button', { name: '返回' }).click()
  await expect(dialog).toBeHidden()
  expect(downloads).toHaveLength(0)
  await button('按范围拆分').click()
  await page.getByRole('textbox', { name: '页码范围' }).fill('1')
  const result = await PDFDocument.load(await download(page, button('导出拆分 PDF')))
  expect(result.getPages().map(p => p.getWidth())).toEqual([310])
  expect(downloads).toHaveLength(1)
})

test('batch PDF compression warns only for rasterized print-only content before downloading a ZIP', async ({ page }) => {
  await page.goto('/#compress')
  const stamp = await stampedPdf()
  await page.locator('input[type=file]').setInputFiles([await pdf('clean.pdf', [310]), stamp])
  const retained = unzipSync(await download(page, page.getByRole('button', { name: '导出 ZIP (2)' })))
  expect(Buffer.from(retained['stamp.pdf'])).toEqual(stamp.buffer)
  await page.getByRole('switch', { name: '指定大小' }).click()
  await page.locator('.language-switch').click()
  await page.getByRole('button', { name: 'Export ZIP (2)' }).click()
  const dialog = page.getByRole('dialog', { name: 'Check print-only content' })
  await expect(dialog).toHaveAccessibleDescription(/print-only/i)
  await expect(dialog).toContainText('Page 2')
  await expect(dialog).toContainText('stamp.pdf')
  await expect(dialog).not.toContainText('clean.pdf')
  const compressed = unzipSync(await download(page, dialog.getByRole('button', { name: 'Continue export' })))
  expect(Object.keys(compressed)).toEqual(['clean.pdf', 'stamp.pdf'])
  const result = await PDFDocument.load(compressed['stamp.pdf'])
  expect(result.getPage(0).node.Annots()?.size() ?? 0).toBe(0)
})

test('指定大小仅提醒确实转为图片的页面，返回后可调高上限保留印章', async ({ page }) => {
  await page.goto('/#compress')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const large = { ...await stampedPdf(true), name: 'large.pdf' }
  await page.locator('input[type=file]').setInputFiles([await stampedPdf(), large])
  await button('100 KB').click()
  await button('导出 ZIP (2)').click()
  const dialog = page.getByRole('dialog', { name: '检查仅打印内容' })
  await expect(dialog).toContainText('large.pdf')
  await expect(dialog).not.toContainText('stamp.pdf')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await button('1 MB').click()
  const retained = unzipSync(await download(page, button('导出 ZIP (2)')))
  expect(Buffer.from(retained['large.pdf'])).toEqual(large.buffer)
})
