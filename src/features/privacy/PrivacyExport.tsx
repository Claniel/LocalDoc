import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Download, FileArchive, FileText, LoaderCircle, ShieldCheck, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { isPdf } from '@/features/redact/source'
import { categoryLabels, type Category } from '@/features/redact/detection'
import type { Style } from '@/features/redact/masks'
import { outputs, type Output } from '@/features/redact/raster'
import { RasterExportControls } from '@/features/redact/RasterExportControls'
import { downloadBlob } from '@/lib/files'
import { recordTask } from '@/lib/history'
import { useI18n } from '@/lib/i18n'
import { exportPrivateCopies, privateStem, PrivacyExportError } from './export'
import { privacyReport, type Row } from './review'

type Props = {
  rows: Row[]
  cleanOnly: boolean
  style: Style
  locked: boolean
  onBusy: (value:boolean)=>void
  focus: (id:number)=>void
  ready: boolean
  navigate: (page:number)=>void
  setFormat: (format:Output)=>void
}

function pageOmissions(row: Row, index: number) {
  const masks = new Set(row.pages[index])
  const omitted: Record<Category, number> = { phone:0, identity:0, email:0, card:0, money:0, manual:0 }
  for (const mask of row.item.pages[index] ?? []) {
    if (!masks.has(mask)) omitted[mask.kind]++
  }
  row.review.edits?.manual.forEach((page,mask)=>{
    if (page === index && !masks.has(mask)) omitted.manual++
  })
  return omitted
}

function PageWarning({row,all,navigate}: Pick<Props,'navigate'> & {row:Row;all:boolean}) {
  const { t } = useI18n()
  const index = row.review.page ?? 0
  const count = row.item.count
  if (row.masks && (all ? !row.unmarked : row.pages[index]?.length)) return null
  // In all-page mode, jump to the next blank page for review. In current-page
  // mode, offer the next page that can actually be exported.
  let target: number | undefined
  for (let offset=1; offset<count && row.masks; offset++) {
    const other = (index+offset)%count
    if (all ? !row.pages[other].length : row.pages[other].length) {
      target=other
      break
    }
  }
  return <div role="status" className="rounded-lg bg-amber-500/10 p-2.5 leading-5 text-amber-800 dark:text-amber-300">
    {!row.masks ? t('请先在预览中框选要遮盖的内容。', 'Draw a mask on the preview to enable export.')
      : !all ? t('当前页没有遮罩，请手动框选或切换页面。', 'No masks on this page. Draw a mask or switch pages.')
        : t('有 '+row.unmarked+' 页没有遮罩，将保留原画面。',row.unmarked+(row.unmarked===1?' page has':' pages have')+' no masks and will remain visible.')}
    {target!==undefined && <button type="button" className="block font-medium underline underline-offset-2" onClick={()=>navigate(target)}>
      {t('查看第 '+(target+1)+' 页','Review page '+(target+1))}
    </button>}
  </div>
}

