import { useEffect, useLayoutEffect, useState, type ReactNode, type Ref } from 'react'
import { AlertCircle, Check, CircleCheck, Clock3, FileSearch, LoaderCircle, RotateCw, ScanText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Preview } from '@/features/redact/Preview'
import { categoryLabels, type Category } from '@/features/redact/detection'
import type { Style } from '@/features/redact/masks'
import { openSource, type Source } from '@/features/redact/source'
import { useI18n } from '@/lib/i18n'
import { formatBytes } from '@/lib/files'
import { metadataLabel } from './metadata'
import { editMask, failureReason, type Row, type FileReview } from './review'

type Props = {
  row: Row
  change: (patch: FileReview) => void
  cleanOnly: boolean
  style: Style
  busy: boolean
  rescan: (force:boolean) => void
  next: () => void
  hasNext: boolean
  toolbar: ReactNode
  progress: ReactNode
  stopScan: () => void
  enableManual: () => void
  ready: boolean
  onReady: (page?:number)=>void
  preview: Ref<HTMLDivElement>
}

export function PrivacyPreview({ row, change, cleanOnly, style, busy, rescan, next, hasNext,
  toolbar, progress, stopScan, enableManual, ready, onReady, preview }: Props) {
  const { t } = useI18n()
  const { item, review, pages } = row
  const { file, state, metadata } = item
  const [source, setSource] = useState<Source>()
  const [failed, setFailed] = useState(false)
  const page = Math.min(review.page ?? 0, Math.max(0,item.count-1))
  const edits = review.edits
  const navigate = (page:number) => change({page})
  const labels = categoryLabels(t)
  useLayoutEffect(()=>()=>onReady(undefined),[onReady])
  // Only the selected document needs an interactive rendering worker.
  useEffect(() => {
    if (state !== 'done') return
    const lifetime = new AbortController()
    void openSource(file,lifetime.signal).then(doc => {
      if (!lifetime.signal.aborted) setSource(doc)
    }).catch(() => { if (!lifetime.signal.aborted) setFailed(true) })
    return () => lifetime.abort()
  }, [file,state])

  const title = <div className="privacy-file-heading">
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <FileSearch className="size-4 shrink-0 text-primary"/>
      <h2 className="min-w-0 truncate font-semibold" title={file.name}>{file.name}</h2>
      {toolbar && <span className="shrink-0 text-xs text-muted-foreground">{formatBytes(file.size)}</span>}
    </div>
    {toolbar}
  </div>
  if (state !== 'done' || !source) {
    const error = state === 'failed' || failed
    return <div className="privacy-card p-3.5">
      {title}
      <div className="flex min-h-64 flex-col items-center justify-center gap-3 p-4 text-center text-sm">
        {error ? <AlertCircle className="text-destructive"/> : state==='queued' ? <Clock3 className="text-subtle"/> : <LoaderCircle className="animate-spin text-primary"/>}
        <p role={error?'alert':'status'}>{error ? failureReason(item.error) : state==='queued' ? t('等待本机检查','Waiting to be checked')
          : state==='done' ? t('打开预览…','Opening preview…') : t('正在检查敏感信息和元数据…','Checking sensitive data and metadata…')}</p>
        {progress&&<div className="w-full max-w-sm">{progress}</div>}
        {error && <Button variant="outline" size="sm" disabled={busy} onClick={()=>rescan(item.forceOcr)}><RotateCw/>{t('重试检查','Retry scan')}</Button>}
        {item.error==='incomplete' && <Button variant="ghost" size="sm" disabled={busy} onClick={stopScan}>
          {t('保留已有结果，手动复核','Keep partial results and review manually')}
        </Button>}
      </div>
    </div>
  }
  const hits = new Set<Category>(item.pages[page].map(mask=>mask.kind))
  return <div className="privacy-preview min-w-0">
    <div className="privacy-card mb-2.5 px-3.5 py-3">
      {title}
      {item.partial && <p role="alert" className="mt-2 text-xs leading-5 text-amber-700 dark:text-amber-400">
        {t('自动扫描未完成。请逐页手动核对，或重新运行整份 OCR。','Scan incomplete. Check each page manually or run OCR on all pages again.')}
      </p>}
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs" aria-label={t('元数据及附加项','Metadata and extras')}>
        <span className="text-muted-foreground">{t('元数据及附加项','Metadata and extras')}</span>
        {metadata?.flags.map(flag=><span key={flag} className="metadata-tag" data-flag={flag}>{metadataLabel(flag)}</span>)}
        {!metadata?.flags.length && !metadata?.incomplete && <span>{t('未检出','None detected')}</span>}
        {metadata?.incomplete && <span className="text-amber-700 dark:text-amber-400">{t('部分信息无法检查','Some fields could not be checked')}</span>}
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
        <select className="max-w-full rounded-md border bg-card px-1.5 py-1" aria-label={t('复核页码','Review page')}
          value={page} disabled={busy} onChange={e=>navigate(Number(e.target.value))}>
          {pages.map((list,i)=><option key={i} value={i}>
            {t('第 '+(i+1)+' 页','Page '+(i+1))} · {cleanOnly ? t('检出 '+item.pages[i].length,item.pages[i].length+' detected') : t(list.length+' 处遮罩',list.length===1?'1 mask':list.length+' masks')}
          </option>)}
        </select>
        <span className="min-w-0 flex-1 basis-24 text-muted-foreground">{hits.size ? t('检出 ','Found ')+[...hits].map(k=>labels[k]).join(' / ') : item.partial ? t('请手动复核','Review manually') : t('本页未自动检出','No automatic matches on this page')}</span>
        <Button size="xs" variant="ghost" className="ml-auto text-primary" disabled={busy} onClick={()=>rescan(true)}
          title={t('重新扫描全部页面，保留手动框选','Rescan all pages and keep manual masks')}>
          <ScanText/>{t('整份 OCR','OCR all pages')}
        </Button>
      </div>
    </div>
    <Preview ref={preview} source={source} index={page} onReady={onReady} navigate={navigate}
      zoom={review.zoom??100} setZoom={zoom=>change({zoom})}
      drawing={review.drawing??true} setDraw={drawing=>change({drawing})}
      readOnly={cleanOnly} style={style} masks={pages[page]} locked={busy}
      add={mask=>{enableManual();change({edits:editMask(edits,{type:'add',index:page,mask}), reviewed:false})}}
      remove={mask=>change({edits:editMask(edits,{type:'remove',index:page,mask}), reviewed:false})}
      canUndo={!!edits?.steps.length} undo={()=>change({page:edits?.steps.at(-1)?.index,edits:editMask(edits,'undo'),reviewed:false})}/>
    <div className="mt-2 flex flex-wrap justify-between gap-1">
      <Button size="sm" variant="outline" aria-pressed={!!review.reviewed}
        className={review.reviewed?'text-emerald-700 dark:text-emerald-400':''}
        onClick={()=>change({reviewed:!review.reviewed})} disabled={busy || !ready}>
        {review.reviewed?<Check/>:<CircleCheck/>}
        {review.reviewed?t('已复核 · 撤销','Reviewed · Undo'):t('标记本文件已复核','Mark file reviewed')}
      </Button>
      {hasNext && <Button size="sm" variant="ghost" className="text-primary" disabled={busy} onClick={next}>
        {t('下一份待复核 →','Next pending file →')}
      </Button>}
    </div>
  </div>
}
