import { memo, useMemo } from 'react'

// A decorative mini-graph for a notegraph card. It is drawn from the graph's id, so a
// graph keeps the same picture and hue every time, which makes cards easy to tell apart.

function hashString(str) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function mulberry32(seed) {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Exported for the card, which tints its accents with the same hue.
export function graphHue(id) {
  return hashString(String(id || '')) % 360
}

function buildScene(id) {
  const rand = mulberry32(hashString(String(id || 'graph')))
  const count = 6 + Math.floor(rand() * 4)
  const nodes = []
  for (let i = 0; i < count; i++) {
    // Spread nodes around loose rings so they rarely overlap.
    const angle = (i / count) * Math.PI * 2 + rand() * 0.9
    const radius = i === 0 ? 0 : 22 + rand() * 30
    nodes.push({
      x: 100 + Math.cos(angle) * radius * 1.6,
      y: 56 + Math.sin(angle) * radius * 0.8,
      r: i === 0 ? 7 : 3 + rand() * 3,
    })
  }
  const edges = []
  for (let i = 1; i < count; i++) {
    const target = rand() < 0.55 ? 0 : Math.floor(rand() * i)
    edges.push([i, target])
    if (rand() < 0.25 && i > 2) edges.push([i, Math.floor(rand() * i)])
  }
  return { nodes, edges }
}

const GraphThumbnail = memo(function GraphThumbnail({ id, muted = false }) {
  const { nodes, edges } = useMemo(() => buildScene(id), [id])
  const hue = graphHue(id)
  const stroke = muted ? 'oklch(0.55 0.01 60)' : `oklch(0.72 0.11 ${hue})`
  const fill = muted ? 'oklch(0.60 0.01 60)' : `oklch(0.80 0.12 ${hue})`
  return (
    <svg className="graph-thumb" viewBox="0 0 200 112" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      {edges.map(([a, b], i) => (
        <line key={i} x1={nodes[a].x} y1={nodes[a].y} x2={nodes[b].x} y2={nodes[b].y}
          stroke={stroke} strokeOpacity="0.45" strokeWidth="1.2" />
      ))}
      {nodes.map((n, i) => (
        <circle key={i} cx={n.x} cy={n.y} r={n.r} fill={fill} fillOpacity={i === 0 ? 0.95 : 0.7} />
      ))}
    </svg>
  )
})

export default GraphThumbnail