export function PrivacyExport({rows,cleanOnly,style,locked,onBusy,focus,ready,navigate,setFormat}: Props) {
  const { t } = useI18n()
  const [anonymous,setAnonymous] = useState(true)
  const [confirm,setConfirm] = useState(false)
  const [acknowledged,setAcknowledged] = useState(false)
  const [progress,setProgress] = useState<{file:number;pages:number}>()
  const controller = useRef<AbortController | null>(null)
  const selected = rows.filter(r=>r.included)
  const total = selected.length
  const single = rows.length===1 ? rows[0] : undefined
  const format = single?.review.format ?? 'pdf'
  const { all, extension } = outputs[format]
  const index = single?.review.page ?? 0
  const thisPageOnly = !!single && !all
  const expandedScope = !single && selected.some(r=>r.item.count>1 && !outputs[r.review.format ?? 'pdf'].all)
  const unreviewed = selected.filter(r=>!r.review.reviewed).length
  const unmarked = thisPageOnly ? 0 : selected.reduce((n,r)=>n+r.unmarked,0)
  const totalPages = thisPageOnly ? 1 : selected.reduce((n,r)=>n+r.item.count,0)
  const skipped = rows.length-total
  const failed = rows.filter(r=>r.item.state==='failed').length
  const incomplete = selected.filter(r=>r.item.metadata?.incomplete).length
  const partial = selected.filter(r=>r.item.partial).length
  const pdfs = single ? Number(extension==='pdf') : selected.filter(r=>isPdf(r.item.file)).length
  const pngs = single && extension==='zip' ? totalPages : total-pdfs
  const zip = total>1 || (!!single && extension==='zip')
  const labels=categoryLabels(t)
  const pageOnly = single && !all ? pageOmissions(single,index) : undefined
  const omissions=(Object.keys(labels) as Category[]).flatMap(kind=>{
    const n=pageOnly?.[kind] ?? selected.reduce((sum,r)=>sum+r.omitted[kind],0)
    return n ? [labels[kind]+' × '+n] : []
  })
  const manualOmitted = pageOnly ? !!pageOnly.manual : selected.some(row=>row.omitted.manual>0)
  const omittedText = (manualOmitted ? t('未应用遮罩 · ','Masks omitted · ') : t('未应用自动遮罩 · ','Automatic masks omitted · '))+omissions.join(' / ')
  const nameWarning = t('导出文件名保留原名，可能含有隐私信息。','Original file names may reveal private details.')
  const batchFormat = zip ? 'ZIP' : pdfs ? 'PDF' : 'PNG'
  const disabled = locked || !total || (!!single && (!ready || (!cleanOnly && !all && !single.pages[index]?.length)))
  const needsAck = cleanOnly || partial>0
  useEffect(()=>()=>controller.current?.abort(),[])

  async function save(){
    if (disabled || controller.current || (needsAck&&!acknowledged)) return
    const job = new AbortController()
    const {signal} = job
    controller.current=job
    onBusy(true)
    setProgress({file:0,pages:0})
    setConfirm(false)
    try {
      const {blob,filename} = await exportPrivateCopies(
        selected.map(({item,pages})=>({id:item.id,file:item.file,count:item.count,pages})),
        {style,anonymous,signal,single:single ? {format,pageIndex:index,cleanOnly} : undefined,
          progress:(file,pages)=>{if(!signal.aborted)setProgress({file,pages})}})
      signal.throwIfAborted()
      downloadBlob(blob,filename)
      // History never needs real names, even if the user wants them in the archive.
      const suffix = single && !all && single.item.count>1 ? '-p'+(index+1) : ''
      void recordTask({tool:'redact',inputBytes:selected.reduce((n,r)=>n+r.item.file.size,0),outputBytes:blob.size,
        names:selected.map(r=>privateStem(r.item.id)+(single ? suffix+'.'+extension : isPdf(r.item.file)?'.pdf':'.png'))})
      toast.success(t('已生成 '+total+' 份副本',total===1?'Created 1 copy':'Created '+total+' copies'))
    } catch (error) {
      if (signal.aborted) return
      const item = error instanceof PrivacyExportError && selected[error.index]?.item
      if (item) focus(item.id)
      toast.error((item ? item.file.name+' · ' : '')+t('导出失败，未下载任何文件。请重试或减少文件数。','Export failed. Nothing downloaded. Retry or use fewer files.'))
    } finally {
      if (controller.current===job) {
        controller.current=null
        setProgress(undefined)
        onBusy(false)
      }
    }
  }
  function start(){
    if (disabled || controller.current) return
    if (single && !needsAck) return void save()
    setAcknowledged(false)
    setConfirm(true)
  }
  function cancel(){
    if (!controller.current) return
    controller.current.abort()
    controller.current=null
    setProgress(undefined)
    onBusy(false)
    toast.info(t('已取消导出，编辑内容已保留','Export cancelled. Your edits are still here.'))
  }
  function report(){
    const blob = new Blob(['\uFEFF',privacyReport(rows,cleanOnly)],{type:'text/plain;charset=utf-8'})
    downloadBlob(blob,'LocalDoc-privacy-report.txt')
  }

  return <div className="space-y-3 border-t pt-3 text-xs">
    <label className="flex cursor-pointer items-center gap-2">
      <input type="checkbox" aria-label={t('匿名文件名','Anonymous filenames')} checked={anonymous} disabled={!!progress} onChange={e=>setAnonymous(e.target.checked)}/>
      {t('匿名文件名','Anonymous filenames')}<span className="ml-auto text-muted-foreground">{anonymous && total>0 ? privateStem(selected[0].item.id) : ''}</span>
    </label>
    {single ? <RasterExportControls disabled={disabled} state={{
      tool:cleanOnly?'clean':'redact', index, count:single.item.count, format, setFormat,
      busy:!!progress, progress:progress?.pages, save:start, cancel,
    }}>
      {!locked && single.item.state==='done' && <>
        {!cleanOnly && <PageWarning row={single} all={all} navigate={navigate}/>}
        {!cleanOnly && !!omissions.length && <p className="leading-5 text-amber-800 dark:text-amber-300">{omittedText}</p>}
        {!anonymous && <p className="leading-5 text-amber-800 dark:text-amber-300">{nameWarning}</p>}
        {!!incomplete && <p className="leading-5 text-amber-800 dark:text-amber-300">{t('部分元数据无法检查。','Some metadata could not be checked.')}</p>}
      </>}
    </RasterExportControls> : <>
      <div className="flex flex-wrap justify-between gap-1 text-muted-foreground">
        <span>{t('将导出 '+total+' 份 · '+totalPages+' 页',total+' to export · '+totalPages+(totalPages===1?' page':' pages'))}</span>
        {!!skipped && <span>{t('跳过 '+skipped+' 份',skipped+' skipped')}</span>}
      </div>
      {progress ? <div className="flex items-center justify-between gap-2" role="status">
        <LoaderCircle className="size-4 animate-spin text-primary"/>
        <span>{t('生成副本 ','Exporting ')}{progress.file+1} / {total} · {progress.pages} / {selected[progress.file]?.item.count} {t('页','pages')}</span>
        <Button size="icon-sm" variant="outline" aria-label={t('取消导出','Cancel export')} onClick={cancel}><X/></Button>
      </div> :
        <Button className="privacy-export w-full" disabled={disabled} onClick={start}>
          {total>1?<FileArchive/>:<Download/>}{!total ? t('导出副本','Export copies') : t('导出 '+batchFormat,'Export '+batchFormat)}
        </Button>}
    </>}
    <Button className="w-full" size="sm" variant="outline" disabled={locked || !rows.length} onClick={report}>
      <FileText/>{t('下载检查报告 · TXT','Check report · TXT')}
    </Button>
    <p className="flex items-start gap-1.5 leading-5 text-muted-foreground">
      <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600"/>
      {thisPageOnly ? t('报告覆盖全部页面。报告和历史仅用编号，不含原文件名和原文。','Reports cover all pages. Reports and history use numbers only, omitting names and text.')
        : t('检查报告与历史仅用编号，不写入原文件名、原文或字段值。','Reports and history use numbers only. No original names, text or field values.')}
    </p>
    <Dialog open={confirm} onOpenChange={setConfirm}>
      <DialogContent>
        <DialogTitle className="pr-7 text-lg font-semibold">{cleanOnly?t('仅清理元数据？','Clean metadata only?'):t('确认脱敏范围','Review redaction scope')}</DialogTitle>
        <DialogDescription className="leading-6 text-muted-foreground">
          {t('生成 '+total+' 份副本，共 '+totalPages+' 页。','Create '+total+(total===1?' copy':' copies')+' covering '+totalPages+(totalPages===1?' page. ':' pages. '))}
          {pdfs>0 && t('PDF 将逐页转为图像，失去可复制文字、链接、交互表单和数字签名。','PDFs are flattened, losing selectable text, links, interactive forms and digital signatures. ')}
          {single && extension!=='pdf' ? t('所选页面将转为 PNG。','Selected pages become PNGs. ') :
            !single && pdfs<total && t('图片将转为 PNG。','Images become PNG files. ')}
          {t('原件保持不变。','Originals stay unchanged.')}
        </DialogDescription>
        <div className="space-y-1.5 rounded-xl bg-muted p-3 text-sm">
          <p>{thisPageOnly ? t('仅第 '+(index+1)+' 页 · ','Page '+(index+1)+' only · ') : t('包含 ','Included ')}{pdfs} PDF · {pngs} PNG {zip?'→ ZIP':''}</p>
          <p>{t('未标记复核 '+unreviewed+' 份 · 跳过 '+skipped+' 份（含失败 '+failed+' 份）',
            unreviewed+' unreviewed · '+skipped+' skipped ('+failed+' failed)')}</p>
          {!!incomplete && <p>{t(incomplete+' 份文件的元数据检查不完整。','Incomplete metadata checks on '+incomplete+(incomplete===1?' file.':' files.'))}</p>}
          {!anonymous && <p>{nameWarning}</p>}
        </div>
        <div className="flex gap-2 rounded-xl bg-amber-500/10 p-3 leading-6 text-amber-800 dark:text-amber-300">
          <AlertTriangle className="mt-1 size-4 shrink-0"/>
          <div>
            {expandedScope && <strong className="block">{t('批量导出包含所选文件的全部页面，单份的「当前页」设置暂不生效。','Batch export includes every page of each selected file. The single-file “Current page” setting is paused.')}</strong>}
            {!!partial && <strong className="block">{t(partial+' 份文件未完成自动扫描，请手动确认打码范围。','Incomplete automatic scans · '+partial+'. Check the masks manually.')}</strong>}
            {cleanOnly ? t('不会应用任何遮罩。页面中的文字、照片和可见批注仍可见。','No masks will be applied. Text, photos and visible annotations remain visible.') :
            <>{!!unmarked && <strong className="block">{t(unmarked+' 页没有遮罩，将保留原画面。',unmarked+(unmarked===1?' page has':' pages have')+' no masks and will remain visible.')}</strong>}
              {!!omissions.length && <strong className="block">{omittedText}</strong>}
              {t('只遮盖预览中的选区。未选中的内容仍可见，自动识别可能漏检，请逐页复核。','Only masks shown in the preview will be applied. Check each page for missed or excluded details.')}</>}
          </div>
        </div>
        {needsAck && <label className="flex cursor-pointer items-center gap-2">
          <input type="checkbox" className="accent-primary" checked={acknowledged} onChange={e=>setAcknowledged(e.target.checked)}/>
          {cleanOnly ? t('我知道页面内容不会打码','I understand that page content will not be masked')
            : t('我已手动检查扫描未完成的文件','I manually checked the files with incomplete scans')}
        </label>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={()=>setConfirm(false)}>{t('返回复核','Back to review')}</Button>
          <Button disabled={disabled || (needsAck&&!acknowledged)} onClick={()=>void save()}>{t('确认导出','Confirm export')}</Button>
        </div>
      </DialogContent>
    </Dialog>
  </div>
}
