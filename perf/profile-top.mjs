// Ranks functions in a .cpuprofile (from bench-ui.cjs --profile) by self time, with the
// source location, so a hot spot maps straight to code. Also prints inclusive time for the
// same functions, since a function can be slow through what it calls.
//   node perf/profile-top.mjs <file.cpuprofile> [top=25] [dist dir with .js.map files]
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
const profile = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const top = Number(process.argv[3] || 25)
const dist = process.argv[4]
const { SourceMapConsumer } = createRequire(new URL('../graphnotelm-fe/package.json', import.meta.url))('source-map-js')
const maps = new Map()
function original(url, line, column) {
  if (!dist || !url.endsWith('.js')) return null
  const file = path.join(dist, 'assets', url.split('/').pop())
  if (!maps.has(file)) maps.set(file, existsSync(file + '.map') ? new SourceMapConsumer(JSON.parse(readFileSync(file + '.map', 'utf8'))) : null)
  const pos = maps.get(file)?.originalPositionFor({ line: line + 1, column })
  return pos?.source ? `${pos.source.split('/').slice(-2).join('/')}:${pos.line}` : null
}
const byId = new Map(profile.nodes.map(n => [n.id, n]))
const dt = new Map()
profile.samples.forEach((id, i) => dt.set(id, (dt.get(id) || 0) + (profile.timeDeltas[i] || 0) / 1000))
const key = n => {
  const f = n.callFrame
  return `${f.functionName || '(anonymous)'} ${original(f.url, f.lineNumber, f.columnNumber) ?? `${f.url.split('/').pop()}:${f.lineNumber + 1}:${f.columnNumber + 1}`}`
}
const self = new Map(), total = new Map()
const parent = new Map()
for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id)
for (const [id, ms] of dt) {
  const k = key(byId.get(id))
  self.set(k, (self.get(k) || 0) + ms)
  const seen = new Set()
  for (let cur = id; cur != null; cur = parent.get(cur)) {
    const kk = key(byId.get(cur))
    if (seen.has(kk)) continue
    seen.add(kk)
    total.set(kk, (total.get(kk) || 0) + ms)
  }
}
const all = [...dt.values()].reduce((a, b) => a + b, 0)
console.log(`total sampled ${all.toFixed(0)} ms`)
console.table([...self].sort((a, b) => b[1] - a[1]).slice(0, top).map(([k, ms]) => ({ fn: k.slice(0, 90), selfMs: +ms.toFixed(1), totalMs: +(total.get(k) || 0).toFixed(1) })))
