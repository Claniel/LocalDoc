import { readFileSync, writeFileSync } from 'node:fs'

// Input is the array of pages produced by gh api --paginate --slurp.
const pages = JSON.parse(readFileSync(process.argv[2], 'utf8'))
if (!Array.isArray(pages) || !pages.every(Array.isArray)) throw new Error('Expected contributor pages')
const accounts = new Map()
for (const { type, id, login } of pages.flat()) {
  if (type !== 'User') continue
  if (!Number.isSafeInteger(id) || id <= 0 || typeof login !== 'string' || !/^[a-z0-9_-]+$/i.test(login)) {
    throw new Error('Invalid GitHub contributor')
  }
  accounts.set(id, login)
}
if (!accounts.size) throw new Error('Refusing to clear the contributor list')

// Sort by account ID so a change in commit counts never shuffles the gallery.
const portraits = [...accounts].sort(([a],[b]) => a-b).map(([id,login]) =>
  `  <a href="https://github.com/${login}"><img src="https://avatars.githubusercontent.com/u/${id}?s=96" width="48" height="48" alt="@${login}" title="@${login}" /></a>`)
const readme = readFileSync('README.md','utf8')
const start = '<!-- contributors:start -->'
const end = '<!-- contributors:end -->'
const before = readme.split(start)
const after = readme.split(end)
if (before.length !== 2 || after.length !== 2 || !before[1].includes(end)) {
  throw new Error('Expected a single contributor section in README.md')
}
const section = [start, '<p>', ...portraits, '</p>', end].join('\n')
const updated = before[0] + section + after[1]
if (updated !== readme) writeFileSync('README.md', updated)
