import { categoryLabels, type Category, type Mask } from '@/features/redact/detection'
import type { Output } from '@/features/redact/raster'
import { t } from '@/lib/i18n'
import { metadataLabel } from './metadata'
import type { PrivacyItem } from './queue'

type Step = { index: number; mask: Mask; type: 'add' | 'remove' }
export type Edits = {
  manual: Map<Mask, number>
  removed: Set<Mask>
  steps: Step[]
}
export type FileReview = {
  edits?: Edits
  page?: number
  format?: Output
  zoom?: number | 'page'
  drawing?: boolean
  reviewed?: boolean
  skip?: boolean
}
export type Reviews = Record<number, FileReview>
export type Policy = { excluded: Category[]; cleanOnly: boolean }

export function editMask(prev: Edits | undefined, change: Step | 'undo'): Edits {
  const manual = new Map(prev?.manual)
  const removed = new Set(prev?.removed)
  const undo = change === 'undo'
  const step = undo ? prev?.steps.at(-1) : change
  if (step) {
    const add = undo ? step.type === 'remove' : step.type === 'add'
    if (step.mask.kind === 'manual') {
      if (add) manual.set(step.mask, step.index)
      else manual.delete(step.mask)
    } else if (add) removed.delete(step.mask)
    else removed.add(step.mask)
  }
  const history = prev?.steps ?? []
  return { manual, removed, steps: undo ? history.slice(0,-1) : [...history.slice(-99), change] }
}

export function reviewFiles(items: PrivacyItem[], reviews: Reviews, policy: Policy) {
  return items.map(item => {
    const review = reviews[item.id] ?? {}
    const edits = review.edits
    const counts: Record<Category,number> = { phone:0, identity:0, email:0, card:0, money:0, manual:0 }
    const omitted = { ...counts }
    let detected = 0, masks = 0
    const pages = item.pages.map(list => list.filter(mask => {
      detected++
      if (edits?.removed.has(mask)) {
        omitted[mask.kind]++
        return false
      }
      counts[mask.kind]++
      if (policy.cleanOnly || policy.excluded.includes(mask.kind)) {
        omitted[mask.kind]++
        return false
      }
      masks++
      return true
    }))
    edits?.manual.forEach((page,mask) => {
      if (!pages[page]) return
      counts.manual++
      if (!policy.cleanOnly && !policy.excluded.includes('manual')) {
        pages[page].push(mask)
        masks++
      } else if (!policy.cleanOnly) omitted.manual++
    })
    const eligible = item.state === 'done' && (policy.cleanOnly || masks > 0)
    const included = eligible && !review.skip
    const unmarked = pages.filter(list => list.length === 0).length
    return { item, review, counts, omitted, detected, pages, masks, eligible, included, unmarked }
  })
}

export type Row = ReturnType<typeof reviewFiles>[number]

export function failureReason(error: PrivacyItem['error']) {
  if (error === 'protected') return t('PDF 受密码保护，请先解密。','Unlock the PDF before checking it.')
  if (error === 'incomplete') return t('检查未完成，请重试。','Scan incomplete. Please retry.')
  return t('无法读取文件，请检查文件格式。','Could not open the file. Check its format.')
}

// File numbers follow the queue. The report deliberately contains no filenames,
// OCR text, field values, object URLs or document excerpts.
export function privacyReport(rows: Row[], cleanOnly=false) {
  const labels = categoryLabels(t)
  const lines = ['LocalDoc · ' + t('隐私检查报告','Privacy check report'),
    t('按队列编号，仅列出检查结果和当前遮罩。请对照原件复核。','Queue order. Findings and current masks only. Check the originals for missed details.')]
  for (const row of rows) {
    const { item, review, masks, pages } = row
    const currentOnly = rows.length===1 && (review.format==='pdf-current' || review.format==='png')
    const current = review.page??0
    const included = row.included && (!currentOnly || cleanOnly || !!pages[current]?.length)
    lines.push('', t('文件 ','File ') + String(item.id).padStart(3, '0') +
      (included ? t(' · 计划导出',' · Included') : t(' · 跳过',' · Skipped')))
    if (item.state !== 'done') {
      lines.push(item.state === 'failed' ? failureReason(item.error) : t('尚未检查完成','Not yet checked'))
      continue
    }
    if (included && currentOnly) lines.push(t('仅导出第 '+(current+1)+' 页，以下检查结果覆盖全部页面。','Export page '+(current+1)+' only. Findings below cover the whole file.'))
    if (included && cleanOnly) lines.push(t('仅清理元数据，页面内容可见。','Metadata only. Page contents remain visible.'))
    lines.push(item.count + t(' 页',item.count===1?' page':' pages') + ' · ' + (review.reviewed ? t('已复核','Reviewed') : t('待复核','Pending')),
      t('自动检出 ','Detected ') + row.detected + t(' 处 · 当前遮罩 ',' · Current masks ') + masks,
      t('元数据及附加项 · ','Metadata and extras · ') + (item.metadata?.flags.map(metadataLabel).join(' / ') || t('未检出','None detected')))
    if (item.partial) lines.push(t('自动扫描未完成，请逐页手动复核','Automatic scan incomplete. Review every page manually.'))
    if (item.metadata?.incomplete) lines.push(t('部分元数据无法检查','Some metadata could not be checked'))
    for (const [i, hits] of item.pages.entries()) {
      const counts = new Map<Category,number>()
      hits.forEach(({kind})=>counts.set(kind,(counts.get(kind) ?? 0)+1))
      lines.push(t('第 '+(i+1)+' 页','Page '+(i+1)) + ' · ' +
        ([...counts].map(([kind,n]) => labels[kind]+' × '+n).join(' / ') || (item.partial ? t('扫描未完成，需复核','Scan incomplete, review manually') : t('未检出','None detected'))) +
        t(' · 遮罩 ',' · Masks ') + pages[i].length)
    }
  }
  return lines.join('\r\n')
}
