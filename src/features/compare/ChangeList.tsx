import { useEffect, useRef } from 'react'
import {
  Banknote, CalendarDays, Check, CheckCircle2, ChevronLeft, ChevronRight,
  Circle, FileSearch, Layers3, ListFilter, Percent, ShieldAlert, Text,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { t } from '@/lib/i18n'
import { focusLabel, type Focus } from './classify'
import type { Change } from './diff'
import type { DocumentText } from './extract'
import { context, kind, labels, pageLabel, sides, sideTitle, span, visibleSpace, type Pair, type Side } from './report'
import { categories, type ReviewList } from './reviewState'

const icons = { all: Layers3, amount: Banknote, date: CalendarDays, percent: Percent, negation: ShieldAlert, other: Text }

export function Highlights({ list }: { list: ReviewList }) {
  return <div className="focus-strip" role="group" aria-label={t('按重点筛选','Filter by highlight')}>
    {categories.map(category => {
      const Icon = icons[category]
      const label = category === 'all' ? t('全部差异','All changes') : category === 'other' ? t('其他','Other') : focusLabel(category)
      const active = list.filters.category === category
      const count = list.counts[category]
      return <button key={category} data-focus={category} aria-pressed={active}
        disabled={!count && !active}
        onClick={() => category === 'all' ? list.clear() : list.filter({ category: active ? 'all' : category })}>
        <span><Icon size={16}/></span>
        <span>{label}</span><strong>{count}</strong>
      </button>
    })}
  </div>
}

function Fragment({ doc, side, change, selected }: {doc:DocumentText; side:Side; change:Change; selected:boolean}) {
  const [start,end] = span(change,side)
  if (start === end) return null
  const { before, value, after } = context(doc.text,start,end)
  const changed = !selected && value.length > 280 ? value.slice(0,180) + ' … ' + value.slice(-80) : value
  return <span className="change-line" data-side={side}>
    <b aria-label={sideTitle(side)}>{side === 0 ? '−' : '+'}</b>
    <span>{before}<mark>{changed.trim() ? changed : visibleSpace(changed)}</mark>{after}</span>
  </span>
}

const pageSize = 50
export function ChangeList({ docs, changes, focus, list }: {
  docs: Pair<DocumentText>; changes: Change[]; focus: Focus[][]; list: ReviewList
}) {
  const rail = useRef<HTMLDivElement>(null)
  const { ids, filters, filter, select, cursor, reviewed } = list
  const current = ids[cursor]
  const start = Math.floor(Math.max(0, cursor) / pageSize) * pageSize
  const total = changes.length, pending = total - reviewed.size
  useEffect(() => {
    const box = rail.current
    const active = box?.querySelector<HTMLElement>('[aria-current=true]')
    if (!box || !active) return
    const row = active.parentElement!
    if (row.offsetTop < box.scrollTop || row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight) {
      box.scrollTop = Math.max(row.offsetTop - 6, 0)
    }
  }, [current, start, ids])
  if (!total) return <div className="no-changes">
    <FileSearch size={28} className="text-muted-foreground"/>
    <strong>{docs.some(d => !d.text.trim()) ? t('未提取到可比文字','No comparable text extracted') : t('未发现文字差异','No text differences found')}</strong>
    <p>{t('这只代表已提取的文字。请切换到画面差异，复核签章、图片和版面。','This only covers extracted text. Check visual changes for signatures, images and layout.')}</p>
  </div>

  return <>
    <div className="change-header">
      <strong aria-live="polite">{t(ids.length+' 处差异', ids.length + (ids.length === 1 ? ' change' : ' changes'))}</strong>
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon-sm" aria-label={t('上一处','Previous change')} disabled={cursor <= 0} onClick={() => select(ids[cursor-1])}><ChevronLeft/></Button>
        <span className="text-xs tabular-nums">{cursor+1} / {ids.length}</span>
        <Button variant="ghost" size="icon-sm" aria-label={t('下一处','Next change')} disabled={cursor >= ids.length-1} onClick={() => select(ids[cursor+1])}><ChevronRight/></Button>
      </div>
    </div>
    <div className="change-filters">
      <select aria-label={t('差异类型','Change type')} value={filters.type} onChange={e=>filter({type:e.target.value as typeof filters.type})}>
        <option value="all">{t('全部类型','All types')}</option>
        {(['add','remove','edit'] as const).map(key=><option key={key} value={key}>{labels()[key]}</option>)}
      </select>
      <select aria-label={t('复核状态','Review status')} value={filters.status} onChange={e=>filter({status:e.target.value as typeof filters.status})}>
        <option value="all">{t('全部状态','All statuses')}</option>
        <option value="pending">{t('待复核','Pending')}</option>
        <option value="reviewed">{t('已复核','Reviewed')}</option>
      </select>
    </div>
    {!ids.length ? <div className="no-changes" role="status">
      {pending === 0 && filters.status === 'pending' ? <CheckCircle2 className="text-emerald-600"/> : <ListFilter className="text-muted-foreground"/>}
      <span>{!pending && filters.status === 'pending' ? t('已完成全部复核','All changes reviewed') : t('没有符合筛选条件的差异','No changes match your filters')}</span>
      <Button variant="outline" size="sm" onClick={list.clear}>{t('清除筛选','Clear filters')}</Button>
    </div> : <div className="change-list" ref={rail}>
      {start > 0 && <Button variant="ghost" size="sm" onClick={() => select(ids[start-1])}>{t('上一组','Previous group')}</Button>}
      {ids.slice(start, start + pageSize).map(id=>{
        const change = changes[id]
        const a = pageLabel(docs[0],change.a,change.endA), b = pageLabel(docs[1],change.b,change.endB)
        const done = reviewed.has(id)
        const action = done ? t('取消复核','Mark as pending') : t('标记为已复核','Mark as reviewed')
        return <div key={id} className="change-row" data-reviewed={done}>
          <button className="change-item" aria-current={list.selected === change} onClick={() => select(id)}>
            <span className="change-caption"><b data-kind={kind(change)}>{labels()[kind(change)]}</b>
              {focus[id].map(tag => <span key={tag} data-focus={tag}>{focusLabel(tag)}</span>)}
              <span>{a === b ? t('第 '+a+' 页','Page '+a) : t('原稿 '+a+' → 修订稿 '+b, 'Original '+a+' → Revision '+b)}</span>
            </span>
            {sides.map(side=><Fragment key={side} doc={docs[side]} selected={id === current} {...{side,change}}/>)}
          </button>
          <button className="mark-reviewed" aria-label={action + ' · ' + (id+1)} title={action}
            aria-pressed={done} onClick={() => list.toggle(id)}>
            {done ? <Check size={15} strokeWidth={3}/> : <Circle size={17}/>}
          </button>
        </div>
      })}
      {start+pageSize < ids.length && <Button variant="ghost" size="sm" onClick={() => select(ids[start+pageSize])}>{t('下一组','Next group')}</Button>}
    </div>}
    <div className="review-progress">
      <div role="status">
        <span>{t('已复核 ','Reviewed ')}<b>{reviewed.size} / {total}</b></span>
        {pending ? <button aria-pressed={filters.status === 'pending'}
          onClick={() => filters.status === 'pending' ? filter({status:'all'}) : filter({status:'pending', type:'all', category:'all'})}>
          {t('待复核 '+pending, pending+' pending')}
        </button> : <span className="flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 size={14}/>{t('全部已复核','All reviewed')}
        </span>}
      </div>
      <progress aria-label={t('复核进度','Review progress')} value={reviewed.size} max={total}/>
    </div>
  </>
}
