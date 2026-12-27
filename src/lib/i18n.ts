import { useSyncExternalStore } from 'react'

export type Locale = 'zh' | 'en'
const key = 'localdoc.locale'
const subscribers = new Set<() => void>()

function initialLocale(): Locale {
  // Non-browser callers (tests and workers) have no preference store.
  if (typeof document === 'undefined') return 'zh'
  try {
    const saved = localStorage.getItem(key)
    if (saved === 'zh' || saved === 'en') return saved
  } catch { /* Storage may be blocked on file URLs. */ }
  return /^zh(?:-|$)/i.test(navigator.language) ? 'zh' : 'en'
}

let current = initialLocale()
export const getLocale = () => current
export const t = (zh: string, en: string) => current === 'zh' ? zh : en

function syncLanguage() {
  if (typeof document === 'undefined') return
  document.documentElement.lang = t('zh-CN', 'en')
  const description = document.querySelector<HTMLMetaElement>('meta[name="description"]')
  if (description) description.content = t(
    'LocalDoc 免费开源离线工具箱。逐字对比多页合同，筛选金额、期限、百分比和否定词变化，导出 PDF 或 TXT 复核报告。支持水印、打码脱敏、合并拆分、图片与 PDF 互转、批量压缩和中英文 OCR。文件不上传。',
    'Compare multi-page contracts offline, filter key changes and export PDF or TXT review reports. Redact, watermark, merge, split, convert, batch compress and run OCR. No uploads.',
  )
}
syncLanguage()

export function setLocale(next: Locale) {
  if (typeof document !== 'undefined') {
    try { localStorage.setItem(key, next) } catch { /* Keep the in-memory preference. */ }
  }
  if (next === current) return
  current = next
  syncLanguage()
  subscribers.forEach(listener => listener())
}

function subscribe(listener: () => void) {
  subscribers.add(listener)
  return () => subscribers.delete(listener)
}

export function useI18n() {
  const locale = useSyncExternalStore(subscribe, getLocale)
  return { locale, setLocale, t }
}
