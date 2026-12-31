import { readFile } from 'node:fs/promises'
import { test, expect, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { unzipSync } from 'fflate'

const button = (page:Page,name:string) => page.getByRole('button',{name,exact:true})
const format = (page:Page) => page.getByRole('combobox',{name:'导出格式'})
async function fixture(name:string, ...lines:string[]) {
  const doc=await PDFDocument.create()
  doc.setAuthor('Test Author')
  for(const line of lines) doc.addPage([460,220]).drawText(line,{x:40,y:105,size:22})
  return {name,mimeType:'application/pdf',buffer:Buffer.from(await doc.save())}
}
async function pick(page:Page,action:string,name:string,...lines:string[]) {
  const [picker]=await Promise.all([page.waitForEvent('filechooser'),button(page,action).click()])
  expect(picker.isMultiple()).toBe(action==='追加')
  await picker.setFiles(await fixture(name,...lines))
}
async function download(page:Page,action:string) {
  const [output]=await Promise.all([page.waitForEvent('download'),button(page,action).click()])
  return {name:output.suggestedFilename(),bytes:await readFile(await output.path())}
}

test('一份追加到多份再恢复，页码、手动框、撤销、样式、复核和当前页导出都跟随原文件',async({page},info)=>{
  await page.goto('/#redact')
  const input=page.locator('input[type=file]')
  await input.setInputFiles(await fixture('付款确认.pdf','13800138000','hello@example.com'))
  await expect(page.locator('.privacy-summary,.privacy-queue,.mode-bar')).toHaveCount(0)
  await expect(button(page,'导出脱敏 PDF')).toBeEnabled()
  await button(page,'下一页').click()
  await expect(page.getByRole('button',{name:/移除电子邮箱遮罩/})).toBeVisible()
  const canvas=page.locator('.privacy-preview canvas')
  const before=(await canvas.boundingBox())!
  await page.mouse.move(before.x+30,before.y+20)
  await page.mouse.down()
  await page.mouse.move(before.x+160,before.y+60)
  await page.mouse.up()
  const manual=page.getByRole('button',{name:/移除手动框选遮罩/})
  await expect(manual).toBeVisible()
  const manualCategory=page.getByRole('checkbox',{name:'手动框选'})
  await manualCategory.uncheck()
  await expect(manual).toHaveCount(0)
  await expect(page.getByText(/未应用遮罩 · 手动框选 × 1/)).toBeVisible()
  await manualCategory.check()
  await button(page,'高斯模糊').click()
  await button(page,'适应整页').click()
  await format(page).selectOption('pdf-current')
  await button(page,'标记本文件已复核').click()
  await pick(page,'追加','附录.pdf','13900139000')
  await expect(button(page,'导出 ZIP')).toBeEnabled()
  await expect(page.locator('.privacy-queue')).toBeVisible()
  await expect(page.locator('.file-select').first()).toContainText('已复核')
  await expect(manual).toBeVisible()
  expect((await canvas.boundingBox())!.width).toBeLessThan(before.width)
  await expect(format(page)).toHaveCount(0)
  await button(page,'导出 ZIP').click()
  await expect(page.getByRole('dialog')).toContainText('批量导出包含所选文件的全部页面')
  const batch=unzipSync((await download(page,'确认导出')).bytes)
  expect(Object.keys(batch)).toEqual(['LocalDoc-001.pdf','LocalDoc-002.pdf'])
  expect((await PDFDocument.load(batch['LocalDoc-001.pdf'])).getPageCount()).toBe(2)
  await page.locator('.file-select').last().click()
  await expect(page.getByRole('button',{name:/移除手机号码遮罩/})).toHaveCount(1)
  await button(page,'移除文件 2').click()
  await expect(page.locator('.privacy-queue,.privacy-summary')).toHaveCount(0)
  await expect(button(page,'已复核 · 撤销')).toBeEnabled()
  await expect(format(page)).toHaveValue('pdf-current')
  await expect(format(page)).toHaveAccessibleDescription('仅第 2 页')
  await expect(button(page,'高斯模糊')).toHaveAttribute('aria-pressed','true')
  await expect(button(page,'适应整页')).toHaveAttribute('aria-pressed','true')
  await expect(manual).toBeVisible()
  await page.mouse.move(0,0)
  await page.evaluate(()=>window.scrollTo(0,0))
  await page.screenshot({path:info.outputPath('redaction-single.png'),fullPage:true,animations:'disabled'})
  await button(page,'撤销上一次编辑').click()
  await expect(manual).toHaveCount(0)
  await expect(button(page,'标记本文件已复核')).toBeEnabled()
  const report=(await download(page,'下载检查报告 · TXT')).bytes.toString('utf8')
  expect(report).toContain('仅导出第 2 页')
  expect(report).toContain('第 1 页 · 手机号码')
  expect(report).not.toMatch(/付款确认|Test Author|13800138000|hello@example/)
  const output=await download(page,'导出脱敏 PDF')
  expect(output.name).toBe('LocalDoc-001-p2.pdf')
  const pdf=await PDFDocument.load(output.bytes,{updateMetadata:false})
  expect(pdf.getPageCount()).toBe(1)
  expect(pdf.context.trailerInfo.Info).toBeUndefined()
})

test('旧链接、拖入追加、排除后重新加入和明确替换使用同一工作台',async({page})=>{
  await page.goto('/#privacy')
  await button(page,'试用示例').click()
  await expect(page.getByText('已标记 5 处')).toBeVisible()
  await button(page,'马赛克').click()
  await page.goto('/#redact')
  await expect(button(page,'马赛克')).toHaveAttribute('aria-pressed','true')
  const extra=await fixture('追加.pdf','13800138000')
  await page.evaluate(data=>{
    const transfer=new DataTransfer()
    transfer.items.add(new File([new Uint8Array(data)],'追加.pdf',{type:'application/pdf'}))
    document.querySelector('main')!.dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:transfer}))
  },[...extra.buffer])
  await expect(button(page,'导出 ZIP')).toBeEnabled()
  await page.getByRole('checkbox',{name:'导出当前文件'}).uncheck()
  await button(page,'移除文件 2').click()
  await expect(button(page,'导出脱敏 PDF')).toBeDisabled()
  await button(page,'重新加入导出').click()
  await expect(button(page,'导出脱敏 PDF')).toBeEnabled()
  await pick(page,'更换文件','新文件.pdf','example@example.com')
  await button(page,'取消').click()
  await expect(page.getByText('已标记 5 处')).toBeVisible()
  await expect(button(page,'马赛克')).toHaveAttribute('aria-pressed','true')
  await pick(page,'更换文件','新文件.pdf','example@example.com')
  await button(page,'确认替换').click()
  await expect(page.getByText('已标记 1 处')).toBeVisible()
  await expect(button(page,'纯黑遮罩')).toHaveAttribute('aria-pressed','true')
  await expect(page.getByRole('heading',{name:'新文件.pdf'})).toBeVisible()
  await expect(page.locator('.privacy-queue')).toHaveCount(0)
  await expect(page.locator('input[type=file]')).toHaveAttribute('multiple','')
})

