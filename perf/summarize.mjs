// Prints result files from bench-ui.cjs side by side: median [min–max] per metric.
//   node perf/summarize.mjs <label>=<results.json> ...
import { readFileSync } from 'node:fs'
const sides = process.argv.slice(2).map(a => { const [label, file] = a.split('='); return [label, JSON.parse(readFileSync(file, 'utf8'))] })
const metrics = Object.keys(sides[0][1].summary)
const rows = metrics.map(m => Object.fromEntries([['metric', m], ...sides.map(([label, d]) => {
  const s = d.summary[m]
  return [label, s ? `${s.median} [${s.min}–${s.max}]` : '-']
})]))
console.log(sides.map(([l, d]) => `${l}: ${d.nodes} notes, ${d.mode}, ${Array.isArray(d.runs) ? d.runs.length : d.runs} runs`).join(' | '))
console.table(rows)
