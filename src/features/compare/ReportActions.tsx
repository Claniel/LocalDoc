import { useEffect, useRef, useState } from 'react'
import { Download, FileText, LoaderCircle, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { downloadBlob, outputStem } from '@/lib/files'
import { recordTask } from '@/lib/history'
import { getLocale, useI18n } from '@/lib/i18n'
import type { Focus } from './classify'
import type { Change } from './diff'
import type { DocumentText } from './extract'
import { reportText, type Pair } from './report'

type Props = {
  files: Pair<File>
  docs: Pair<DocumentText>
  changes: Change[]
  focus: Focus[][]
  ignore: boolean
  visual: boolean
  reviewed: ReadonlySet<number>
}

export function ReportActions({ files, docs, changes, focus, ignore, reviewed, visual }: Props) {
  const { locale, t } = useI18n()
  const [completed, setCompleted] = useState<number>()
  const job = useRef<AbortController | null>(null)
  const busy = completed !== undefined
  useEffect(() => () => { job.current?.abort() }, [locale, changes])

  async function save(pdf: boolean) {
    if (job.current) return
    const controller = new AbortController()
    const { signal } = controller
    job.current = controller
    if (pdf) setCompleted(0)
    try {
      const blob = pdf
        ? await (await import('./pdfReport')).buildPdfReport({
          files, docs, changes, focus, ignore, reviewed, signal,
          progress: count => { if (!signal.aborted) setCompleted(count) },
        })
        : new Blob(['\uFEFF', reportText(files,docs,changes,ignore,focus,reviewed)], {type:'text/plain;charset=utf-8'})
      if (signal.aborted || getLocale() !== locale) return
      downloadBlob(blob, outputStem(files[1].name) + t('-文字对比报告','-text-comparison') + (pdf ? '.pdf' : '.txt'))
      void recordTask({tool:'compare',names:files.map(f => f.name),inputBytes:files[0].size + files[1].size,outputBytes:blob.size})
    } catch {
      if (!signal.aborted) toast.error(pdf
        ? t('无法生成 PDF，请重试或导出 TXT。','Could not create PDF. Try again or export TXT.')
        : t('导出失败，请重试。','Export failed. Try again.'))
    } finally {
      job.current = null
      setCompleted(undefined)
    }
  }

  if (visual && !busy) return null
  return <div className="report-actions">
    <Button size="sm" variant="outline" disabled={busy} onClick={()=>void save(false)}>
      <FileText/>{t('导出 TXT','Export TXT')}
    </Button>
    <Button size="sm" disabled={busy} onClick={()=>void save(true)}>
      {busy ? <><LoaderCircle className="animate-spin"/><span role="status">{t('生成 PDF','Creating PDF')}{completed ? ' · '+completed : '…'}</span></>
        : <><Download/>{t('导出 PDF 报告','Export PDF report')}</>}
    </Button>
    {busy && <Button size="icon-sm" variant="outline" aria-label={t('取消导出','Cancel export')} onClick={()=>job.current?.abort()}><X/></Button>}
  </div>
}
