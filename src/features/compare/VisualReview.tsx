import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ChevronLeft, ChevronRight, CircleCheck, LoaderCircle, Pause, Play, RefreshCw, ScanEye } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Source } from '@/features/redact/source'
import { useI18n } from '@/lib/i18n'
import type { Pair } from './report'
import { findingPages, scanVisualPages, type VisualFinding, type VisualScan } from './visualScan'
import './visualReview.css'

type Props = {
  sources: Pair<Source>
  active: boolean
  pages: Pair<number>
  select: (pages: Pair<number>) => void
}

const initial: VisualScan = { checked: 0, failed: 0, findings: [] }
const groupSize = 50

function Finding({ item, current, select }: {
  item: VisualFinding
  current: boolean
  select: Props['select']
}) {
  const { t } = useI18n()
  const page = t('第 ' + (item.index + 1) + ' 页', 'Page ' + (item.index + 1))
  const label = item.kind === 'original' ? t('仅原稿', 'Original only')
    : item.kind === 'revision' ? t('仅修订稿', 'Revision only')
    : item.kind === 'failed' ? t('无法对比', 'Could not compare')
    : item.kind === 'changed' && item.resized ? t('宽高比不同', 'Aspect ratio changed') : t('画面变化', 'Visual change')
  const percent = item.kind === 'changed' && item.ratio > 0
    ? (item.ratio < .0001 ? '<0.01%' : (item.ratio * 100).toFixed(2) + '%') : ''
  return <button className="visual-finding" data-kind={item.kind} aria-current={current}
    aria-label={[page, label, percent].filter(Boolean).join(' · ')} onClick={() => select(findingPages(item))}>
    <span className="visual-dot"/>
    <span className="min-w-0">
      <strong className="block text-[13px] font-semibold">{page}</strong>
      <span className="text-xs text-muted-foreground">{label}</span>
    </span>
    {percent && <span className="ml-auto text-xs font-medium tabular-nums text-pink-700 dark:text-pink-300">{percent}</span>}
    {item.kind === 'failed' && <AlertTriangle size={15} className="ml-auto text-amber-600 dark:text-amber-400"/>}
  </button>
}

export function VisualReview({ sources, active, pages, select }: Props) {
  const { t } = useI18n()
  const [scan, setScan] = useState(initial)
  const resume = useRef(initial)
  const [paused, setPaused] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [group, setGroup] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const total = Math.max(sources[0].count, sources[1].count)
  const { checked, failed, findings } = scan
  const done = checked === total
  const changed = findings.length - failed

  function reset() {
    resume.current = initial
    setScan(initial)
    setPaused(false)
    setGroup(0)
  }
  useEffect(reset, [sources])
  useEffect(() => {
    if (!active || paused) return
    const controller = new AbortController()
    const { signal } = controller
    void scanVisualPages(sources, signal, resume.current, result => {
      resume.current = result
      setScan(result)
    }).catch(() => {
      if (!signal.aborted) setPaused(true)
    })
    return () => controller.abort()
  }, [sources, active, paused, attempt])

  const selected = findings.findIndex(item => {
    const [a, b] = findingPages(item)
    return a === pages[0] && b === pages[1]
  })
  useEffect(() => {
    if (selected >= 0) setGroup(Math.floor(selected / groupSize))
  }, [selected])
  useEffect(() => {
    const box = list.current
    const current = box?.querySelector<HTMLElement>('[aria-current=true]')
    if (!box || !active) return
    if (!current) box.scrollTop = 0
    else if (current.offsetTop < box.scrollTop || current.offsetTop + current.offsetHeight > box.scrollTop + box.clientHeight) {
      box.scrollTop = current.offsetTop
    }
  }, [group, selected, active])

  const start = group * groupSize
  const groups = Math.ceil(findings.length / groupSize)
  const toggle = done ? t('重新检查', 'Recheck') : paused ? t('继续检查', 'Resume') : t('停止检查', 'Stop scan')
  const Action = done ? RefreshCw : paused ? Play : Pause
  return <section className="review-rail visual-rail" hidden={!active} aria-label={t('整份画面对比', 'All-page visual comparison')}>
    <header className="change-header">
      <strong className="flex items-center gap-1.5">
        <ScanEye size={16} className="text-primary"/>
        {t('画面差异页', 'Visual differences')}
        <span className="rounded-md bg-accent px-1.5 text-xs text-primary tabular-nums">{changed}</span>
      </strong>
      <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={() => {
        if (!done) return setPaused(!paused)
        reset()
        setAttempt(value => value + 1)
      }}><Action className="size-3.5"/>{toggle}</Button>
    </header>
    <div className="visual-summary">
      <div className="flex flex-wrap items-center justify-between gap-1 tabular-nums">
        <span>{t('已检查 ' + checked + ' / ' + total + ' 页', 'Checked ' + checked + ' / ' + total + ' pages')}</span>
        <span role="status" className="font-medium text-foreground">
          {done ? t('已完成', 'Complete') : paused ? t('已停止', 'Stopped') : t('检查中', 'Scanning')}
        </span>
      </div>
      <progress aria-label={t('画面检查进度', 'Visual scan progress')} value={checked} max={total}/>
      <p>{t('按相同页码对比。若中途增删了页面，请分别翻页核对。',
        'Pages are paired by number. If pages moved, turn each side separately to match them.')}</p>
      {failed > 0 && <p className="mt-1 text-amber-700 dark:text-amber-400">{t(
        failed + ' 页无法对比，请重新检查或查看原件。',
        failed + ' page(s) could not be compared. Retry or review the originals.')}</p>}
    </div>
    {findings.length ? <div className="visual-findings" ref={list}>
      {findings.slice(start, start + groupSize).map((item, i) =>
        <Finding key={item.index} item={item} current={start + i === selected} select={select}/>)}
    </div> : <div className="visual-empty">
      {done ? <CircleCheck size={25}/> : paused ? <Pause size={21}/> : <LoaderCircle size={22} className="animate-spin"/>}
      {done ? t('未发现画面差异', 'No visual differences detected')
        : paused ? t('已保留检查进度', 'Scan progress saved for this session')
          : t('正在逐页对比画面…', 'Comparing pages…')}
    </div>}
    {groups > 1 && <div className="flex items-center justify-center gap-3 border-t p-1 text-xs tabular-nums">
      <Button variant="ghost" size="icon-sm" aria-label={t('上一组差异页', 'Previous group of pages')}
        disabled={!group} onClick={() => setGroup(group - 1)}><ChevronLeft/></Button>
      {group + 1} / {groups}
      <Button variant="ghost" size="icon-sm" aria-label={t('下一组差异页', 'Next group of pages')}
        disabled={group + 1 === groups} onClick={() => setGroup(group + 1)}><ChevronRight/></Button>
    </div>}
  </section>
}
