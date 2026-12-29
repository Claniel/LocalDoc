import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle, CheckCheck, ChevronRight, CircleCheck, Clock3, EyeOff, FileImage, FileText,
  Fingerprint, FolderPlus, Layers, LoaderCircle, Pause, Play, RefreshCw, ShieldCheck, Trash2, X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { categoryLabels, type Category } from '@/features/redact/detection'
import type { Style } from '@/features/redact/masks'
import { isPdf } from '@/features/redact/source'
import { formatBytes } from '@/lib/files'
import { t, useI18n } from '@/lib/i18n'
import { usePrivacyQueue } from './usePrivacyQueue'
import { PrivacyExport } from './PrivacyExport'
import { PrivacyPreview } from './PrivacyPreview'
import { reviewFiles, type FileReview, type Reviews, type Row } from './review'
import './privacy.css'

type Props = {
  files: File[]
  onAdd: ()=>void
  onReplace: ()=>void
  onReset: ()=>void
  onEdited: (busy:boolean)=>void
  onRemove: (index:number)=>void
}

function status(row: Row, cleanOnly: boolean){
  const {item,review} = row
  if (item.state === 'failed') return t('检查失败','Failed')
  if (item.state === 'queued') return t('等待检查','Queued')
  if (item.state === 'scanning') return t('正在检查','Checking')
  if (!row.eligible) return t('未打码 · 跳过','No masks · Skipped')
  if (review.skip) return t('已排除','Excluded')
  if (cleanOnly) return t('仅清理','Metadata only')
  return t(row.masks+' 处遮罩',row.masks===1?'1 mask':row.masks+' masks')
}

function Stat({icon:Icon,label,value}: {icon:typeof Layers;label:string;value:string|number}){
  return <div className="privacy-stat">
    <span><Icon size={18}/></span>
    <div><small>{label}</small><strong>{value}</strong></div>
  </div>
}

