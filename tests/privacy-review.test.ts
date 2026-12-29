import { expect, it } from 'vitest'
import type { Mask } from '@/features/redact/detection'
import type { PrivacyItem } from '@/features/privacy/queue'
import { editMask, privacyReport, reviewFiles } from '@/features/privacy/review'

const phone:Mask = {kind:'phone',x:0,y:0,w:120,h:16}
const email:Mask = {...phone,kind:'email',y:80}
const manual:Mask = {...phone,kind:'manual',y:150}
const item:PrivacyItem = {
  id:7,file:new File(['PRIVATE NOTES'],'PRIVATE NAME.pdf'),forceOcr:false,state:'done',
  metadata:{flags:['author'],incomplete:true},count:2,pages:[[phone,email],[{...phone}]],
}
const policy = {excluded:[],cleanOnly:false}

it('keeps equal masks on different pages independent and counts disabled and removed hits once',()=>{
  const edits=editMask(undefined,{type:'remove',index:0,mask:phone})
  const [row]=reviewFiles([item],{7:{edits}},{...policy,excluded:['phone']})
  expect(row.detected).toBe(3)
  expect(row.omitted.phone).toBe(2)
  expect(row.pages).toEqual([[email],[]])
  expect(row.unmarked).toBe(1)
  const [enabled]=reviewFiles([item],{7:{edits}},policy)
  expect(enabled.pages).toEqual([[email],[phone]])
  const [restored]=reviewFiles([item],{7:{edits:editMask(edits,'undo')}},policy)
  expect(restored.pages).toEqual(item.pages)
})

it('undo restores a removed hand-drawn region on its page, even across metadata-only reviews',()=>{
  const added=editMask(undefined,{type:'add',index:1,mask:manual})
  const removed=editMask(added,{type:'remove',index:1,mask:manual})
  const reviews={7:{edits:editMask(removed,'undo')}}
  const [clean]=reviewFiles([item],reviews,{...policy,cleanOnly:true})
  expect(clean.pages).toEqual([[],[]])
  expect(clean.included).toBe(true)
  const [restored]=reviewFiles([item],reviews,policy)
  expect(restored.pages).toEqual([[phone,email],[phone,manual]])
  expect(restored.counts.manual).toBe(1)
  expect(item.pages[1]).toHaveLength(1)
})

it('excludes skipped, failed and unfinished files from metadata cleanup and reports no values',()=>{
  const rows=reviewFiles([item,{...item,id:8,state:'failed',error:'protected'},{...item,id:9,state:'scanning'}],
    {7:{skip:true}},{...policy,cleanOnly:true})
  expect(rows.every(row=>!row.included)).toBe(true)
  const report=privacyReport(rows)
  expect(report).toContain('文件 007 · 跳过')
  expect(report).toContain('部分元数据无法检查')
  expect(report).toContain('密码保护')
  expect(report).toContain('尚未检查完成')
  expect(report).not.toContain('PRIVATE')
})