test('旧版批量检查的历史仍可查看，窄屏中英文单份模式不溢出',async({page},info)=>{
  await page.goto('/#history')
  await page.getByRole('searchbox').waitFor()
  await page.evaluate(()=>new Promise<void>((resolve,reject)=>{
    const db=indexedDB.open('localdoc')
    db.onerror=()=>reject(db.error)
    db.onsuccess=()=>{
      const txn=db.result.transaction('tasks','readwrite')
      txn.objectStore('tasks').add({tool:'privacy',names:['LocalDoc-017.pdf'],created:Date.now(),inputBytes:2000,outputBytes:1200})
      txn.oncomplete=()=>{db.result.close();resolve()}
      txn.onerror=()=>reject(txn.error)
    }
  }))
  await page.reload()
  await expect(page.getByText('LocalDoc-017.pdf').first()).toBeVisible()
  await page.getByRole('combobox',{name:'按工具筛选'}).selectOption('redact')
  await expect(page.getByText('LocalDoc-017.pdf').first()).toBeVisible()
  await page.getByRole('navigation').getByText('智能打码脱敏').click()
  await page.setViewportSize({width:320,height:750})
  await expect(button(page,'批量示例')).toBeVisible()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.locator('.language-switch').click()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.locator('.language-switch').click()
  await button(page,'试用示例').click()
  await expect(button(page,'导出脱敏 PDF')).toBeEnabled()
  await button(page,'适应整页').click()
  for(const width of [320,390,768,1024,1280,1440]){
    await page.setViewportSize({width,height:900})
    for(let i=0;i<2;i++){
      expect.soft(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      if(!i && (width===390 || width===1440)){
        await expect.poll(()=>page.locator('.redaction-canvas-frame').evaluate(el=>el.scrollHeight<=el.clientHeight+1)).toBe(true)
        await page.evaluate(()=>window.scrollTo(0,0))
        await page.screenshot({path:info.outputPath('redact-'+width+'.png'),fullPage:true,animations:'disabled'})
      }
      await page.locator('.language-switch').click()
    }
  }
})

// The offline cache can serve the OCR worker before page.route gets a chance to pause it.
const testWithPausedOcr = test.extend({ serviceWorkers: 'block' })
testWithPausedOcr('停止 OCR 后提示手工复核，报告和导出都不会把扫描当作完整结果',async({page})=>{
  await page.goto('/#redact')
  const scan=await page.evaluate(()=>{
    const c=document.createElement('canvas')
    c.width=600
    c.height=300
    const ctx=c.getContext('2d')!
    ctx.fillStyle='white'
    ctx.fillRect(0,0,c.width,c.height)
    ctx.fillStyle='black'
    ctx.font='28px Arial'
    ctx.fillText('Confidential',40,60)
    return c.toDataURL().split(',')[1]
  })
  const held=Promise.withResolvers<void>()
  await page.route('**/ocr/worker.min.js',async route=>{
    await held.promise
    await route.abort().catch(()=>{})
  })
  try {
    await page.locator('input[type=file]').setInputFiles({name:'photo.png',mimeType:'image/png',buffer:Buffer.from(scan,'base64')})
    await button(page,'停止并手动复核').click({timeout:8000})
  } finally {
    held.resolve()
  }
  await expect(page.getByRole('alert')).toContainText('自动扫描未完成')
  const canvas=page.locator('.privacy-preview canvas')
  await expect(canvas).toBeVisible()
  const box=(await canvas.boundingBox())!
  await page.mouse.move(box.x+10,box.y+10)
  await page.mouse.down()
  await page.mouse.move(box.x+box.width*.5,box.y+box.height*.35)
  await page.mouse.up()
  const report=(await download(page,'下载检查报告 · TXT')).bytes.toString('utf8')
  expect(report).toContain('扫描未完成')
  await button(page,'导出脱敏 PDF').click()
  await expect(button(page,'确认导出')).toBeDisabled()
  await page.getByRole('checkbox',{name:'我已手动检查扫描未完成的文件'}).check()
  expect((await download(page,'确认导出')).name).toBe('LocalDoc-001.pdf')
})
