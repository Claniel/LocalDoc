import { readFile, writeFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { unzipSync } from 'fflate'

const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true})
async function fixture(name:string,...lines:string[]){
  const doc=await PDFDocument.create()
  doc.setAuthor('SecretAuthor')
  doc.setTitle('ConfidentialSubject')
  lines.forEach(line=>doc.addPage([460,220]).drawText(line,{x:38,y:100,size:24}))
  return {name,mimeType:'application/pdf',buffer:Buffer.from(await doc.save())}
}
async function download(page:Page,name:string) {
  const [file]=await Promise.all([page.waitForEvent('download'),button(page,name).click()])
  return {name:file.suggestedFilename(),data:await readFile(await file.path())}
}

test('多份拖入直接显示列表，文件级调整和报告不泄露原文',async({page})=>{
  await page.goto('/#redact')
  await expect(page.locator('.mode-switch')).toHaveCount(0)
  const input=page.locator('input[type=file]')
  const a=await fixture('private.pdf','Contact 13800138000','No private details')
  const b=await fixture('private.pdf','person@example.com')
  await input.setInputFiles([a,b])
  await expect(page).toHaveURL(/#redact$/)
  const files=page.locator('.file-select')
  await expect(files).toHaveCount(2)
  await expect(page.locator('.privacy-export')).toBeEnabled()
  await expect(page.locator('.metadata-tag[data-flag=author]')).toHaveText('作者')
  await expect(page.locator('.privacy-workspace')).not.toContainText('SecretAuthor')
  await button(page,'马赛克').click()
  await button(page,'标记本文件已复核').click()
  await button(page,'下一份待复核 →').click()
  await expect(files.last()).toHaveAttribute('aria-current','true')
  const {data}=await download(page,'下载检查报告 · TXT')
  const report=data.toString('utf8')
  expect(report).toContain('已复核')
  expect(report).toContain('第 2 页 · 未检出')
  expect(report).toContain('电子邮箱')
  expect(report).toContain('作者')
  expect(report).not.toMatch(/private\.pdf|13800138000|example.com|SecretAuthor|ConfidentialSubject/)
  await page.goto('/#pdf')
  await page.getByRole('navigation').getByText('智能打码脱敏').click()
  await expect(button(page,'马赛克')).toHaveAttribute('aria-pressed','true')
  await expect(files.first()).toContainText('已复核')
  await expect(files.last()).toHaveAttribute('aria-current','true')
  const email = page.getByRole('checkbox',{name:'电子邮箱',exact:true})
  await email.uncheck()
  await expect(files.last()).toContainText('跳过')
  await expect(files.first()).not.toContainText('已复核')
  await button(page,'导出 PDF').click()
  await expect(page.getByRole('dialog')).toContainText('1 页没有遮罩')
  await button(page,'返回复核').click()
  await email.check()
  await button(page,'导出 ZIP').click()
  const zipped=unzipSync((await download(page,'确认导出')).data)
  expect(Object.keys(zipped)).toEqual(['LocalDoc-001.pdf','LocalDoc-002.pdf'])
  expect((await PDFDocument.load(zipped['LocalDoc-001.pdf'])).getPageCount()).toBe(2)
  await page.goto('/#history')
  await expect(page.getByText(/已为您本地安全处理 2 个文件/)).toBeVisible()
  // The editor stays mounted across tabs. Check the persisted data itself,
  // then reload without any open documents to isolate the history view.
  const tasks=await page.evaluate(()=>new Promise<unknown[]>((resolve,reject)=>{
    const db=indexedDB.open('localdoc')
    db.onerror=()=>reject(db.error)
    db.onsuccess=()=>{
      const read=db.result.transaction('tasks').objectStore('tasks').getAll()
      read.onsuccess=()=>resolve(read.result)
      read.onerror=()=>reject(read.error)
      db.result.close()
    }
  }))
  expect(tasks).toEqual([expect.objectContaining({tool:'redact',names:['LocalDoc-001.pdf','LocalDoc-002.pdf']})])
  expect(JSON.stringify(tasks)).not.toMatch(/private\.pdf|13800138000|example.com|SecretAuthor|ConfidentialSubject/)
  await page.reload()
  await expect(page.locator('main')).toContainText('LocalDoc-002.pdf')
  await expect(page.locator('main')).not.toContainText('private.pdf')
})

test('单份文件直接检查隐私，切换仅清理和重新 OCR 不丢手动框',async({page})=>{
  await page.goto('/#redact')
  await page.locator('input[type=file]').setInputFiles(await fixture('sample.pdf','13800138000'))
  const phone=page.getByRole('button',{name:/移除手机号码遮罩/})
  await phone.click()
  await expect(phone).toHaveCount(0)
  await expect(page.locator('.metadata-tag[data-flag=author]')).toBeVisible()
  await expect(page.locator('.privacy-queue')).toHaveCount(0)
  const rect=(await page.locator('.privacy-preview canvas').boundingBox())!
  await page.mouse.move(rect.x+12,rect.y+12)
  await page.mouse.down()
  await page.mouse.move(rect.x+85,rect.y+39)
  await page.mouse.up()
  const manual=page.getByRole('button',{name:/移除手动框选遮罩/})
  await expect(manual).toHaveCount(1)
  await button(page,'仅清理元数据').click()
  await expect(manual).toHaveCount(0)
  await button(page,'脱敏并清理').click()
  await expect(manual).toHaveCount(1)
  await button(page,'标记本文件已复核').click()
  await button(page,'整份 OCR').click()
  await button(page,'确认').click()
  await expect(manual).toBeVisible({timeout:40000})
  await expect(button(page,'标记本文件已复核')).toBeEnabled()
  await expect(phone).toHaveCount(1)
})

test('批量检查跳过损坏件，可追加、补框、移除、撤销和清空',async({page})=>{
  await page.goto('/#privacy')
  const input=page.locator('input[type=file]')
  await input.setInputFiles([{name:'bad.pdf',mimeType:'application/pdf',buffer:Buffer.from('broken')},await fixture('a.pdf','Public text')])
  await expect(page.locator('.file-select').last()).toContainText('未打码')
  await expect(button(page,'重试检查')).toBeVisible()
  await button(page,'移除文件 1').click()
  await expect(page.locator('.privacy-queue')).toHaveCount(0)
  await expect(button(page,'追加')).toBeVisible()
  const canvas=page.locator('.privacy-preview canvas')
  await expect(canvas).toBeVisible()
  const rect=(await canvas.boundingBox())!
  await page.mouse.move(rect.x+12,rect.y+20)
  await page.mouse.down()
  await page.mouse.move(rect.x+90,rect.y+55)
  await page.mouse.up()
  await expect(page.locator('.privacy-export')).toBeEnabled()
  await input.setInputFiles(await fixture('b.pdf','test@example.com'))
  await expect(page.locator('.privacy-row[data-state=done]')).toHaveCount(2)
  await expect(button(page,'移除文件 2')).toBeVisible()
  await expect(button(page,'导出 ZIP')).toBeEnabled()
  await button(page,'撤销上一次编辑').click()
  await expect(page.locator('.file-select').first()).toContainText('未打码')
  await expect(button(page,'导出 PDF')).toBeEnabled()
  await button(page,'清空列表').click()
  await button(page,'确认').click()
  await expect(page.locator('.privacy-row')).toHaveCount(0)
  await expect(button(page,'选择待检查文件')).toBeVisible()
})

test('排除类别后列出未遮盖项，跳过文件不影响匿名编号，取消导出不留下载和记录',async({page})=>{
  await page.goto('/#privacy')
  await page.locator('input[type=file]').setInputFiles([
    await fixture('first.pdf','No private details'),await fixture('second.pdf','13800138000','customer@example.com')
  ])
  await expect(page.locator('.privacy-row[data-state=done]')).toHaveCount(2)
  await page.getByRole('checkbox',{name:'手机号码',exact:true}).uncheck()
  await button(page,'马赛克').click()
  const {data}=await download(page,'下载检查报告 · TXT')
  expect(data.toString()).toContain('文件 001 · 跳过')
  expect(data.toString()).toContain('文件 002 · 计划导出')
  await button(page,'导出 PDF').click()
  await expect(page.getByRole('dialog')).toContainText('未应用自动遮罩 · 手机号码 × 1')
  await page.evaluate(()=>{
    const encode=HTMLCanvasElement.prototype.toBlob
    HTMLCanvasElement.prototype.toBlob=function(callback,mime,quality){
      HTMLCanvasElement.prototype.toBlob=encode
      encode.call(this,blob=>{
        window.addEventListener('release-copy',()=>callback(blob),{once:true})
        document.body.dataset.encoded='ready'
      },mime,quality)
    }
  })
  const downloads:string[]=[]
  page.on('download',file=>downloads.push(file.suggestedFilename()))
  await button(page,'确认导出').click()
  await expect(page.locator('body')).toHaveAttribute('data-encoded','ready')
  await button(page,'取消导出').click()
  await page.evaluate(()=>window.dispatchEvent(new Event('release-copy')))
  await expect(button(page,'马赛克')).toHaveAttribute('aria-pressed','true')
  await button(page,'导出 PDF').click()
  expect((await download(page,'确认导出')).name).toBe('LocalDoc-002.pdf')
  expect(downloads).toEqual(['LocalDoc-002.pdf'])
  await page.goto('/#history')
  await expect(page.getByText(/已为您本地安全处理 1 个文件/)).toBeVisible()
  await expect(page.locator('main')).toContainText('LocalDoc-002.pdf')
})

test('内置混合示例可暂停恢复，切换中英文、深色和窄屏不丢进度',async({page},info)=>{
  await page.goto('/#privacy')
  await expect(page.getByRole('heading',{name:'智能打码脱敏'})).toBeVisible()
  await expect(page.locator('.mode-switch')).toHaveCount(0)
  await button(page,'批量示例').click()
  await button(page,'暂停检查').click()
  await button(page,'继续检查').click()
  await expect(page.locator('.privacy-row[data-state=done]')).toHaveCount(3,{timeout:50000})
  await expect(page.locator('.privacy-preview canvas')).toBeVisible()
  await button(page,'标记本文件已复核').click()
  await button(page,'下一份待复核 →').click()
  await expect(page.locator('.metadata-tag[data-flag=author]')).toBeVisible()
  await expect(page.locator('.privacy-preview canvas')).toBeVisible()
  const report=await download(page,'下载检查报告 · TXT')
  await writeFile(info.outputPath(report.name),report.data)
  await page.mouse.move(0,0)
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}))
  await page.screenshot({path:info.outputPath('privacy.png'),fullPage:true,animations:'disabled'})
  await button(page,'切换深色模式').click()
  await page.locator('.language-switch').click()
  await expect(page.locator('.file-select').first()).toContainText('Reviewed')
  await expect(page.locator('.metadata-tag[data-flag=author]')).toHaveText('Author')
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}))
  await page.screenshot({path:info.outputPath('privacy-en.png'),fullPage:true,animations:'disabled'})
  for (const width of [1280,1024,768,390,320]) {
    await page.setViewportSize({width,height:780})
    for(let round=0;round<2;round++){
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await page.locator('.language-switch').click()
    }
  }
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}))
  await page.screenshot({path:info.outputPath('privacy-mobile.png'),fullPage:true,animations:'disabled'})
})
