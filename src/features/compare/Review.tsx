import { useEffect, useState } from 'react'
import { Images, LoaderCircle, ScanText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import type { Source } from '@/features/redact/source'
import { t } from '@/lib/i18n'
import { ChangeList, Highlights } from './ChangeList'
import type { Focus } from './classify'
import type { Change } from './diff'
import type { DocumentText } from './extract'
import { Panes } from './Panes'
import { sideTitle, type Pair, type Side } from './report'
import { ReportActions } from './ReportActions'
import { useReviewState } from './reviewState'
import { useComparison } from './useComparison'
import { VisualReview } from './VisualReview'

function Notes({docs}:{docs:Pair<DocumentText>}){
  const all=docs.flatMap(doc=>doc.pages)
  const empty=all.filter(p=>p.start===p.end).length
  const ocr=all.filter(p=>p.method==='ocr').length
  const mixed=all.some(p=>p.mixed)
  return <div className="review-notes">
    {docs[0].pages.length!==docs[1].pages.length&&<p>{t('页数不同，请核对新增或删除的页面。','Page counts differ. Check added or deleted pages.')}</p>}
    {!!empty&&<p>{t('有 '+empty+' 页未读到文字，请用画面差异复核。',empty+' page(s) had no readable text. Check visual differences.')}</p>}
    {!!ocr&&<p>{t(ocr+' 页使用了本地 OCR，可能存在漏字或误识。请核对原件。',ocr+' page(s) used local OCR. Check the originals for missed or misread text.')}</p>}
    {mixed&&<p>{t('检测到图文混排，文字层可能不完整。可勾选「整份 OCR」复核。','Mixed content detected. Try OCR on all pages to review text inside images.')}</p>}
  </div>
}

function Reading({ scan, sources }: {scan: ReturnType<typeof useComparison>; sources: Pair<Source>}) {
  const { progress } = scan
  return <div className="no-changes" role="status">
    {scan.failed || scan.paused ? <>
      <p>{scan.paused ? t('已停止文字对比','Text comparison stopped') : t('文字对比失败。可重试或切换到画面差异。','Text comparison failed. Retry or check visual changes.')}</p>
      <Button variant="outline" size="sm" onClick={() => scan.restart(scan.force)}>{t('重新对比','Retry comparison')}</Button>
    </> : <>
      <LoaderCircle className="animate-spin text-primary"/>
      <span>{progress ? sideTitle(progress.side) + ' · ' + (progress.method==='ocr' ? 'OCR' : t('读取文字','Reading text')) + ' · ' + progress.page + ' / ' + sources[progress.side].count : t('正在对比文字…','Comparing text…')}</span>
      <progress max="100" className="h-1.5 max-w-full accent-primary" value={progress?.percent}/>
      <Button variant="outline" size="sm" onClick={scan.cancel}>{t('停止','Stop')}</Button>
    </>}
  </div>
}

const empty = { changes: [] as Change[], focus: [] as Focus[][] }
type Setting = 'ignore' | 'force'

export function Review({sources,files,onEdited}:{sources:Pair<Source>;files:Pair<File>;onEdited:(value:boolean)=>void}) {
  const scan = useComparison(sources)
  const { comparison, docs } = scan
  const { changes, focus } = comparison ?? empty
  const [visual, setVisual] = useState(false)
  const [visualPages, setVisualPages] = useState<Pair<number>>()
  const [confirm, setConfirm] = useState<Setting>()
  const list = useReviewState(changes, focus, docs)
  useEffect(()=>onEdited(list.reviewed.size > 0),[list.reviewed.size,onEdited])
  const pages = visual && visualPages ? visualPages : list.pages
  function setPage(side: Side, value: number) {
    const next: Pair<number> = side === 0 ? [value,pages[1]] : [pages[0],value]
    if (visual) setVisualPages(next)
    else list.browse(next)
  }
  function configure(setting: Setting, accepted = false) {
    if (!accepted && list.reviewed.size) {
      setConfirm(setting)
      return
    }
    setConfirm(undefined)
    if (setting === 'ignore') scan.setIgnore(!scan.ignore)
    else scan.restart(!scan.force)
  }

  return <div className="review">
    <div className="compare-toolbar">
      <div className="compare-toggle" role="group" aria-label={t('对比方式','Comparison mode')}>
        <button aria-pressed={!visual} onClick={() => setVisual(false)}><ScanText size={16}/>{t('文字差异','Text changes')}</button>
        <button aria-pressed={visual} onClick={() => {
          if (!visual) setVisualPages(list.pages)
          setVisual(true)
        }}><Images size={16}/>{t('画面差异','Visual changes')}</button>
      </div>
      {!visual && <>
        <label><input type="checkbox" checked={scan.ignore} onChange={() => configure('ignore')}/>{t('忽略空白','Ignore whitespace')}</label>
        <label><input type="checkbox" checked={scan.force} onChange={() => configure('force')}/>{t('整份 OCR','OCR all pages')}</label>
      </>}
      {comparison && docs && <ReportActions {...{files,docs,changes,focus,visual}} reviewed={list.reviewed} ignore={scan.ignore}/>}
      {visual && !comparison && !scan.failed && !scan.paused && <Button size="sm" variant="outline" onClick={scan.cancel}>{t('停止文字识别','Stop reading text')}</Button>}
    </div>
    {!visual && changes.length > 0 && <Highlights list={list}/>}
    <div className="review-grid" data-visual={visual}>
      <Panes {...{sources,docs,pages,setPage,visual}} changes={list.visible} selected={list.selected} jump={list.jump}/>
      <VisualReview sources={sources} active={visual} pages={pages} select={setVisualPages}/>
      {!visual && <section className="review-rail" aria-label={t('文字差异列表','List of text changes')}>
        {comparison && docs ? <ChangeList {...{docs,changes,focus,list}}/> : <Reading scan={scan} sources={sources}/>}
      </section>}
    </div>
    {!visual && docs && comparison && <>
      <Notes docs={docs}/>
      <p className="review-disclosure">{t(
        '重点标签按规则匹配，可能有遗漏。复核进度仅在本次对比中保留。报告包含全部文字差异和原文片段，请妥善保管。',
        'Rule-based labels can miss changes. Review marks last for this comparison only. Reports include all text changes and original excerpts. Store them carefully.',
      )}</p>
    </>}
    <Dialog open={!!confirm} onOpenChange={open=>{ if (!open) setConfirm(undefined) }}>
      <DialogContent>
        <DialogTitle>{t('重新对比文字？','Compare the text again?')}</DialogTitle>
        <DialogDescription className="text-muted-foreground">{t(
          '更改识别设置会清空当前的复核标记。如需保留，请先导出报告。',
          'Changing this setting clears your review marks. Export a report first to keep a copy.',
        )}</DialogDescription>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={()=>setConfirm(undefined)}>{t('取消','Cancel')}</Button>
          <Button onClick={()=>confirm && configure(confirm,true)}>{t('重新对比','Compare again')}</Button>
        </div>
      </DialogContent>
    </Dialog>
  </div>
}
