// Keeping the graph view's arrangement between visits: where notes sit, and where the view
// was looking. Positions are saved on the server (per graph, per layout spacing); the view
// itself is a per-device preference, so it stays in localStorage.

export const LAYOUT_NATURAL = 'natural'
export const LAYOUT_COMPACT = 'compact'

/** The saved arrangement that applies: one for each spacing, compact or natural. */
export const layoutKey = compactMode => (compactMode ? LAYOUT_COMPACT : LAYOUT_NATURAL)

/** The server's { layouts: { name: [{ nodeId, x, y }] } } as { name: Map(nodeId → { x, y }) }. */
export function layoutsFromResponse(response) {
  const maps = { [LAYOUT_NATURAL]: new Map(), [LAYOUT_COMPACT]: new Map() }
  for (const [name, positions] of Object.entries(response?.layouts || {})) {
    if (!maps[name]) continue
    for (const p of positions || []) {
      if (Number.isFinite(p.x) && Number.isFinite(p.y)) maps[name].set(p.nodeId, { x: p.x, y: p.y })
    }
  }
  return maps
}

/** Positions to send, rounded to a tenth of a unit: more precision isn't visible. */
export function positionsToSave(entries) {
  const round = v => Math.round(v * 10) / 10
  const out = []
  for (const [nodeId, p] of entries) {
    if (Number.isFinite(p?.x) && Number.isFinite(p?.y)) out.push({ nodeId, x: round(p.x), y: round(p.y) })
  }
  return out
}

/**
 * Gives every node without a position (x == null) a starting spot, so a note added since
 * the last visit appears beside what it links to instead of flying in from a corner:
 * around the middle of its placed neighbours, or, with none, in a row under everything
 * already placed. Several new notes around the same neighbours fan out around them.
 * Returns how many nodes were placed.
 */
export function placeNewNodes(nodes, links, spacing) {
  const byId = new Map(nodes.map(n => [n.id, n]))
  const placed = n => n.x != null && n.y != null
  const pending = nodes.filter(n => !placed(n))
  if (pending.length === 0) return 0

  const neighbours = new Map(nodes.map(n => [n.id, []]))
  for (const l of links) {
    const s = l.source?.id ?? l.source, t = l.target?.id ?? l.target
    neighbours.get(s)?.push(t)
    neighbours.get(t)?.push(s)
  }

  const anchored = []
  const loose = []
  for (const n of pending) {
    const near = neighbours.get(n.id).map(id => byId.get(id)).filter(m => m && placed(m))
    if (near.length) anchored.push([n, near])
    else loose.push(n)
  }

  // New notes around the same spot fan out at different angles rather than stacking.
  const fan = new Map()
  for (const [n, near] of anchored) {
    const cx = near.reduce((s, m) => s + m.x, 0) / near.length
    const cy = near.reduce((s, m) => s + m.y, 0) / near.length
    const key = `${Math.round(cx)},${Math.round(cy)}`
    const i = fan.get(key) ?? 0
    fan.set(key, i + 1)
    const angle = Math.PI / 2 + i * 2.39996   // golden angle: even spread however many
    const r = spacing * 0.6 * (1 + Math.floor(i / 6) * 0.5)
    n.x = cx + r * Math.cos(angle)
    n.y = cy + r * Math.sin(angle)
  }

  const fixed = nodes.filter(placed)
  if (loose.length) {
    const xs = fixed.map(n => n.x), ys = fixed.map(n => n.y)
    const left = xs.length ? Math.min(...xs) : 0
    const bottom = ys.length ? Math.max(...ys) : 0
    loose.forEach((n, i) => {
      n.x = left + (i % 8) * spacing * 0.8
      n.y = bottom + spacing * (1 + Math.floor(i / 8) * 0.8)
    })
  }
  return pending.length
}

// ── The view: what it's centred on and how far it's zoomed ───────────────────
// Stored as the graph point at the middle of the canvas plus the zoom, so it comes back
// centred on the same notes whatever size the window is now.

const VIEW_PREFIX = 'graphnotelm:graphView:'

export function viewFromTransform(t, width, height) {
  return { cx: (width / 2 - t.x) / t.k, cy: (height / 2 - t.y) / t.k, k: t.k }
}

export function transformFromView(view, width, height) {
  return { x: width / 2 - view.cx * view.k, y: height / 2 - view.cy * view.k, k: view.k }
}

export function loadView(graphId, key) {
  try {
    const v = JSON.parse(localStorage.getItem(`${VIEW_PREFIX}${graphId}:${key}`))
    return v && [v.cx, v.cy, v.k].every(Number.isFinite) && v.k > 0 ? v : null
  } catch {
    return null
  }
}

export function saveView(graphId, key, view) {
  try {
    localStorage.setItem(`${VIEW_PREFIX}${graphId}:${key}`, JSON.stringify(view))
  } catch { /* storage unavailable: the view just won't be remembered */ }
}

export function forgetView(graphId, key) {
  try { localStorage.removeItem(`${VIEW_PREFIX}${graphId}:${key}`) } catch { /* ignore */ }
}
