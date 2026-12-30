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
    'LocalDoc 免费开源离线 PDF 和图片工具箱。按大小压缩 PDF，按长边等比缩小图片，导出不含文件名的处理统计。支持合同逐字对比、批量脱敏、元数据清理、合并拆分、互转、水印和中英文 OCR。文件不上传。',
    'Free offline PDF and image tools. Compress PDFs to a size limit, resize images, compare contracts, redact in batches and run OCR. Export stats without filenames. No uploads.',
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
