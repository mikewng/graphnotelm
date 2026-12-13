// Starts the backend on the benchmark database (filled by bench-backend.mjs), signs in, and runs
// bench-ui.cjs in Electron on the "Perf graph <size>" notegraph.
//
//   node perf/run-ui.mjs --exe <graphnotelm.exe> --db <dir> --dist <built frontend>
//        --size 2000 --mode first|reopen [--runs 5] [--profile <file>] [--out <file>]
import { spawn, spawnSync } from 'node:child_process'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const args = {}
process.argv.slice(2).forEach((a, i, all) => { if (a.startsWith('--')) args[a.slice(2)] = all[i + 1] })
const PORT = Number(args.port || 5099)
const BASE = `http://localhost:${PORT}`
const ELECTRON = path.join(here, '../graphnotelm-fe/desktop-executable/node_modules/electron/dist/electron.exe')

const canConnect = () => new Promise(resolve => {
  const s = net.connect(PORT, '127.0.0.1')
  s.once('connect', () => { s.destroy(); resolve(true) })
  s.once('error', () => resolve(false))
})

const backend = spawn(args.exe, [], {
  env: { ...process.env, ConnectionStrings__LocalDB: `Data Source=${path.resolve(args.db, 'graphnotelm.db')}`, ASPNETCORE_ENVIRONMENT: 'Production', LocalPort: String(PORT) },
  stdio: 'ignore',
})
try {
  while (!(await canConnect())) await new Promise(r => setTimeout(r, 20))
  const login = await (await fetch(`${BASE}/UserAuth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'perf@bench.local', password: 'Perf!Bench12345' }),
  })).json()
  const token = login.accessToken
  const list = await (await fetch(`${BASE}/NoteGraph/list`, { headers: { Authorization: `Bearer ${token}` } })).json()
  const graph = list.value.graphList.find(g => g.name === `Perf graph ${args.size}`)
  if (!graph) throw new Error(`no graph named "Perf graph ${args.size}"`)

  const ui = { dist: args.dist, api: BASE, token, graph: graph.id, nodes: args.size, runs: args.runs || '5', mode: args.mode || 'reopen', profile: args.profile, out: args.out, log: args.log, shot: args.shot }
  const uiArgs = Object.entries(ui).filter(([, v]) => v).map(([k, v]) => `--${k}=${v}`)
  if (args.debug) console.log(JSON.stringify([ELECTRON, path.join(here, 'bench-ui.cjs'), ...uiArgs]))
  const r = spawnSync(ELECTRON, [path.join(here, 'bench-ui.cjs'), ...uiArgs], { stdio: 'inherit' })
  if (r.status !== 0) {
    console.error(`electron exited with ${r.status ?? r.signal}`, r.error?.message ?? '')
    process.exitCode = 1
  }
} finally {
  backend.kill()
}
