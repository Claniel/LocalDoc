import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { expect, test, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { PDFDocument, PDFName, PDFString } from 'pdf-lib'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'

const { PNG } = createRequire(import.meta.url)('pngjs')
const marker = 'PRIVATE-SOURCE-CATALOG-ONLY'

async function documentFixture(text: string, x: number) {
  const pdf = await PDFDocument.create()
  pdf.setAuthor('Private Author')
  pdf.setTitle('Private Title')
  pdf.catalog.set(PDFName.of('PrivateNote'), PDFString.of(marker))
  await pdf.attach(new TextEncoder().encode('Hidden attachment contents'), 'source-only.txt')
  pdf.addPage([480, 240]).drawText(text, { x, y: 100, size: 24 })
  const buffer = Buffer.from(await pdf.save({ useObjectStreams: false }))
  expect(buffer.includes(marker)).toBe(true)
  return { name: '同名联系表.pdf', mimeType: 'application/pdf', buffer }
}

async function screenshotFixture(page: Page) {
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 1100
    canvas.height = 160
    const context = canvas.getContext('2d')!
    context.fillStyle = 'white'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = 'black'
    context.font = '60px Arial'
    context.fillText('13800138000', 50, 105)
    return canvas.toDataURL().split(',')[1]
  })
  return { name: '个人电话截图.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }
}

async function exportCopies(page: Page, metadataOnly = false) {
  const action = page.locator('.privacy-export')
  await expect(action).toBeEnabled({ timeout: 60_000 })
  await action.click()
  const dialog = page.getByRole('dialog')
  const confirm = dialog.getByRole('button', { name: '确认导出', exact: true })
  if (metadataOnly) {
    await expect(confirm).toBeDisabled()
    await dialog.getByRole('checkbox').check()
  }
  await expect(confirm).toBeEnabled()
  const [file] = await Promise.all([page.waitForEvent('download'), confirm.click()])
  expect(await file.failure()).toBeNull()
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) }
}

async function checkCleanPdf(bytes: Uint8Array) {
  // Reading without updateMetadata prevents pdf-lib from inserting a new Info
  // dictionary during the test and hiding what was actually downloaded.
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false })
  expect(pdf.context.trailerInfo.Info).toBeUndefined()
  for (const field of ['Metadata', 'AcroForm', 'Names', 'PrivateNote']) {
    expect(pdf.catalog.has(PDFName.of(field))).toBe(false)
  }
  expect(Buffer.from(bytes).includes(marker)).toBe(false)
  const doc = await getDocument({ data: Uint8Array.from(bytes) }).promise
  try {
    expect(doc.numPages).toBe(1)
    expect(Object.keys(await doc.getAttachments() ?? {})).toHaveLength(0)
    const sheet = await doc.getPage(1)
    expect((await sheet.getTextContent()).items).toHaveLength(0)
    expect(await sheet.getAnnotations()).toHaveLength(0)
    const ops = await sheet.getOperatorList()
    expect(ops.fnArray).toContain(OPS.paintImageXObject)
    expect(ops.fnArray).not.toContain(OPS.showText)
  } finally {
    await doc.destroy()
  }
}

// Reopen each downloaded PDF in a fresh converter so a previous document's
// preview cannot satisfy the download. At 144 dpi a point spans two pixels.
async function renderPdf(page: Page, bytes: Uint8Array) {
  const converter = await page.context().newPage()
  try {
    await converter.goto('/#toImages')
    await converter.locator('input[type=file]').setInputFiles({
      name: 'copy.pdf', mimeType: 'application/pdf', buffer: Buffer.from(bytes),
    })
    const [image] = await Promise.all([
      converter.waitForEvent('download'),
      converter.getByRole('button', { name: '下载当前页', exact: true }).click(),
    ])
    const png = PNG.sync.read(await readFile(await image.path()))
    expect([png.width, png.height]).toEqual([960, 480])
    return png
  } finally {
    await converter.close()
  }
}

function countInk(image: { width: number; data: Buffer }, left: number, top: number, w: number, h: number) {
  let count = 0
  for (let y = top; y < top + h; y++) {
    for (let x = left; x < left + w; x++) {
      const i = (y * image.width + x) * 4
      if (image.data[i] < 24 && image.data[i+1] < 24 && image.data[i+2] < 24 && image.data[i+3] === 255) count++
    }
  }
  return count
}

test('批量匿名导出同名 PDF 与 OCR 图片，独立核验遮罩像素、文字层和附件', async ({ page }) => {
  await page.goto('/#privacy')
  const screenshot = await screenshotFixture(page)
  await page.locator('input[type=file]').setInputFiles([
    await documentFixture('test@example.com', 50),
    await documentFixture('13800138000', 260),
    screenshot,
  ])
  const { name, bytes } = await exportCopies(page)
  expect(name).toBe('LocalDoc-privacy.zip')
  const files = unzipSync(bytes)
  expect(Object.keys(files)).toEqual(['LocalDoc-001.pdf', 'LocalDoc-002.pdf', 'LocalDoc-003.png'])
  for (const [filename, x, blank] of [['LocalDoc-001.pdf', 120, 540], ['LocalDoc-002.pdf', 540, 120]] as const) {
    await checkCleanPdf(files[filename])
    const pixels = await renderPdf(page, files[filename])
    expect(countInk(pixels, x, 254, 180, 12)).toBe(180 * 12)
    expect(countInk(pixels, blank, 254, 180, 12)).toBe(0)
  }
  const image = PNG.sync.read(Buffer.from(files['LocalDoc-003.png']))
  expect([image.width, image.height]).toEqual([1100, 160])
  expect(countInk(PNG.sync.read(screenshot.buffer), 80, 76, 300, 12)).toBeLessThan(300 * 12)
  expect(countInk(image, 80, 76, 300, 12)).toBe(300 * 12)
  expect(countInk(image, 600, 76, 300, 12)).toBe(0)
})

test('没有命中敏感文字时须明确选择和确认仅清理元数据，单份 PDF 保留可见文字', async ({ page }) => {
  await page.goto('/#privacy')
  await page.locator('input[type=file]').setInputFiles(await documentFixture('PUBLIC SAMPLE', 50))
  const clean = page.getByRole('button', { name: '仅清理元数据', exact: true })
  await expect(clean).toBeEnabled()
  await expect(page.locator('.privacy-export')).toBeDisabled()
  await clean.click()
  const { name, bytes } = await exportCopies(page, true)
  expect(name).toBe('LocalDoc-001.pdf')
  await checkCleanPdf(bytes)
  const image = await renderPdf(page, bytes)
  // Glyphs leave white gaps, unlike either a full black mask or a blank page.
  const ink = countInk(image, 106, 250, 300, 24)
  expect(ink).toBeGreaterThan(300)
  expect(ink).toBeLessThan(300 * 24 * 0.7)
})
