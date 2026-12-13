// UI timings in the real app (Electron's Chromium, the desktop build), on a running backend:
// opening a notegraph, opening its graph view until the layout settles, then hovering,
// zooming and panning with real input events. Frame times come from requestAnimationFrame,
// main-thread blocking from the Long Tasks API.
//
//   electron perf/bench-ui.cjs --dist=<built frontend> --api=http://localhost:5099
//     --token=<jwt> --graph=<graph id> --nodes=<note count> [--runs=5] [--mode=first|reopen]
//     [--profile=<file.cpuprofile>] [--out=<results.json>] [--log=<file>]
//
// --mode first clears the saved layout and view before each run (a graph's first open);
// reopen keeps them (every later open). --profile records one extra, unreported run.
const { app, BrowserWindow } = require('electron')
const fs = require('fs')
const path = require('path')

// Options come as --key=value: Chromium reads a bare argument such as a URL as a page to open,
// and Electron then fails to start.
const args = Object.fromEntries(process.argv
  .filter(a => a.startsWith('--') && a.includes('='))
  .map(a => [a.slice(2, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]))
const RUNS = Number(args.runs || 5)
const MODE = args.mode || 'reopen'
const N = Number(args.nodes)
const INDEX = path.join(args.dist, 'index.html')

// electron.exe is a GUI program on Windows, so its stdout doesn't reach the terminal: --log
// copies everything it prints to a file.
if (args.log) {
  fs.writeFileSync(args.log, '')
  for (const level of ['log', 'error', 'warn']) {
    const original = console[level]
    console[level] = (...xs) => { fs.appendFileSync(args.log, xs.map(x => (x instanceof Error ? x.stack : typeof x === 'string' ? x : JSON.stringify(x))).join(' ') + '\n'); original(...xs) }
  }
}

// Each run opens and closes its own window; don't quit in between.
app.on('window-all-closed', () => {})
app.commandLine.appendSwitch('disable-renderer-backgrounding')
app.commandLine.appendSwitch('disable-background-timer-throttling')

const sleep = ms => new Promise(r => setTimeout(r, ms))

// Runs in the page: waits for the graph page, opens the graph view and waits for its layout to
// stop moving, recording frames and long tasks throughout.
const PAGE_SCRIPT = n => `(async () => {
  window.__long = []
  new PerformanceObserver(l => window.__long.push(...l.getEntries().map(e => [e.startTime, e.duration])))
    .observe({ type: 'longtask', buffered: true })
  window.__waitFor = (pred, timeout = 120000) => new Promise((resolve, reject) => {
    const t0 = performance.now()
    ;(function tick() {
      let v; try { v = pred() } catch { v = false }
      if (v) return resolve(performance.now())
      if (performance.now() - t0 > timeout) return reject(new Error('timed out waiting at ' + location.hash))
      requestAnimationFrame(tick)
    })()
  })
  const pageReady = await window.__waitFor(() => Number(document.querySelector('.sidebar-count')?.textContent) === ${n})
  await new Promise(r => setTimeout(r, 300))   // let the page's own follow-up work finish
  return { pageReady }
})()`

const OPEN_SCRIPT = n => `(async () => {
  const N = ${n}
  const waitFor = window.__waitFor

  const frames = []
  let recording = true
  ;(function f(t) { frames.push(t); if (recording) requestAnimationFrame(f) })(performance.now())

  const t0 = performance.now()
  document.querySelector('button[title="Graph view"]').click()
  const nodesShown = await waitFor(() => document.querySelectorAll('.graph-node').length === N)
  const firstPaint = await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
  // Settled: a sample of nodes hasn't moved for 800 ms.
  const sample = () => Array.from(document.querySelectorAll('.graph-node')).filter((_, i) => i % 25 === 0)
    .map(el => el.getAttribute('transform')).join('|')
  let last = sample(), lastChange = performance.now()
  await waitFor(() => {
    const s = sample()
    if (s !== last) { last = s; lastChange = performance.now() }
    return performance.now() - lastChange > 800
  })
  recording = false
  const settled = lastChange
  const intervals = frames.slice(1).map((t, i) => t - frames[i]).filter((_, i) => frames[i + 1] <= settled + 50)
  const long = window.__long.filter(([s]) => s >= t0 && s <= settled + 50)
  return {
    openToNodes: nodesShown - t0,
    openToSettled: settled - t0,
    openMaxFrame: Math.max(...intervals),
    openFramesOver50: intervals.filter(x => x > 50).length,
    openLongTaskMs: long.reduce((s, [, d]) => s + d, 0),
    openLongestTask: Math.max(0, ...long.map(([, d]) => d)),
  }
})()`

const INTERACT_START = `(() => {
  window.__frames = []
  window.__recording = true
  window.__t0 = performance.now()
  ;(function f(t) { window.__frames.push(t); if (window.__recording) requestAnimationFrame(f) })(performance.now())
  const svg = document.querySelector('svg.graph-svg') || document.querySelector('.graph-overlay svg')
  const r = svg.getBoundingClientRect()
  const nodes = Array.from(document.querySelectorAll('.graph-node')).map(el => el.getBoundingClientRect())
    .filter(b => b.left > r.left + 20 && b.right < r.right - 20 && b.top > r.top + 20 && b.bottom < r.bottom - 20)
    .slice(0, 20).map(b => [Math.round(b.left + b.width / 2), Math.round(b.top + b.height / 2)])
  return { svg: [r.left, r.top, r.width, r.height], nodes }
})()`

const INTERACT_STOP = `(() => {
  window.__recording = false
  const f = window.__frames
  const iv = f.slice(1).map((t, i) => t - f[i]).sort((a, b) => a - b)
  const long = window.__long.filter(([s]) => s >= window.__t0)
  return {
    interactFrames: iv.length,
    interactP50: iv[Math.floor(iv.length * 0.5)],
    interactP95: iv[Math.floor(iv.length * 0.95)],
    interactMaxFrame: iv[iv.length - 1],
    interactFramesOver50: iv.filter(x => x > 50).length,
    interactLongTaskMs: long.reduce((s, [, d]) => s + d, 0),
  }
})()`

// --shot=<prefix> saves what the first run looks like, settled and mid-hover, to check a
// rendering change by eye as well as by number.
let shotTaken = false
async function shot(wc, name) {
  if (!args.shot || shotTaken) return
  require('fs').writeFileSync(`${args.shot}-${name}.png`, (await wc.capturePage()).toPNG())
}

async function interact(wc, layout, mark) {
  const [sx, sy, sw, sh] = layout.svg
  for (const [i, [x, y]] of layout.nodes.entries()) {  // hover across notes
    wc.sendInputEvent({ type: 'mouseMove', x, y })
    await sleep(150)
    if (i === 0) await shot(wc, 'hover')
  }
  await mark('hover')
  const cx = Math.round(sx + sw / 2), cy = Math.round(sy + sh / 2)
  for (let i = 0; i < 24; i++) {                      // zoom in, then out
    wc.sendInputEvent({ type: 'mouseWheel', x: cx, y: cy, deltaX: 0, deltaY: i < 12 ? 120 : -120, canScroll: true })
    await sleep(16)
  }
  await sleep(300)   // the zoom's settle step runs 250 ms after the last wheel event
  await mark('zoom')
  const px = Math.round(sx + 30), py = Math.round(sy + sh - 30)  // pan from an edge
  wc.sendInputEvent({ type: 'mouseMove', x: px, y: py })
  wc.sendInputEvent({ type: 'mouseDown', x: px, y: py, button: 'left', clickCount: 1 })
  for (let i = 1; i <= 40; i++) {
    wc.sendInputEvent({ type: 'mouseMove', x: px + i * 8, y: py - i * 4, button: 'left' })
    await sleep(16)
  }
  wc.sendInputEvent({ type: 'mouseUp', x: px + 320, y: py - 160, button: 'left', clickCount: 1 })
  await sleep(300)
  await mark('pan')
}

async function resetSavedLayout(wc) {
  await fetch(`${args.api}/NoteGraph/id/${args.graph}/layout/natural`, { method: 'DELETE', headers: { Authorization: `Bearer ${args.token}` } })
  await wc.executeJavaScript(`Object.keys(localStorage).filter(k => k.startsWith('graphnotelm:graphView:')).forEach(k => localStorage.removeItem(k))`)
}

async function oneRun(profileFile) {
  // Shown without taking focus, so a run doesn't pull you out of what you're doing; input goes
  // straight to the page with sendInputEvent, which needs no focus.
  const win = new BrowserWindow({ width: 1600, height: 1000, show: false, webPreferences: { backgroundThrottling: false } })
  win.showInactive()
  const wc = win.webContents
  if (MODE === 'first') {
    await win.loadFile(INDEX, { hash: '/' }).catch(() => {})
    await resetSavedLayout(wc)
  }
  // The app's router rewrites the hash while the page loads, which Electron reports as a failed
  // load; the page itself is fine, and OPEN_SCRIPT waits for it.
  await win.loadFile(INDEX, { hash: `/notegraph/${args.graph}` }).catch(() => {})
  // Attached once the page has loaded: a navigation detaches the debugger. Chromium's own
  // counters split each phase's main-thread time into script, style, layout and the rest
  // (mostly paint), so every number comes with what limited it.
  const dbg = wc.debugger
  dbg.attach('1.3')
  await dbg.sendCommand('Performance.enable')
  const metrics = async () => Object.fromEntries((await dbg.sendCommand('Performance.getMetrics')).metrics.map(m => [m.name, m.value]))
  const phase = (prefix, a, b) => {
    const d = k => (b[k] - a[k]) * 1000
    const task = d('TaskDuration'), script = d('ScriptDuration'), style = d('RecalcStyleDuration'), layoutMs = d('LayoutDuration')
    return { [prefix + 'TaskMs']: task, [prefix + 'ScriptMs']: script, [prefix + 'StyleMs']: style, [prefix + 'LayoutMs']: layoutMs, [prefix + 'OtherMs']: task - script - style - layoutMs }
  }
  if (profileFile) {
    await dbg.sendCommand('Profiler.enable')
    await dbg.sendCommand('Profiler.setSamplingInterval', { interval: 200 })
    await dbg.sendCommand('Profiler.start')
  }
  const page = await wc.executeJavaScript(PAGE_SCRIPT(N))
  const m0 = await metrics()
  const open = await wc.executeJavaScript(OPEN_SCRIPT(N))
  const m1 = await metrics()
  await shot(wc, 'settled')
  const layout = await wc.executeJavaScript(INTERACT_START)
  // Main-thread time per gesture: hovering, zooming, panning.
  const gestures = {}
  let mark0 = await metrics()
  await interact(wc, layout, async name => {
    const m = await metrics()
    gestures[name + 'TaskMs'] = (m.TaskDuration - mark0.TaskDuration) * 1000
    mark0 = m
  })
  const inter = await wc.executeJavaScript(INTERACT_STOP)
  const m2 = await metrics()
  shotTaken = true
  if (profileFile) {
    const { profile } = await dbg.sendCommand('Profiler.stop')
    fs.writeFileSync(profileFile, JSON.stringify(profile))
  }
  dbg.detach()
  // Let the layout save land before the next run reads it.
  await sleep(1500)
  win.destroy()
  return { ...page, ...open, ...phase('open', m0, m1), ...inter, ...phase('interact', m1, m2), ...gestures, hoveredNodes: layout.nodes.length }
}

async function main() {
  // Sign in once: the token lives in the shared localStorage.
  const setup = new BrowserWindow({ show: false })
  await setup.loadFile(INDEX, { hash: '/' }).catch(() => {})
  await setup.webContents.executeJavaScript(`localStorage.setItem('token', ${JSON.stringify(args.token)})`)
  setup.destroy()

  if (MODE === 'reopen') await oneRun()   // make sure a saved layout exists; not reported
  const runs = []
  for (let i = 0; i < RUNS; i++) {
    const r = await oneRun()
    runs.push(r)
    console.log(JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Math.round(v * 10) / 10]))))
  }
  if (args.profile) await oneRun(args.profile)

  const keys = Object.keys(runs[0])
  const summary = Object.fromEntries(keys.map(k => {
    const xs = runs.map(r => r[k]).sort((a, b) => a - b)
    return [k, { median: +xs[Math.floor(xs.length / 2)].toFixed(1), min: +xs[0].toFixed(1), max: +xs[xs.length - 1].toFixed(1) }]
  }))
  console.log(JSON.stringify({ mode: MODE, nodes: N, runs: RUNS, summary }, null, 1))
  if (args.out) fs.writeFileSync(args.out, JSON.stringify({ mode: MODE, nodes: N, runs, summary }, null, 2))
  app.quit()
}

app.whenReady().then(main).catch(err => { console.error(err); app.exit(1) })