export default function PrivacyTool({files,onAdd,onReplace,onReset,onEdited,onRemove}:Props){
  const { t } = useI18n()
  const queue = usePrivacyQueue(files)
  const {items,paused,progress} = queue
  const [current,select] = useState<number>()
  const [reviews,setReviews] = useState<Reviews>({})
  const [excluded,setExcluded] = useState<Category[]>([])
  const [style,setStyle] = useState<Style>('black')
  const [cleanOnly,setCleanOnly] = useState(false)
  const [busy,setBusy] = useState(false)
  const [previewPage,setPreviewPage] = useState<number>()
  const [prompt,ask] = useState<'clear'|'remove'|'rescan'>()
  const rows = useMemo(()=>reviewFiles(items,reviews,{excluded,cleanOnly}),[items,reviews,excluded,cleanOnly])
  const row = rows.find(r=>r.item.id===current) ?? rows[0]
  const list = useRef<HTMLDivElement>(null)
  const preview = useRef<HTMLDivElement>(null)
  useEffect(()=>{
    const container = list.current
    const active = container?.querySelector('.privacy-row[data-current=true]')
    if (!container || !active) return
    const bounds = container.getBoundingClientRect()
    const selected = active.getBoundingClientRect()
    if (selected.top < bounds.top) container.scrollTop += selected.top-bounds.top-5
    else if (selected.bottom > bounds.bottom) container.scrollTop += selected.bottom-bounds.bottom+5
  },[row?.item.id])
  const done = rows.filter(r=>r.item.state==='done')
  const failed = rows.filter(r=>r.item.state==='failed').length
  const checked = done.length+failed
  const scanning = checked<files.length
  const detected = done.reduce((sum,r)=>sum+r.detected,0)
  const batch = done.filter(r=>!r.review.skip)
  const marked = batch.reduce((sum,r)=>sum+r.masks,0)
  const reviewed = done.filter(r=>r.review.reviewed).length
  const hidden = done.filter(r=>r.item.metadata?.flags.length).length
  const labels = categoryLabels(t)
  const styles = {black:t('纯黑遮罩','Black'),mosaic:t('马赛克','Mosaic'),blur:t('高斯模糊','Blur')}
  const activeStage = progress?.stage
  if(!row) return null
  const { item, review } = row
  const single = rows.length===1
  const page = review.page??0
  const ready = item.state==='done' && previewPage===page
  const i = rows.indexOf(row)
  const next = [...rows.slice(i+1),...rows.slice(0,i)].find(r=>r.included && !r.review.reviewed)

  function change(patch:FileReview,id=item.id){
    setReviews(prev=>({...prev,[id]:{...prev[id],...patch}}))
  }
  function resetMarks(){
    setReviews(prev=>Object.fromEntries(Object.entries(prev).map(([id,value])=>[id,{...value,reviewed:false}])))
  }
  function toggleCategory(kind:Category,enabled:boolean){
    setExcluded(prev=>enabled?prev.filter(k=>k!==kind):[...prev,kind])
    resetMarks()
  }
  function remove(index:number){
    const id = rows[index].item.id
    if (rows.length===1) return onReset()
    if (id===item.id) select((rows[index+1]??rows[index-1]).item.id)
    setReviews(prev=>{const next={...prev};delete next[id];return next})
    queue.remove(id)
    onRemove(index)
  }
  function retry(force:boolean){
    // A new text layer invalidates automatic mask objects and undo references.
    change({reviewed:false,edits:review.edits && {manual:review.edits.manual,removed:new Set(),steps:[]}})
    queue.retry(item.id,force)
    if (paused) queue.resume()
  }
  function rescan(force:boolean){
    if (review.reviewed || review.edits?.removed.size) ask('rescan')
    else retry(force)
  }
  function setMode(value:boolean) {
    if (value===cleanOnly) return
    setCleanOnly(value)
    resetMarks()
  }
  function navigate(target:number) {
    change({page:target})
    preview.current?.scrollIntoView({block:'nearest'})
  }
  const progressBar = scanning && <div className="space-y-1 px-3 py-2 text-xs text-primary" role="status">
    <div className="flex flex-wrap items-center justify-between gap-1">
      <span>{paused?t('检查已暂停','Paused') : activeStage?.kind==='ocr' ? t('OCR · 第 '+activeStage.page+' 页','OCR · Page '+activeStage.page)
        : activeStage?.kind==='load'?t('加载 OCR','Loading OCR'):t('本地检查中','Checking locally')}</span>
      <div className="flex gap-1">
        {single && item.state==='scanning' && item.count>0 &&
          <Button size="xs" variant="ghost" onClick={()=>queue.stopScan(item.id)}>{t('停止并手动复核','Stop and review manually')}</Button>}
        <Button size="xs" variant="outline" onClick={paused?queue.resume:queue.pause}>
          {paused?<Play/>:<Pause/>}{paused?t('继续检查','Resume'):t('暂停检查','Pause')}
        </Button>
      </div>
    </div>
    <progress className="h-1 w-full accent-primary" value={checked+(progress?.value??0)/100} max={files.length}/>
  </div>
  const toolbar = single && <div className="privacy-single-actions">
    <Button size="sm" variant="outline" className="text-primary" disabled={busy} onClick={onAdd}>
      <FolderPlus/>{t('追加','Add more')}
    </Button>
    <Button size="sm" variant="ghost" disabled={busy} onClick={onReplace}>
      <RefreshCw/>{t('更换文件','Replace file')}
    </Button>
    <Button size="icon-sm" variant="ghost" disabled={busy} aria-label={t('关闭文件','Close file')} title={t('关闭文件','Close file')}
      onClick={()=>review.edits||review.reviewed?ask('remove'):onReset()}><X/></Button>
  </div>
  return <section className="privacy-workspace" data-layout={single?'single':'batch'}>
    {!single && <div className="privacy-summary">
      <Stat icon={Layers} label={t('检查进度','Files checked')} value={checked+' / '+files.length}/>
      <Stat icon={Fingerprint} label={t('敏感信息 · 处','Detected items')} value={detected}/>
      <Stat icon={FileText} label={t('含元数据或附加项 · 份','Metadata or extras')} value={hidden}/>
      <Stat icon={CheckCheck} label={t('已复核 · 份','Files reviewed')} value={reviewed+' / '+done.length}/>
    </div>}
    <div className="privacy-grid">
      {!single && <aside className="privacy-card privacy-queue">
        <header className="flex flex-wrap items-center justify-between gap-1 border-b px-3.5 py-3">
          <h2>{t('文件列表','Files')} <span className="text-muted-foreground">{rows.length}</span></h2>
          <div className="flex">
            <Button size="xs" variant="ghost" className="text-primary" disabled={busy} onClick={onAdd}><FolderPlus/>{t('追加','Add')}</Button>
            <Button size="icon-sm" variant="ghost" disabled={busy} aria-label={t('清空列表','Clear list')} title={t('清空列表','Clear list')} onClick={()=>ask('clear')}><Trash2/></Button>
          </div>
        </header>
        {progressBar}
        <div className="privacy-list" ref={list}>
          {rows.map((entry,index)=>{
            const {item:fileRow,review:state} = entry
            const Icon = fileRow.state==='failed'? AlertCircle : fileRow.state==='scanning'?LoaderCircle :
              fileRow.state==='queued'?Clock3:isPdf(fileRow.file)?FileText:FileImage
            return <div key={fileRow.id} data-state={fileRow.state} className="privacy-row" data-current={item.id===fileRow.id}>
              <button className="file-select" aria-current={item.id===fileRow.id} onClick={()=>select(fileRow.id)} title={fileRow.file.name}>
                <span className="privacy-file-icon"><Icon className={fileRow.state==='scanning'?'animate-spin':''} size={17}/></span>
                <span className="min-w-0">
                  <b className="block truncate">{fileRow.file.name}</b>
                  <small>{String(fileRow.id).padStart(3,'0')} · {fileRow.count?t(fileRow.count+' 页',fileRow.count===1?'1 page':fileRow.count+' pages'):formatBytes(fileRow.file.size)} · {status(entry,cleanOnly)}</small>
                  {fileRow.state==='done' && <span className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground">
                    {!!fileRow.metadata?.flags.length&&<span>{t('附加项 ','Metadata ')}{fileRow.metadata.flags.length}</span>}
                    {(fileRow.partial||fileRow.metadata?.incomplete)&&<span className="text-amber-700 dark:text-amber-400">{t('检查不完整','Partial check')}</span>}
                    {state.reviewed&&<span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400"><CircleCheck size={12}/>{t('已复核','Reviewed')}</span>}
                    {!state.reviewed&&!fileRow.metadata?.flags.length&&!fileRow.metadata?.incomplete&&<span>{t('待复核','Pending review')}</span>}
                  </span>}
                </span>
              </button>
              <button className="remove-private" disabled={busy} aria-label={t('移除文件 ','Remove file ')+fileRow.id}
                onClick={()=>{
                  if(state.edits || state.reviewed){select(fileRow.id);ask('remove')}
                  else remove(index)
                }}><X size={14}/></button>
            </div>
          })}
        </div>
        <div className="space-y-2 border-t px-3.5 py-3 text-xs leading-5">
          {item.state==='done' && <label className={'flex items-center gap-2 '+(row.eligible?'cursor-pointer':'text-muted-foreground')}>
            <input type="checkbox" disabled={busy||!row.eligible} checked={row.included} onChange={e=>change({skip:!e.target.checked})}/>
            {t('导出当前文件','Include this file')}
          </label>}
          {!cleanOnly&&<p className="text-muted-foreground">{t('没有遮罩的文件会跳过。可手动补框，或选择仅清理元数据。','Files without masks are skipped. Draw a mask or choose metadata only.')}</p>}
          {!!failed&&<p className="text-destructive">{t(failed+' 份检查失败，不会导出。',failed+' failed and will be skipped.')}</p>}
        </div>
      </aside>}
      <PrivacyPreview key={item.id+'-'+item.state} {...{row,change,cleanOnly,style,busy,rescan,toolbar,ready,preview}}
        onReady={setPreviewPage} progress={single&&progressBar} stopScan={()=>queue.stopScan(item.id)}
        enableManual={()=>{if(excluded.includes('manual'))toggleCategory('manual',true)}}
        hasNext={!!next} next={()=>next&&select(next.item.id)}/>
      <aside className="privacy-card privacy-controls">
        <h2 className="flex items-center gap-2"><ShieldCheck className="size-4 text-primary"/>{single?t('处理方式','Processing'):t('批量处理','Batch settings')}</h2>
        {single && review.skip && <div className="rounded-lg bg-muted p-2.5 text-xs">
          <p>{t('这份文件已从导出中排除。','This file is excluded from export.')}</p>
          <Button variant="link" size="xs" className="p-0" disabled={busy} onClick={()=>change({skip:false})}>
            {t('重新加入导出','Include this file')}
          </Button>
        </div>}
        <div className="privacy-modes">
          <button disabled={busy} aria-pressed={!cleanOnly} onClick={()=>setMode(false)}>{t('脱敏并清理','Redact & clean')}</button>
          <button disabled={busy} aria-pressed={cleanOnly} onClick={()=>setMode(true)}>{t('仅清理元数据','Metadata only')}</button>
        </div>
        {cleanOnly ? <div className="rounded-lg bg-amber-500/10 p-3 text-xs leading-5 text-amber-800 dark:text-amber-300">
          <EyeOff className="mb-2 size-5"/>{t('仅清理元数据，所有页面内容仍然可见。切回脱敏模式即可恢复遮罩。','No masks will be applied. All visible content remains. Switch back to restore your edits.')}
        </div> : <>
          <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
            <strong className="font-semibold">{single?t('敏感信息','Sensitive data'):t('整批遮罩','Masks in batch')}</strong>
            <span className="rounded-full bg-accent px-2 py-1 text-primary">{single?t('已标记 '+row.masks+' 处',row.masks+' marked'):t('共 '+marked+' 处',marked===1?'1 mask':marked+' masks')}</span>
          </div>
          <fieldset disabled={busy} className="privacy-categories">
            <legend className="sr-only">{t('选择需要保留的遮罩','Choose which masks to keep')}</legend>
            {(Object.keys(labels) as Category[]).map(kind=>{
              const count = single?row.counts[kind]:batch.reduce((n,r)=>n+r.counts[kind],0)
              return <label key={kind}>
                <input type="checkbox" aria-label={labels[kind]} checked={!excluded.includes(kind)}
                  onChange={e=>toggleCategory(kind,e.target.checked)}/>
                {labels[kind]}<span>{count}</span>
              </label>
            })}
          </fieldset>
          <div className="privacy-styles" role="group" aria-label={t('打码样式','Redaction style')}>
            {(Object.keys(styles) as Style[]).map(value=><button key={value} data-style={value}
              aria-pressed={value===style} disabled={busy} onClick={()=>{if(value!==style){setStyle(value);resetMarks()}}}>
              <span/>{styles[value]}
            </button>)}
          </div>
        </>}
        <PrivacyExport {...{rows,style,cleanOnly,ready,navigate}} setFormat={format=>change({format})}
          locked={busy||scanning} focus={select} onBusy={value=>{setBusy(value);onEdited(value)}}/>
      </aside>
    </div>
    <p className="flex items-start gap-1.5 text-xs leading-5 text-muted-foreground"><ChevronRight className="mt-0.5 size-4 shrink-0"/>
      {t('自动识别可能漏检。修改打码设置会重置复核标记。PDF 将转为图像，文字不可复制，请保留原件。','Check every page for missed details. Changing mask settings resets review marks. PDF copies lose selectable text. Keep the originals.')}
    </p>
    <Dialog open={!!prompt} onOpenChange={open=>{if(!open)ask(undefined)}}>
      <DialogContent>
        <DialogTitle className="text-base font-semibold">{prompt==='clear'?t('清空列表？','Clear the list?'):prompt==='remove'?t('移除文件？','Remove file?'):t('重新识别整份文件？','Run OCR on all pages?')}</DialogTitle>
        <DialogDescription className="break-words text-muted-foreground">{prompt==='rescan'?
          t('保留手动框选，重新生成自动遮罩，并清除该文件的复核标记。','Manual masks stay. Automatic masks and the review mark will reset.'):
          t('未导出的修改和检查结果将丢失，原件保持不变。','Unsaved edits and findings will be lost. The originals stay unchanged.')}</DialogDescription>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={()=>ask(undefined)}>{t('取消','Cancel')}</Button>
          <Button onClick={()=>{
            if(prompt==='clear') onReset()
            else if(prompt==='remove') remove(i)
            else retry(true)
            ask(undefined)
          }}>{t('确认','Confirm')}</Button>
        </div>
      </DialogContent>
    </Dialog>
  </section>
}
