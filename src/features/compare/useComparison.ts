import { useEffect, useState } from 'react'
import CompareWorker from '../../workers/compare.worker?worker'
import type { Source } from '@/features/redact/source'
import type { Change } from './diff'
import type { Focus } from './classify'
import { readDocument, type DocumentText } from './extract'
import type { Pair, Side } from './report'

type Progress = {side:Side;page:number;method:'ocr'|'text';percent:number}
type Reading = {docs:Pair<DocumentText>} | {progress:Progress} | {failed:true}
type Comparison = { changes: Change[]; focus: Focus[][] }

export function useComparison(sources:Pair<Source>){
  const [ignore,setIgnore]=useState(true)
  const [force,setForce]=useState(false)
  const [attempt,retry]=useState(0)
  const [paused,setPaused]=useState(false)
  const [reading,read]=useState<Reading>()
  const [result,setResult]=useState<{docs:Pair<DocumentText>;ignore:boolean;comparison?:Comparison}>()
  useEffect(()=>{
    if(paused)return
    const controller=new AbortController()
    const {signal}=controller
    async function load(){
      const single=(side:Side)=>readDocument(sources[side],force,signal,(page,method,percent)=>{
        if(!signal.aborted)read({progress:{side,page,method,percent:50*side+percent/2}})
      })
      const left=await single(0)
      signal.throwIfAborted()
      const right=await single(1)
      if(!signal.aborted)read({docs:[left,right]})
    }
    void load().catch(()=>{if(!signal.aborted)read({failed:true})})
    return ()=>controller.abort()
  },[sources,force,paused,attempt])
  const docs=reading&&'docs' in reading?reading.docs:undefined
  useEffect(()=>{
    if(!docs || paused) return
    let worker:Worker|undefined
    let live=true
    const failed=()=>{ if(live)setResult({docs,ignore});worker?.terminate() }
    try {
      worker=new CompareWorker()
      worker.onmessage=({data}:MessageEvent<Comparison>)=>{
        if(live)setResult({docs,ignore,comparison:data})
        worker?.terminate()
      }
      worker.onerror=failed
      worker.onmessageerror=failed
      worker.postMessage({left:docs[0].text,right:docs[1].text,ignore})
    } catch { failed() }
    return ()=>{live=false;worker?.terminate()}
  },[docs,ignore,paused,attempt])
  const current=result&&result.docs===docs&&result.ignore===ignore?result:undefined
  function restart(useOcr:boolean){
    setResult(undefined)
    read(undefined)
    setForce(useOcr)
    setPaused(false)
    retry(prev=>prev+1)
  }
  return {
    docs,ignore,setIgnore,force,paused,restart,
    comparison:current?.comparison,progress:reading&&'progress' in reading?reading.progress:undefined,
    failed:(reading&&'failed' in reading) || (current&&!current.comparison),
    cancel(){setPaused(true);read(undefined);setResult(undefined)},
  }
}
