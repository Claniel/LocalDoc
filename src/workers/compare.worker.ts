import { diffText } from '../features/compare/diff'
import { classifyChanges } from '../features/compare/classify'

self.onmessage = ({data}:MessageEvent<{left:string;right:string;ignore:boolean}>)=>{
  const changes = diffText(data.left, data.right, data.ignore)
  const focus = classifyChanges(data.left, data.right, changes)
  self.postMessage({ changes, focus })
}
