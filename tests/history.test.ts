import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { historyCsv, readTasks, recordTask, removeTask, setPreference, summarize } from '../src/lib/history'
import { formatBytes } from '../src/lib/files'

const store = new Map<string,string>()
vi.stubGlobal('window',new EventTarget())
vi.stubGlobal('localStorage',{
  getItem: (key:string)=>store.get(key) ?? null,
  setItem: (key:string,value:string)=>store.set(key,value),
})
vi.mock('sonner',()=>({toast:{success:vi.fn(),warning:vi.fn(),error:vi.fn()}}))
const example = { tool: 'images' as const, names:['一.jpg','二.png'], inputBytes:2000, outputBytes:800 }
describe('IndexedDB metadata only',()=>{
  beforeEach(async()=>{store.clear();await removeTask()})
  it('only saves metadata and orders by key',async()=>{
    const supplied = {...example,blob:new Blob(['private'])}
    await recordTask(supplied)
    await recordTask({...example,names:['三.webp'],outputBytes:3000})
    const entries=await readTasks()
    expect(entries[0].names).toEqual(['三.webp'])
    expect(entries[1]).not.toHaveProperty('blob')
    expect(summarize(entries)).toEqual({count:3,saved:1200})
    await removeTask(entries[1].id)
    expect(summarize(await readTasks())).toEqual({count:1,saved:0})
  })
  it('supports opting out and deleting all records',async()=>{
    await recordTask(example)
    setPreference('history','off')
    await recordTask(example)
    expect(await readTasks()).toHaveLength(1)
    await removeTask()
    expect(await readTasks()).toEqual([])
  })
  it('honors a session opt-out if saving the preference fails',async()=>{
    const write = vi.spyOn(localStorage,'setItem').mockImplementationOnce(()=>{throw new Error('blocked')})
    try {
      setPreference('history','off')
      await recordTask(example)
      expect(await readTasks()).toHaveLength(0)
    } finally {
      write.mockRestore()
      setPreference('history','on')
    }
  })
  it('counts OCR exports without claiming that extracting text is compression',()=>{
    expect(summarize([{ ...example, tool: 'ocr', names:['scan.pdf'], created:1, id:1 }])).toEqual({count:1,saved:0})
  })
  it('counts both compared files but excludes report size from compression savings',()=>{
    expect(summarize([{...example,tool:'compare',created:1,id:1}])).toEqual({count:2,saved:0})
  })
  it('formats actual saved bytes',()=>{
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(48.5*1024*1024)).toBe('48.5 MB')
  })
})

it('exports one anonymous CSV row per entry in the given order', () => {
  const created = Date.UTC(2026, 11, 30, 7, 5, 9)
  const extra = {query: '私密搜索', path: '/home/alice'}
  expect(historyCsv([
    {...example, ...extra, names: ['=HYPERLINK("x").png', 'a,b.jpg'], created, id: 2},
    {...example, tool: 'ocr', names: ['scan.pdf'], created: created - 86_400_000, id: 1},
    {...example, names: ['larger.png'], outputBytes: 3000, created: 0, id: 3},
  ])).toBe([
    'time_utc,tool,files,input_bytes,output_bytes,saved_bytes',
    '2026-12-30 07:05:09,images,2,2000,800,1200',
    '2026-12-29 07:05:09,ocr,1,2000,800,0',
    '1970-01-01 00:00:00,images,1,2000,3000,0',
    '',
  ].join('\r\n'))
  expect(historyCsv([])).toBe('time_utc,tool,files,input_bytes,output_bytes,saved_bytes\r\n')
})

it('promotes a rounded size only when it reaches the next unit', () => {
  expect(formatBytes(1048575)).toBe('1 MB')
  expect(formatBytes(1048000)).toBe('1023.4 KB')
  expect(formatBytes(1048575, 4)).toBe('1023.999 KB')
  expect(formatBytes(1024 ** 3 - 1)).toBe('1 GB')
  expect(formatBytes(1024 ** 5)).toBe('1024 TB')
})
