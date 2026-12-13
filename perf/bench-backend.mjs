// Backend timings on the paths a user waits on: cold start, importing a graph, and every
// request the app makes when a graph opens. Runs the backend as the desktop app does (a
// published exe, Production environment, its own SQLite file) and prints medians and ranges.
//
//   node perf/bench-backend.mjs --exe <path to graphnotelm.exe> --out <results.json>
//        [--db <dir>] [--sizes 300,2000] [--runs 15] [--starts 5] [--port 5099]
//
// Every request's status is checked; a non-2xx response fails the run, so a fast error can
// never pass as a fast request.
import { spawn } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { generateGraph } from './gen-graph.mjs'

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]])
  return acc
}, []))
const EXE = args.exe
const PORT = Number(args.port || 5099)
const DB_DIR = path.resolve(args.db || 'perf/.data/backend')
const SIZES = (args.sizes || '300,2000').split(',').map(Number)
const RUNS = Number(args.runs || 15)
const STARTS = Number(args.starts || 5)
const BASE = `http://localhost:${PORT}`
if (!EXE) { console.error('--exe is required'); process.exit(1) }

const now = () => Number(process.hrtime.bigint()) / 1e6
const median = xs => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] }
const stats = xs => ({ median: +median(xs).toFixed(2), min: +Math.min(...xs).toFixed(2), max: +Math.max(...xs).toFixed(2), runs: xs.length })

function startBackend() {
  const proc = spawn(EXE, ['--urls', BASE], {
    env: { ...process.env, ConnectionStrings__LocalDB: `Data Source=${path.join(DB_DIR, 'graphnotelm.db')}`, ASPNETCORE_ENVIRONMENT: 'Production', LocalPort: String(PORT) },
    stdio: 'ignore',
  })
  return proc
}

function canConnect() {
  return new Promise(resolve => {
    const s = net.connect(PORT, '127.0.0.1')
    s.once('connect', () => { s.destroy(); resolve(true) })
    s.once('error', () => resolve(false))
  })
}

async function waitListening(timeoutMs = 30000) {
  const t0 = now()
  while (now() - t0 < timeoutMs) {
    if (await canConnect()) return
    await new Promise(r => setTimeout(r, 5))
  }
  throw new Error('backend did not start')
}

let token = null
async function call(method, url, body) {
  const t0 = now()
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  const ms = now() - t0
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status} ${text.slice(0, 200)}`)
  const json = text ? JSON.parse(text) : null
  if (json && json.success === false) throw new Error(`${method} ${url} → ${json.error}`)
  return { ms, bytes: text.length, value: json?.value ?? json }
}

async function stop(proc) {
  proc.kill()
  await new Promise(r => proc.once('exit', r))
  // Wait for the port to free up before the next start.
  while (await canConnect()) await new Promise(r => setTimeout(r, 20))
}

async function main() {
  rmSync(DB_DIR, { recursive: true, force: true })
  mkdirSync(DB_DIR, { recursive: true })
  const results = { exe: EXE, sizes: SIZES, runs: RUNS, startup: {}, import: {}, requests: {} }

  // ── Data: one account, one graph per size ──
  let proc = startBackend()
  await waitListening()
  await call('POST', '/UserAuth/register', { username: 'perf', email: 'perf@bench.local', password: 'Perf!Bench12345' })
  token = (await call('POST', '/UserAuth/login', { email: 'perf@bench.local', password: 'Perf!Bench12345' })).value.accessToken
  const graphs = {}
  for (const size of SIZES) {
    const doc = generateGraph(size, size)
    const times = []
    // Import three times; the first copy is the one the request timings use.
    for (let i = 0; i < 3; i++) {
      const r = await call('POST', '/NoteGraph/create/import', doc)
      times.push(r.ms)
      if (i === 0) graphs[size] = { id: r.value.id, nodeIds: Object.keys(doc.nodes) }
    }
    results.import[size] = stats(times)
    console.log(`import ${size} notes: median ${results.import[size].median} ms`, times.map(t => t.toFixed(0)).join(' '))
  }
  await stop(proc)

  // ── Cold starts: spawn → accepting connections → first authenticated response ──
  const listening = [], firstList = []
  for (let i = 0; i < STARTS; i++) {
    const t0 = now()
    proc = startBackend()
    await waitListening()
    listening.push(now() - t0)
    await call('GET', '/NoteGraph/list')
    firstList.push(now() - t0)
    if (i < STARTS - 1) await stop(proc)
  }
  results.startup = { listening: stats(listening), firstGraphList: stats(firstList) }
  console.log('startup listening', results.startup.listening, 'first list', results.startup.firstGraphList)

  // ── Requests on opening a graph, interleaved across endpoints so drift hits all alike ──
  for (const size of SIZES) {
    const { id, nodeIds } = graphs[size]
    const target = nodeIds[nodeIds.length - 1]
    const endpoints = {
      'graph list': () => call('GET', '/NoteGraph/list'),
      'graph skeleton': () => call('GET', `/NoteGraph/id/${id}`),
      'pinned notes': () => call('GET', `/NoteGraph/id/${id}/nodes/pinned`),
      'review summary': () => call('GET', `/NoteGraph/id/${id}/review/summary?newLimit=10`),
      'layout': () => call('GET', `/NoteGraph/id/${id}/layout`),
      'open note': () => call('GET', `/NoteGraph/id/${id}/node/${nodeIds[Math.floor(nodeIds.length / 2)]}`),
      'save note': () => call('PATCH', `/NoteGraph/id/${id}/node/${nodeIds[1]}/content`, { title: 'edited', note: '<p>edited</p>' }),
      'all flashcards': () => call('GET', `/NoteGraph/id/${id}/flashcards`),
      'learning order': () => call('GET', `/NoteGraph/id/${id}/analysis/learningorder?targetNodeId=${target}&direction=Outgoing`),
      'bottlenecks': () => call('GET', `/NoteGraph/id/${id}/analysis/bottlenecks?direction=Outgoing&limit=10`),
    }
    const samples = Object.fromEntries(Object.keys(endpoints).map(k => [k, []]))
    const bytes = {}
    for (const fn of Object.values(endpoints)) await fn()   // warm up each once, not reported
    for (let run = 0; run < RUNS; run++) {
      for (const [name, fn] of Object.entries(endpoints)) {
        const r = await fn()
        samples[name].push(r.ms)
        bytes[name] = r.bytes
      }
    }
    results.requests[size] = Object.fromEntries(Object.entries(samples).map(([k, v]) => [k, { ...stats(v), bytes: bytes[k] }]))
    console.log(`\n${size} notes`)
    console.table(results.requests[size])
  }
  await stop(proc)

  if (args.out) {
    mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true })
    writeFileSync(args.out, JSON.stringify(results, null, 2))
    console.log('wrote', args.out)
  }
}

main().catch(err => { console.error(err); process.exit(1) })
