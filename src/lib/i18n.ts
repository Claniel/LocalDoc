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
    'LocalDoc 免费开源离线工具箱。为 PDF 和图片智能打码，自动切换单份预览与批量复核，保留已有编辑。支持元数据清理、合同逐字对比、合并拆分、互转、压缩、水印和中英文 OCR。文件不上传。',
    'Redact a single PDF or image, then add more files without losing your edits. Remove metadata, compare contracts, merge, split, convert, compress, watermark and run OCR offline. No uploads.',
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
