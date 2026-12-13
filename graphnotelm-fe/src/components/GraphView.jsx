import { useEffect, useMemo, useRef, useState, forwardRef, useImperativeHandle } from 'react'
import * as d3 from 'd3'
import GraphViewContextMenu from './GraphViewToolBar'
import { edgeKey } from '../utils/studyPath'
import { displayConfidence } from '../utils/review'
import { computeStressSeed, settleUntangledInFrames, forceComponentCenter, componentRadius, packCircles } from '../utils/graphLayout'
import {
  forgetView, layoutKey, layoutsFromResponse, loadView, placeNewNodes, positionsToSave, saveView,
  transformFromView, viewFromTransform,
} from '../utils/graphPersist'
import { layoutApi } from '../api'

const NODE_R = 8
const NODE_R_MAX = 26
const NODE_R_GROWTH = 3      // px added per √(edges beyond NODE_R_FREE_EDGES)
const NODE_R_FREE_EDGES = 2  // nodes with this many edges or fewer keep the base size
const LINK_DISTANCE = 130
const RADIAL_RING_SPACING = 150
const COMPACT_R = 5
const COMPACT_R_MAX = 14
const COMPACT_R_GROWTH = 1.8
const COMPACT_LINK_DISTANCE = 80
// Labels are drawn at a constant on-screen size (see --gk in the CSS) and the
// ones that would overlap are hidden, most-connected notes winning.
const LABEL_FONT = '500 12px Inter, system-ui, sans-serif'
const LABEL_MAX_CHARS = 26
const LABEL_GAP = 5            // graph px between a node and its label
const CONFIDENCE_MIN_R = 11    // smaller nodes are too small to show their confidence number
const MAX_EDGE_LABELS = 8      // hovering a busier note names its relationships in the info card instead
const LEGEND_OPEN_KEY = 'graphnotelm:graphLegendOpen'
// Shift+arrow on a focused note moves it this way (times the step).
const NUDGE = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
const DENSE_EDGE_COUNT = 250   // above this, edges rest fainter so the graph doesn't turn to mush

// A halo ring behind a node: the selection ring, or the keyboard focus ring.
function addRing(nodeEl, className) {
  const sel = d3.select(nodeEl)
  if (!sel.select(`.${className}`).empty()) return
  sel.insert('circle', ':first-child')
    .attr('class', className)
    .attr('r', d => d._r + 5)
}

function labelText(title) {
  const t = title || '(untitled)'
  return t.length > LABEL_MAX_CHARS ? t.slice(0, LABEL_MAX_CHARS - 1) + '…' : t
}

function confidenceText(d) {
  if (d._r < CONFIDENCE_MIN_R) return ''
  const rate = displayConfidence(d)
  return (rate != null && rate > 0) ? Math.round(rate * 10) / 10 : ''
}

// Label widths, measured once per distinct text with a canvas (no layout reflow).
const labelWidthCache = new Map()
let measureCtx = null
// Starting positions for a graph too large for the stress seed: each connected component as
// its own phyllotaxis spiral around 0,0 (the caller moves each onto its packed centre).
function spiralSeed(nodes, componentOf, spacing) {
  const golden = 2.399963229728653
  const indexIn = new Map()
  return nodes.map(n => {
    const c = componentOf(n)
    const i = indexIn.get(c) ?? 0
    indexIn.set(c, i + 1)
    const r = spacing * 0.5 * Math.sqrt(i + 1)
    return { x: Math.cos(i * golden) * r, y: Math.sin(i * golden) * r }
  })
}

function measureLabel(text) {
  let w = labelWidthCache.get(text)
  if (w != null) return w
  measureCtx ??= document.createElement('canvas').getContext('2d')
  measureCtx.font = LABEL_FONT
  w = measureCtx.measureText(text).width
  if (labelWidthCache.size > 5000) labelWidthCache.clear()
  labelWidthCache.set(text, w)
  return w
}
// Default layout forces. With clusters no longer squeezed toward a point (see
// forceComponentCenter), stiffer links and a gentler push keep edges near the
// link distance. The push scales with the link distance squared, so changing a
// link distance rescales the layout without changing its shape. The other view
// styles keep the original -700 / -130 and 0.3.
const DEFAULT_LINK_STRENGTH = 0.8
const DEFAULT_CHARGE_PER_PX2 = 0.0036          // -210 at 240px
const COMPACT_DEFAULT_CHARGE_PER_PX2 = 0.0049  // -40 at 90px
// How long nodes take to glide from the first-drawn layout to the untangled one.
const GLIDE_MS = 450

// Three stops joined by a winding route — used by the Study Path toggles.
export function StudyPathIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ width: 13, height: 13, flexShrink: 0 }}>
      <circle cx="3.5" cy="3.5" r="1.75" /><circle cx="12.5" cy="8" r="1.75" /><circle cx="3.5" cy="12.5" r="1.75" />
      <path d="M5.25 3.5H9a2.25 2.25 0 010 4.5H5.5a2.25 2.25 0 000 4.5" />
    </svg>
  )
}

// nodes: [{id, title, relationships: [{targetNodeId, relationshipId}], tags: [tagId]}]
// tagDefs: {[tagId]: {name, color}}
// relDefs: {[relId]: {name, color}}
const GraphView = forwardRef(function GraphView({
  graphId,
  nodes, tagDefs, relDefs = {}, selectedNodeId,
  onClose, onSelectNode, onSelectNodeSplit, showChat, onToggleChat,
  showStudyPath, onToggleStudyPath, studyHighlight = null,
  tagsList: tagsListProp, relTypesList, foldersList = [],
  onEditAddRelationship, onEditAddTag, onEditDeleteNode, onEditDeleteEdge, onEditQuickEdit, onCreateNote,
  onEditChangeRelType,
  renderSplitPanel,
  pinnedNodeIds = new Set(),
  onHighlightNode,
}, ref) {
  const svgRef = useRef(null)
  const [tagFilter, setTagFilter] = useState(new Set())
  const [layoutMode, setLayoutMode] = useState(null) // null | 'hierarchical' | 'pinnedTop' | 'radial' | 'tagClusters'
  const [egoView, setEgoView] = useState(false)
  const [egoHops, setEgoHops] = useState(1)
  const [searchQuery, setSearchQuery] = useState('')
  const [tagDropdownOpen, setTagDropdownOpen] = useState(false)
  const [legendOpen, setLegendOpen] = useState(() => localStorage.getItem(LEGEND_OPEN_KEY) !== 'false')
  const [compactMode, setCompactMode] = useState(false)
  const [searchMatchCount, setSearchMatchCount] = useState(0)
  const tagDropdownRef = useRef(null)
  const fitViewRef = useRef(null)                          // animates the zoom to fit the whole graph
  const selectedIdRef = useRef(selectedNodeId)             // read by hover handlers bound at rebuild time
  selectedIdRef.current = selectedNodeId

  function toggleLegend() {
    setLegendOpen(v => {
      localStorage.setItem(LEGEND_OPEN_KEY, String(!v))
      return !v
    })
  }

  // ── Context menu + pending relationship ───────────────────────────────────
  const [contextMenu, setContextMenu] = useState(null)   // { x, y, nodeId }
  const [pendingRel, setPendingRel] = useState(null)      // { sourceNodeId, relTypeId }
  const pendingRelRef = useRef(null)
  const contextMenuRef = useRef(null)
  const nodePositionsRef = useRef({})                     // persists node positions across reloads
  const zoomTransformRef = useRef(null)                    // persists pan/zoom across re-renders
  const zoomBehaviorRef = useRef(null)                     // the current d3.zoom, for resizes
  const layoutSizeRef = useRef(null)                       // canvas size graph space is laid out in

  useImperativeHandle(ref, () => ({
    // A note created at the cursor stays there. As only a starting point, the layout would pull
    // it away (a note with no links yet is its own cluster, sent to its own spot); in the saved
    // arrangement it's held where it was placed, like a note the user moved.
    seedPosition: (nodeId, x, y) => {
      nodePositionsRef.current[nodeId] = { x, y }
      queueLayoutSave(layoutKey(compactMode), [{ id: nodeId, x, y }])
    },
  }))

  // ── Saved arrangement ─────────────────────────────────────────────────────
  // In the Natural layout the graph keeps the arrangement it settles into, and any note
  // the user moves stays where it's put, across visits: positions are saved per graph,
  // one arrangement for each spacing (natural, compact). The graph isn't drawn until
  // they've loaded, so it opens as it was left instead of jumping.
  const [layoutReady, setLayoutReady] = useState(false)
  const [layoutEpoch, setLayoutEpoch] = useState(0)        // bumped by Re-arrange to lay out afresh
  const [confirmRearrange, setConfirmRearrange] = useState(false)
  const savedLayoutsRef = useRef(null)                     // { natural, compact: Map(id → {x, y}) }; null = can't save
  const pendingSaveRef = useRef(new Map())                 // layout → Map(id → {x, y}) not yet sent
  const saveTimerRef = useRef(null)
  const forgetPositionsRef = useRef(false)                 // the next rebuild starts from scratch
  const graphIdRef = useRef(graphId)
  graphIdRef.current = graphId

  useEffect(() => {
    let cancelled = false
    setLayoutReady(false)
    if (!graphId) { savedLayoutsRef.current = null; setLayoutReady(true); return }
    layoutApi.get(graphId)
      .then(res => { if (!cancelled) savedLayoutsRef.current = layoutsFromResponse(res) })
      // An older backend without layouts: arrange the graph as before and save nothing.
      .catch(() => { if (!cancelled) savedLayoutsRef.current = null })
      .finally(() => { if (!cancelled) setLayoutReady(true) })
    return () => { cancelled = true }
  }, [graphId])

  // Sends queued positions. keepalive lets the request finish as the window closes.
  function flushLayoutSave({ keepalive = false } = {}) {
    clearTimeout(saveTimerRef.current)
    const pending = pendingSaveRef.current
    pendingSaveRef.current = new Map()
    const id = graphIdRef.current
    if (!id) return
    for (const [key, positions] of pending) {
      const list = positionsToSave(positions)
      if (list.length) layoutApi.save(id, key, list, { keepalive }).catch(err => console.warn('Saving the graph layout failed:', err.message))
    }
  }

  // Records where these nodes are now and saves the ones that moved, shortly after.
  function queueLayoutSave(key, nodeList) {
    const saved = savedLayoutsRef.current?.[key]
    if (!saved) return
    let pending = pendingSaveRef.current.get(key)
    for (const d of nodeList) {
      if (d.x == null || d.y == null) continue
      const before = saved.get(d.id)
      if (before && Math.abs(before.x - d.x) < 0.5 && Math.abs(before.y - d.y) < 0.5) continue
      const p = { x: d.x, y: d.y }
      saved.set(d.id, p)
      if (!pending) pendingSaveRef.current.set(key, pending = new Map())
      pending.set(d.id, p)
    }
    if (!pending) return
    clearTimeout(saveTimerRef.current)
    saveTimerRef.current = setTimeout(flushLayoutSave, 600)
  }

  useEffect(() => {
    const onHide = () => flushLayoutSave({ keepalive: true })
    window.addEventListener('pagehide', onHide)
    return () => {
      window.removeEventListener('pagehide', onHide)
      flushLayoutSave()   // closing the graph view
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Throws the saved arrangement away and lays the graph out afresh.
  async function rearrange() {
    setConfirmRearrange(false)
    const key = layoutKey(compactMode)
    savedLayoutsRef.current?.[key]?.clear()
    pendingSaveRef.current.delete(key)
    if (graphId) forgetView(graphId, key)
    nodePositionsRef.current = {}
    forgetPositionsRef.current = true
    const svgEl = svgRef.current, zoom = zoomBehaviorRef.current
    if (svgEl && zoom) d3.select(svgEl).interrupt().call(zoom.transform, d3.zoomIdentity)
    // Clear the server's copy first, so it can't land after the new layout's save.
    if (graphId && savedLayoutsRef.current)
      await layoutApi.reset(graphId, key).catch(err => console.warn('Resetting the graph layout failed:', err.message))
    setLayoutEpoch(e => e + 1)
  }

  // ── Split view ────────────────────────────────────────────────────────────
  const [splitMode, setSplitMode] = useState(false)
  const splitModeRef = useRef(false)
  useEffect(() => { splitModeRef.current = splitMode }, [splitMode])
  const [splitWidth, setSplitWidth] = useState(55)  // percent of overlay for the graph
  const splitWidthRef = useRef(55)
  useEffect(() => { splitWidthRef.current = splitWidth }, [splitWidth])
  const splitDragging = useRef(false)
  const splitStartX = useRef(0)
  const splitStartW = useRef(0)
  const splitOverlayRef = useRef(null)

  function onSplitDividerMouseDown(e) {
    e.preventDefault()
    splitDragging.current = true
    splitStartX.current = e.clientX
    splitStartW.current = splitWidth
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }

  useEffect(() => {
    function onMouseMove(e) {
      if (!splitDragging.current || !splitOverlayRef.current) return
      const overlayW = splitOverlayRef.current.getBoundingClientRect().width
      const delta = ((e.clientX - splitStartX.current) / overlayW) * 100
      setSplitWidth(Math.min(80, Math.max(20, splitStartW.current + delta)))
    }
    function onMouseUp() {
      if (!splitDragging.current) return
      splitDragging.current = false
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
    return () => {
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
    }
  }, [])
  useEffect(() => { pendingRelRef.current = pendingRel }, [pendingRel])

  // Capture-phase close — fires before D3, but skips clicks inside the menu
  useEffect(() => {
    if (!contextMenu) return
    function onDown(e) {
      if (contextMenuRef.current && contextMenuRef.current.contains(e.target)) return
      setContextMenu(null)
    }
    document.addEventListener('mousedown', onDown, { capture: true })
    return () => document.removeEventListener('mousedown', onDown, { capture: true })
  }, [contextMenu])

  useEffect(() => {
    function onMouseDown(e) {
      if (tagDropdownRef.current && !tagDropdownRef.current.contains(e.target))
        setTagDropdownOpen(false)
    }
    document.addEventListener('mousedown', onMouseDown)
    return () => document.removeEventListener('mousedown', onMouseDown)
  }, [])

  function toggleTag(id) {
    setTagFilter(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const tagsList = Object.entries(tagDefs || {}).map(([id, t]) => ({ ...t, id }))

  // Structural signature of the graph: node ids, edges, tags, pins, and the
  // tag/relationship definitions (colors feed node/link styling). Content-only
  // changes (title edits, autosaves, metadata) leave this string identical, so
  // the expensive rebuild effect below is skipped and the lightweight effect
  // updates labels in place instead of tearing down the simulation.
  const structureKey = useMemo(() => JSON.stringify([
    nodes.map(n => [
      n.id,
      (n.tags || []).join(','),
      (n.relationships || []).map(r => `${r.targetNodeId}:${r.relationshipId}`).join(','),
      pinnedNodeIds.has(n.id) ? 1 : 0,
    ]),
    tagDefs,
    relDefs,
  ]), [nodes, tagDefs, relDefs, pinnedNodeIds])

  // Latest nodes for the rebuild effect — reading through a ref keeps the
  // effect's dependency on `nodes` out of its trigger list (structureKey gates it).
  const nodesRef = useRef(nodes)
  nodesRef.current = nodes

  useEffect(() => {
    const nodes = nodesRef.current
    const svgEl = svgRef.current
    if (!svgEl) return

    if (!layoutReady) return
    const svg = d3.select(svgEl)

    // Save current node positions and zoom/pan transform before clearing (not after
    // Re-arrange, which starts over)
    if (forgetPositionsRef.current) forgetPositionsRef.current = false
    else svg.selectAll('.graph-node').each(function(d) {
      if (d?.id && d.x != null) nodePositionsRef.current[d.id] = { x: d.x, y: d.y }
    })
    zoomTransformRef.current = d3.zoomTransform(svgEl)

    // The Natural layout keeps a saved arrangement; the others are worked out each time.
    const natural = layoutMode == null
    const arrangement = layoutKey(compactMode)
    const persisted = natural ? savedLayoutsRef.current?.[arrangement] : null

    svg.selectAll('*').remove()

    // Graph space is sized by the canvas the view first opened with. Later
    // resizes (split view, the window) shift the view instead (see the resize
    // effect below), so a rebuild never slides the graph across the canvas.
    const { width, height } = (layoutSizeRef.current ??= { width: svgEl.clientWidth, height: svgEl.clientHeight })
    const linkDistance = compactMode ? COMPACT_LINK_DISTANCE : LINK_DISTANCE

    const cssVars = getComputedStyle(document.documentElement)
    const accent = cssVars.getPropertyValue('--accent').trim()
    const text2 = cssVars.getPropertyValue('--text-2').trim()

    const visibleNodes = nodes.filter(n =>
      tagFilter.size === 0 || (n.tags || []).some(t => tagFilter.has(t))
    )
    const visibleIds = new Set(visibleNodes.map(n => n.id))

    // A note with a saved position is held there (_held); others start where they were
    // this visit, if anywhere.
    const nodeData = visibleNodes.map(n => {
      const held = persisted?.get(n.id)
      const saved = held ?? nodePositionsRef.current[n.id]
      return { ...n, x: saved?.x, y: saved?.y, _held: !!held }
    })
    const linkData = visibleNodes.flatMap(n =>
      (n.relationships || [])
        .filter(r => visibleIds.has(r.targetNodeId))
        .map(r => ({ source: n.id, target: r.targetNodeId, relationshipId: r.relationshipId }))
    )

    // Fan out edges that share the same node pair (mutual A↔B or multiple
    // relationships) so they don't draw on top of each other. A pair with a
    // single edge keeps index 0 of 1 → drawn perfectly straight.
    const pairGroups = {}
    linkData.forEach(l => {
      const key = [l.source, l.target].sort().join('\0')
      ;(pairGroups[key] ||= []).push(l)
    })
    Object.values(pairGroups).forEach(group => {
      group.forEach((l, i) => { l._pairIndex = i; l._pairCount = group.length })
    })

    // Size each node by how many drawn edges touch it (incoming + outgoing).
    // The first few edges are free so ordinary chain links stay base size;
    // √ growth keeps hubs prominent without small differences jumping in size,
    // and the cap stops a heavily linked note from swallowing its neighbours.
    const degree = {}
    linkData.forEach(l => {
      degree[l.source] = (degree[l.source] || 0) + 1
      degree[l.target] = (degree[l.target] || 0) + 1
    })
    const [baseR, maxR, growthR] = compactMode
      ? [COMPACT_R, COMPACT_R_MAX, COMPACT_R_GROWTH]
      : [NODE_R, NODE_R_MAX, NODE_R_GROWTH]
    nodeData.forEach(n => {
      const extra = Math.max(0, (degree[n.id] || 0) - NODE_R_FREE_EDGES)
      n._r = Math.min(maxR, baseR + growthR * Math.sqrt(extra))
    })

    // Direct neighbours in both directions, built once for hover highlighting:
    // hovering a note lights up what it links to and what links to it.
    const neighbors = new Map()
    linkData.forEach(l => {
      const src = l.source?.id ?? l.source
      const tgt = l.target?.id ?? l.target
      if (!neighbors.has(src)) neighbors.set(src, new Set())
      if (!neighbors.has(tgt)) neighbors.set(tgt, new Set())
      neighbors.get(src).add(tgt)
      neighbors.get(tgt).add(src)
    })

    const padding = 90
    const levels = {}
    if (layoutMode === 'hierarchical') {
      nodes.forEach(n => (levels[n.id] = 0))
      // Reverse adjacency built once — avoids rescanning every node's
      // relationships for every node on every iteration.
      const incoming = {}
      // Two-way links give no hierarchy (and would otherwise push each other down a level).
      nodes.forEach(s => (s.relationships || []).forEach(r => {
        if (relDefs[r.relationshipId]?.isBidirectional) return
        ;(incoming[r.targetNodeId] ||= []).push(s.id)
      }))
      for (let iter = 0; iter < nodes.length; iter++) {
        let changed = false
        nodes.forEach(n => {
          const sources = incoming[n.id] || []
          if (sources.length > 0) {
            const next = Math.max(...sources.map(sid => levels[sid] ?? 0)) + 1
            if (next > (levels[n.id] ?? 0)) { levels[n.id] = next; changed = true }
          }
        })
        if (!changed) break
      }
    } else if (layoutMode === 'pinnedTop') {
      nodeData.forEach(n => { levels[n.id] = pinnedNodeIds.has(n.id) ? 0 : 1 })
    }
    const maxLevel = (layoutMode === 'hierarchical' || layoutMode === 'pinnedTop')
      ? Math.max(...Object.values(levels), 0) : 0
    const levelSpacing = maxLevel > 0 ? (height - padding * 2) / maxLevel : 0

    // Radial: BFS distances from selected node (bidirectional)
    const radialDist = {}
    if (layoutMode === 'radial' && selectedNodeId) {
      const outAdj = {}, inAdj = {}
      nodeData.forEach(n => { outAdj[n.id] = []; inAdj[n.id] = [] })
      linkData.forEach(l => {
        const s = l.source?.id ?? l.source, t = l.target?.id ?? l.target
        outAdj[s]?.push(t); inAdj[t]?.push(s)
      })
      radialDist[selectedNodeId] = 0
      const bfsQ = [selectedNodeId]
      while (bfsQ.length) {
        const cur = bfsQ.shift()
        ;[...(outAdj[cur] || []), ...(inAdj[cur] || [])].forEach(nb => {
          if (radialDist[nb] == null) { radialDist[nb] = radialDist[cur] + 1; bfsQ.push(nb) }
        })
      }
      const maxDist = Math.max(...Object.values(radialDist), 0)
      nodeData.forEach(n => { if (radialDist[n.id] == null) radialDist[n.id] = maxDist + 1 })
    }

    // Tag clusters: cluster center positions evenly spaced around canvas center
    const clusterCenters = {}
    if (layoutMode === 'tagClusters') {
      const primaryTags = [...new Set(nodeData.map(n => (n.tags || [])[0]).filter(Boolean))]
      const hasUntagged = nodeData.some(n => !(n.tags || []).length)
      const allClusters = hasUntagged ? [...primaryTags, '__untagged__'] : primaryTags
      const cr = Math.min(width, height) * 0.3
      allClusters.forEach((tagId, i) => {
        const angle = (i / allClusters.length) * 2 * Math.PI - Math.PI / 2
        clusterCenters[tagId] = { x: width / 2 + cr * Math.cos(angle), y: height / 2 + cr * Math.sin(angle) }
      })
    }

    // Default view: keep disconnected subgraphs as distinct clusters that stay
    // packed close together without running into each other. Find connected
    // components (edges treated as undirected), estimate the room each one
    // settles into, and pack those footprints around the middle, biggest first.
    const componentCenters = {}
    const componentOf = {}
    let seeded = false
    let roughSeed = false
    if (layoutMode == null) {
      const adj = {}
      nodeData.forEach(n => { adj[n.id] = [] })
      linkData.forEach(l => {
        const s = l.source?.id ?? l.source, t = l.target?.id ?? l.target
        adj[s]?.push(t); adj[t]?.push(s)
      })
      let comp = 0
      nodeData.forEach(n => {
        if (componentOf[n.id] != null) return
        componentOf[n.id] = comp
        const q = [n.id]
        while (q.length) {
          const cur = q.shift()
          ;(adj[cur] || []).forEach(nb => {
            if (componentOf[nb] == null) { componentOf[nb] = comp; q.push(nb) }
          })
        }
        comp++
      })
      const counts = new Array(comp).fill(0)
      nodeData.forEach(n => { counts[componentOf[n.id]]++ })
      const centerByComp = packCircles(
        counts.map(count => componentRadius(count, linkDistance, compactMode ? COMPACT_R : NODE_R)),
        width / 2, height / 2, linkDistance * 0.3
      )
      nodeData.forEach(n => { componentCenters[n.id] = centerByComp[componentOf[n.id]] })

      // Fresh open (no remembered positions yet): seed from graph distances so
      // the layout starts untangled with as few edge crossings as possible.
      if (!nodeData.some(n => n.x != null)) {
        // Past the stress seed's size limit, start each cluster as a spiral: rougher, so the
        // settle starts hotter, but it still settles offline instead of on screen tick by tick.
        const stress = computeStressSeed(nodeData, linkData, linkDistance)
        roughSeed = !stress
        const seed = stress ?? spiralSeed(nodeData, n => componentOf[n.id], linkDistance)
        if (seed) {
          // Translate each component's seeded cloud onto its packed center
          const sums = {}
          nodeData.forEach((n, i) => {
            const c = componentOf[n.id]
            const s = (sums[c] ||= { x: 0, y: 0, n: 0 })
            s.x += seed[i].x; s.y += seed[i].y; s.n++
          })
          nodeData.forEach((n, i) => {
            const c = componentOf[n.id]
            n.x = centerByComp[c].x + seed[i].x - sums[c].x / sums[c].n
            n.y = centerByComp[c].y + seed[i].y - sums[c].y / sums[c].n
          })
          seeded = true
        }
      } else {
        // Notes added since the arrangement was saved start beside what they link to.
        placeNewNodes(nodeData, linkData, linkDistance)
      }
    }

    // One arrowhead per state (resting, lit, dimmed), picked in CSS: links fade with
    // stroke-opacity, which a marker doesn't follow, and an element opacity per link would
    // make Chromium paint each of thousands of links into its own layer.
    const defs = svg.append('defs')
    for (const state of ['rest', 'lit', 'dim']) {
      defs.append('marker')
        .attr('id', `arrow-${state}`)
        .attr('class', `graph-arrow graph-arrow--${state}`)
        .attr('viewBox', '0 -4 8 8')
        .attr('refX', 7)
        .attr('refY', 0)
        .attr('markerWidth', 6)
        .attr('markerHeight', 6)
        .attr('orient', 'auto')
        .append('path')
        .attr('d', 'M0,-3L7,0L0,3')
    }

    svg.classed('is-dense', linkData.length > DENSE_EDGE_COUNT)

    const g = svg.append('g').attr('class', 'graph-viewport')
    // Zooming only moves the layer, as before, so a gesture costs nothing extra.
    // Once it pauses, labels are resized to a readable on-screen size (--gk) and
    // the ones that would overlap are hidden. Resizing every frame instead would
    // re-lay-out every label on every frame.
    let declutterTimer = 0
    let firstLabelsFrame = 0
    // Pan and zoom move the whole graph as one CSS transform; .is-moving turns off hit-testing
    // for the gesture's duration.
    const zoomBehavior = d3.zoom().scaleExtent([0.2, 4]).on('start', () => {
      svgEl.classList.add('is-moving')
    }).on('end', () => {
      svgEl.classList.remove('is-moving')
    }).on('zoom', e => {
      const t = e.transform
      g.style('transform', `translate(${t.x}px, ${t.y}px) scale(${t.k})`)
      clearTimeout(declutterTimer)
      declutterTimer = setTimeout(settleLabels, 250)   // once zooming has actually stopped
    })
    zoomBehaviorRef.current = zoomBehavior
    svg.call(zoomBehavior)
    function settleLabels() {
      // Label size moves in ~15% steps, so small zoom changes don't re-lay-out every label.
      const k = d3.zoomTransform(svgEl).k
      const step = Math.pow(1.15, Math.round(Math.log(k) / Math.log(1.15))).toFixed(3)
      if (step !== svgEl.style.getPropertyValue('--gk')) svgEl.style.setProperty('--gk', step)
      declutterLabels()
      // Remember where the Natural layout is being looked at, for the next visit.
      if (natural && graphId)
        saveView(graphId, arrangement, viewFromTransform(d3.zoomTransform(svgEl), svgEl.clientWidth, svgEl.clientHeight))
    }

    if (zoomTransformRef.current) {
      svg.call(zoomBehavior.transform, zoomTransformRef.current)
    }

    const hasPositions = nodeData.some(n => n.x != null)

    const getClusterX = d => clusterCenters[(d.tags || [])[0] || '__untagged__']?.x ?? width / 2
    const getClusterY = d => clusterCenters[(d.tags || [])[0] || '__untagged__']?.y ?? height / 2

    const simulation = d3.forceSimulation(nodeData)
      .alphaMin(0.01)
      .alpha(hasPositions && !roughSeed ? 0.3 : 1)
      .force('link', d3.forceLink(linkData).id(d => d.id).distance(linkDistance)
        .strength(layoutMode == null ? DEFAULT_LINK_STRENGTH : 0.3))
      .force('charge', d3.forceManyBody().strength(layoutMode == null
        ? -(compactMode ? COMPACT_DEFAULT_CHARGE_PER_PX2 : DEFAULT_CHARGE_PER_PX2) * linkDistance ** 2
        : (compactMode ? -130 : -700)))
      .force('x', layoutMode === 'tagClusters'
        ? d3.forceX(getClusterX).strength(0.5)
        : layoutMode == null
          ? null
          : d3.forceX(width / 2).strength(0.05)
      )
      .force('y', (layoutMode === 'hierarchical' || layoutMode === 'pinnedTop')
        ? d3.forceY(d => padding + (levels[d.id] || 0) * levelSpacing).strength(0.6)
        : layoutMode === 'tagClusters'
          ? d3.forceY(getClusterY).strength(0.5)
          : layoutMode == null
            ? null
            : d3.forceY(height / 2).strength(0.05)
      )
      .force('component', layoutMode == null
        ? forceComponentCenter(d => componentOf[d.id], d => componentCenters[d.id], 0.2)
        : null
      )
      .force('radial', layoutMode === 'radial' && selectedNodeId
        ? d3.forceRadial(d => (radialDist[d.id] || 0) * RADIAL_RING_SPACING, width / 2, height / 2).strength(0.8)
        : null
      )
      .force('collision', d3.forceCollide(d => d._r + (compactMode ? 4 : 12)))

    if (layoutMode === 'radial' && selectedNodeId) {
      const center = nodeData.find(n => n.id === selectedNodeId)
      if (center) { center.fx = width / 2; center.fy = height / 2 }
    }

    // Saved notes stay exactly where they were; only new ones settle in around them.
    // With nothing new, there's nothing to simulate.
    const allHeld = natural && nodeData.length > 0 && nodeData.every(d => d._held)
    if (natural) nodeData.forEach(d => { if (d._held) { d.fx = d.x; d.fy = d.y } })
    if (allHeld) simulation.stop()

    // Once the Natural layout has settled, hold every note where it is and save the
    // arrangement, so nothing drifts and the next visit opens the same way.
    function freezeAndSave() {
      if (!natural) return
      nodeData.forEach(d => { if (d.x != null) { d.fx = d.x; d.fy = d.y; d._held = true } })
      queueLayoutSave(arrangement, nodeData)
    }

    // A fresh default layout is refined in the background after the first paint
    // (see the end of this effect). Until that's done, `refine` holds the
    // positions on screen and a way to abandon the work; then `glide` holds the
    // timer easing nodes to the result and where they end up.
    let refine = null
    let glide = null
    // Ends any refinement or glide at once, leaving nodes where they appear:
    // unfinished refinement is dropped, a glide jumps to its end.
    function settleNow() {
      if (refine) {
        refine.cancel()
        nodeData.forEach((d, i) => { [d.x, d.y] = refine.shown[i]; d.vx = 0; d.vy = 0 })
        refine = null
      }
      if (glide) {
        glide.timer.stop()
        nodeData.forEach((d, i) => { [d.x, d.y] = glide.target[i] })
        glide = null
        drawPositions()
      }
    }

    const tooltip = d3.select(svgEl.parentElement)
      .selectAll('.graph-tooltip').data([null])
      .join('div').attr('class', 'graph-tooltip')

    const link = g.append('g')
      .selectAll('path')
      .data(linkData)
      .join('path')
      .attr('class', d => relDefs[d.relationshipId]?.isBidirectional ? 'graph-link two-way' : 'graph-link')
      .attr('stroke', d => relDefs[d.relationshipId]?.color || text2)
      .style('color', d => relDefs[d.relationshipId]?.color || text2)
      // Arrowheads come from CSS (see .graph-link); two-way links get none.
      .style('pointer-events', 'none')
      .style('stroke-width', '2px')

    // The drawn path for each link, so hovering one touches only it, not every link.
    const linkElOf = new Map()
    link.each(function (l) { linkElOf.set(l, this) })
    let hotLink = null
    const setHotLink = el => {
      hotLink?.classList.remove('highlighted')
      el?.classList.add('highlighted')
      hotLink = el
    }

    const linkHit = g.append('g')
      .selectAll('path')
      .data(linkData)
      .join('path')
      .attr('fill', 'none')
      .style('stroke', 'transparent')
      .style('stroke-width', '14px')
      .style('pointer-events', 'stroke')
      .style('cursor', 'pointer')
      .on('mouseover', (event, d) => {
        setHotLink(linkElOf.get(d))
        const rel = relDefs[d.relationshipId]
        if (rel?.name) {
          // Spell the link out as a sentence, so its direction is clear without reading arrowheads.
          const title = n => n?.title || '(untitled)'
          tooltip.text(rel.isBidirectional
            ? `${title(d.source)} ↔ ${rel.name} ↔ ${title(d.target)}`
            : `${title(d.source)} → ${rel.name} → ${title(d.target)}`)
            .style('left', (event.offsetX + 12) + 'px')
            .style('top', (event.offsetY - 8) + 'px')
            .style('opacity', '1')
        }
      })
      .on('mousemove', event => {
        tooltip.style('left', (event.offsetX + 12) + 'px').style('top', (event.offsetY - 8) + 'px')
      })
      .on('mouseout', () => {
        setHotLink(null)
        tooltip.style('opacity', '0')
      })
      .on('contextmenu', (event, d) => {
        event.preventDefault()
        event.stopPropagation()
        const src = typeof d.source === 'object' ? d.source.id : d.source
        const tgt = typeof d.target === 'object' ? d.target.id : d.target
        setContextMenu({ x: event.clientX, y: event.clientY, nodeId: null, edgeData: { sourceId: src, targetId: tgt, relationshipId: d.relationshipId } })
      })

    // Info card for the hovered or focused note. Built with .text(), never HTML,
    // since titles and tag names are user content.
    const card = d3.select(svgEl.parentElement)
      .selectAll('.graph-hovercard').data([null])
      .join('div').attr('class', 'graph-hovercard').attr('role', 'status')
    function showCard(d) {
      const t = d3.zoomTransform(svgEl)
      const [sx, sy] = t.apply([d.x, d.y])
      const nb = neighbors.get(d.id)
      const rate = displayConfidence(d)
      card.selectAll('*').remove()
      card.append('div').attr('class', 'ghc-title').text(d.title || '(untitled)')
      const tagIds = d.tags || []
      if (tagIds.length) {
        const tagRow = card.append('div').attr('class', 'ghc-tags')
        tagIds.forEach(id => {
          const tag = tagDefs[id]
          if (!tag) return
          tagRow.append('span').attr('class', 'ghc-tag')
            .style('color', tag.color || null).style('border-color', tag.color || null)
            .text(tag.name)
        })
      }
      const meta = card.append('div').attr('class', 'ghc-meta')
      meta.append('span').text(`${nb?.size || 0} connected note${nb?.size === 1 ? '' : 's'}`)
      if (rate != null && rate > 0) meta.append('span').text(`Confidence ${Math.round(rate * 10) / 10}`)
      if (pinnedNodeIds.has(d.id)) meta.append('span').text('Pinned')
      // How it's linked, most common relationship first
      const relCounts = new Map()
      for (const { datum } of edgesOf.get(d.id) || []) {
        const name = relDefs[datum.relationshipId]?.name || 'linked'
        relCounts.set(name, (relCounts.get(name) || 0) + 1)
      }
      if (relCounts.size) {
        const parts = [...relCounts].sort((a, b) => b[1] - a[1]).slice(0, 3)
          .map(([name, n]) => (n > 1 ? `${name} ×${n}` : name))
        card.append('div').attr('class', 'ghc-rels').text(parts.join(' · ') + (relCounts.size > 3 ? ' · …' : ''))
      }
      card.append('div').attr('class', 'ghc-hint').text(splitModeRef.current
        ? 'Click to edit beside the graph'
        : 'Click to select · Double-click to open')
      // Beside the note, past its label so the title stays readable.
      const viewW = svgEl.clientWidth
      const r = d._r * t.k
      const labelW = compactMode ? 0 : LABEL_GAP * t.k + measureLabel(labelText(d.title)) + 6
      const left = sx + r + labelW + 12 + 260 > viewW ? Math.max(8, sx - r - 12 - 260) : sx + r + labelW + 12
      card.style('left', `${left}px`).style('top', `${Math.max(8, sy - 18)}px`).classed('is-visible', true)
    }
    const hideCard = () => card.classed('is-visible', false)

    // Lights up a note, its direct neighbours and the edges between them, and
    // names each of those relationships along its edge. Only those elements are
    // touched: one class on the svg dims everything else through CSS, so a hover
    // costs the same on a 50-note graph as on a 1000-note one.
    const nodeEls = new Map()      // note id → its <g>, filled once the nodes exist
    const edgesOf = new Map()      // note id → [{ datum, el }] for each edge touching it
    let litEls = []
    function highlight(d) {
      unlight()
      const light = (el, ...classes) => { if (el) { el.classList.add('lit', ...classes); litEls.push(el) } }
      light(nodeEls.get(d.id), 'focused')
      for (const id of neighbors.get(d.id) || []) light(nodeEls.get(id), 'neighbor')
      const incident = edgesOf.get(d.id) || []
      incident.forEach(e => light(e.el))
      svgEl.classList.add('is-hovering')
      // Busy notes would bury their edges in labels; the info card summarises those instead.
      if (!compactMode && incident.length <= MAX_EDGE_LABELS) {
        edgeLabelLayer.selectAll('text')
          .data(incident.map(e => e.datum).filter(l => relDefs[l.relationshipId]?.name))
          .join('text')
          .attr('class', 'graph-edge-label')
          .attr('x', l => l._mx).attr('y', l => l._my)
          .style('fill', l => relDefs[l.relationshipId]?.color || null)
          .text(l => relDefs[l.relationshipId].name)
      }
      showCard(d)
    }
    function unlight() {
      for (const el of litEls) el.classList.remove('lit', 'focused', 'neighbor')
      litEls = []
      svgEl.classList.remove('is-hovering')
    }
    function clearHighlight() {
      unlight()
      edgeLabelLayer.selectAll('text').remove()
      hideCard()
    }

    // Click: select (or, while adding a relationship, pick the target).
    function activate(d) {
      const pr = pendingRelRef.current
      if (pr) {
        if (d.id !== pr.sourceNodeId) {
          onEditAddRelationship?.(pr.sourceNodeId, d.id, pr.relTypeId)
          setPendingRel(null)
        }
      } else if (splitDragging.current) {
        // ignore clicks during resize
      } else if (splitModeRef.current) {
        onSelectNodeSplit?.(d)
      } else {
        onHighlightNode?.(d)
      }
    }

    const node = g.append('g')
      .selectAll('g')
      .data(nodeData)
      .join('g')
      .attr('class', d => 'graph-node' + (d.id === selectedNodeId ? ' selected' : ''))
      // Keyboard and screen reader access: Tab moves between notes, Enter opens, Space selects.
      .attr('tabindex', 0)
      .attr('role', 'button')
      .attr('aria-label', d => {
        const nb = neighbors.get(d.id)?.size || 0
        const tagNames = (d.tags || []).map(id => tagDefs[id]?.name).filter(Boolean)
        d._ariaSuffix = `${tagNames.length ? `, tagged ${tagNames.join(', ')}` : ''}, ${nb} connection${nb === 1 ? '' : 's'}`
        return (d.title || 'Untitled note') + d._ariaSuffix
      })
      .call(
        d3.drag()
          .on('start', (event, d) => { settleNow(); hideCard(); if (!event.active) simulation.alphaTarget(0.3).restart(); d.fx = d.x; d.fy = d.y })
          .on('drag', (event, d) => { d.fx = event.x; d.fy = event.y })
          .on('end', (event, d) => {
            if (!event.active) simulation.alphaTarget(0)
            if (natural) {
              // A moved note stays where it's dropped.
              d.fx = d.x = event.x; d.fy = d.y = event.y
              drawPositions()
              freezeAndSave()
            } else {
              d.fx = null; d.fy = null
            }
            clearTimeout(declutterTimer)
            declutterTimer = setTimeout(declutterLabels, 400)
          })
      )
      .on('click', (event, d) => {
        if (event.defaultPrevented) return
        activate(d)
      })
      .on('dblclick', (event, d) => {
        if (event.defaultPrevented) return
        event.stopPropagation()
        onSelectNode(d)
      })
      .on('contextmenu', (event, d) => {
        event.preventDefault()
        event.stopPropagation()
        clearTimeout(d._hoverTimer)
        clearHighlight()
        // A linked note made from here starts just beside this one.
        setContextMenu({ x: event.clientX, y: event.clientY, nodeId: d.id, graphX: d.x + 70, graphY: d.y + 50 })
      })
      .on('mouseover', (event, d) => {
        clearTimeout(d._hoverTimer)
        d._hoverTimer = setTimeout(() => highlight(d), 90)
      })
      .on('mouseout', (event, d) => {
        clearTimeout(d._hoverTimer)
        clearHighlight()
      })
      .on('focus', (event, d) => {
        // Keyboard focus only: a mouse click focuses the node too, but hover already
        // handles the mouse, and the card would pop up under the right-click menu.
        if (!event.currentTarget.matches(':focus-visible')) return
        addRing(event.currentTarget, 'graph-node-focusring')
        highlight(d)
      })
      .on('blur', event => {
        d3.select(event.currentTarget).select('.graph-node-focusring').remove()
        clearHighlight()
      })
      .on('keydown', (event, d) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          onSelectNode(d)
        } else if (event.key === ' ') {
          event.preventDefault()
          activate(d)
        } else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
          event.preventDefault()
          const rect = event.currentTarget.getBoundingClientRect()
          setContextMenu({ x: rect.right, y: rect.top, nodeId: d.id, graphX: d.x + 70, graphY: d.y + 50 })
        } else if (natural && event.shiftKey && NUDGE[event.key]) {
          // Shift+arrows move the focused note, the keyboard's way to drag; Alt for fine steps.
          event.preventDefault()
          event.stopPropagation()   // plain arrows pan the canvas
          settleNow()
          const [dx, dy] = NUDGE[event.key]
          const step = event.altKey ? 5 : 25
          d.fx = d.x = d.x + dx * step
          d.fy = d.y = d.y + dy * step
          drawPositions()
          freezeAndSave()
        }
      })

    // Relationship names shown along the hovered note's edges, above the nodes.
    const edgeLabelLayer = g.append('g').attr('class', 'graph-edge-labels')

    // Lookups for highlight(), built once per rebuild.
    node.each(function (d) { nodeEls.set(d.id, this) })
    link.each(function (l) {
      const entry = { datum: l, el: this }
      for (const id of [l.source.id ?? l.source, l.target.id ?? l.target]) {
        if (!edgesOf.has(id)) edgesOf.set(id, [])
        edgesOf.get(id).push(entry)
      }
    })

    // The selection ring is added only to the selected note (see addRing), not to every node.
    node.filter(d => d.id === selectedNodeId).each(function () { addRing(this, 'graph-node-ring') })

    node.append('circle')
      .attr('class', 'graph-node-dot')
      .attr('r', d => d._r)
      .style('stroke', d => {
        const primaryTagId = (d.tags || [])[0]
        return primaryTagId && tagDefs[primaryTagId]?.color ? tagDefs[primaryTagId].color : accent
      })
      .style('color', d => {
        const primaryTagId = (d.tags || [])[0]
        return primaryTagId && tagDefs[primaryTagId]?.color ? tagDefs[primaryTagId].color : accent
      })
      .style('fill', d => {
        const primaryTagId = (d.tags || [])[0]
        return primaryTagId && tagDefs[primaryTagId]?.color ? tagDefs[primaryTagId].color : accent
      })
      .style('fill-opacity', 1)

    if (!compactMode) {
      node.append('text')
        .attr('class', 'graph-node-rate')
        .text(confidenceText)
        .attr('x', 0).attr('y', 0)
        .attr('text-anchor', 'middle').attr('dominant-baseline', 'middle')
        .style('font-size', d => `${Math.round(d._r * 0.8)}px`)  // inline so it beats the .graph-node text rule
        .attr('font-weight', '700')
        .style('fill', '#000').style('stroke', 'none').style('pointer-events', 'none')
    }

    if (!compactMode) {
      node.append('text')
        .attr('class', 'graph-node-label')
        .text(d => labelText(d.title))
        .attr('x', d => d._r + LABEL_GAP).attr('y', 0)
    }

    // Shows as many labels as fit without overlapping, in screen space at the
    // current zoom: the selected note first, then pinned notes, then the most
    // connected. Hidden labels come back on hover. Runs once the layout settles
    // and when zooming pauses, never per tick.
    function declutterLabels() {
      if (compactMode) return
      const k = d3.zoomTransform(svgEl).k
      const CELL = 48
      const grid = new Map()
      const boxes = []
      const cellKeys = (x0, y0, x1, y1) => {
        const keys = []
        for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++)
          for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) keys.push(cx + ',' + cy)
        return keys
      }
      const collides = (b, ownIndex) => {
        for (const key of cellKeys(b[0], b[1], b[2], b[3])) {
          for (const i of grid.get(key) || []) {
            if (i === ownIndex) continue
            const o = boxes[i]
            if (b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]) return true
          }
        }
        return false
      }
      const insert = b => {
        const i = boxes.length
        boxes.push(b)
        for (const key of cellKeys(b[0], b[1], b[2], b[3])) {
          if (!grid.has(key)) grid.set(key, [])
          grid.get(key).push(i)
        }
        return i
      }
      // Every node's circle is an obstacle too (boxes are [x0, y0, x1, y1] in screen px).
      const circleIndex = new Map()
      nodeData.forEach(d => {
        if (d.x == null) return
        const r = d._r * k
        circleIndex.set(d.id, insert([d.x * k - r, d.y * k - r, d.x * k + r, d.y * k + r]))
      })
      const selected = selectedIdRef.current
      const order = nodeData.filter(d => d.x != null).sort((a, b) =>
        (b.id === selected) - (a.id === selected)
        || pinnedNodeIds.has(b.id) - pinnedNodeIds.has(a.id)
        || (degree[b.id] || 0) - (degree[a.id] || 0)
        || b._r - a._r)
      const shown = new Set()
      for (const d of order) {
        const w = measureLabel(labelText(d.title))
        const x0 = (d.x + d._r + LABEL_GAP) * k
        const b = [x0, d.y * k - 8, x0 + w, d.y * k + 8]
        if (d.id === selected || !collides(b, circleIndex.get(d.id))) {
          insert(b)
          shown.add(d.id)
        }
      }
      node.select('text.graph-node-label').classed('is-hidden', d => !shown.has(d.id))
    }

    if (!compactMode) {
      node.filter(d => pinnedNodeIds.has(d.id))
        .append('g')
        .attr('class', 'graph-node-pin')
        .attr('transform', d => `translate(${Math.round(d._r * 0.8)},${-Math.round(d._r * 0.8)})`)
        .call(g => {
          g.append('circle').attr('r', 6).attr('class', 'graph-node-pin-bg')
          g.append('path')
            .attr('transform', 'translate(-3.6,-3.6) scale(0.45)')
            .attr('d', 'M9.828.722a.5.5 0 0 1 .354.146l4.95 4.95a.5.5 0 0 1 0 .707c-.48.48-1.072.588-1.503.588-.177 0-.335-.018-.46-.039l-3.134 3.134a5.927 5.927 0 0 1 .16 1.013c.046.702-.032 1.687-.72 2.375a.5.5 0 0 1-.707 0l-2.829-2.828-3.182 3.182c-.195.195-1.219.902-1.414.707-.195-.195.512-1.22.707-1.414l3.182-3.182-2.828-2.829a.5.5 0 0 1 0-.707c.688-.688 1.673-.767 2.375-.72a5.922 5.922 0 0 1 1.013.16l3.134-3.133a2.772 2.772 0 0 1-.04-.461c0-.43.108-1.022.589-1.503a.5.5 0 0 1 .353-.146z')
        })
    }

    const drawPositions = () => {
      const EDGE_FAN = compactMode ? 10 : 22   // px separation between edges sharing a pair
      const pathD = d => {
        const sx = d.source.x, sy = d.source.y, tx = d.target.x, ty = d.target.y
        const dx = tx - sx, dy = ty - sy
        const dist = Math.sqrt(dx * dx + dy * dy)
        if (dist === 0) return ''
        const ux = dx / dist, uy = dy / dist
        // A small gap where edges meet nodes keeps busy hubs readable.
        const x1 = sx + ux * (d.source._r + 2), y1 = sy + uy * (d.source._r + 2)
        const x2 = tx - ux * (d.target._r + 3), y2 = ty - uy * (d.target._r + 3)
        // Single edge for this pair → straight line.
        if ((d._pairCount || 1) <= 1) {
          d._mx = (x1 + x2) / 2; d._my = (y1 + y2) / 2   // where its hover label goes
          return `M${x1},${y1} L${x2},${y2}`
        }
        // Multiple edges → bow each one aside by a stable, direction-independent
        // offset so mutual/parallel edges separate instead of overlapping.
        const sign = (d.source.id < d.target.id) ? 1 : -1
        const off = (d._pairIndex - (d._pairCount - 1) / 2) * EDGE_FAN * sign
        const mx = (x1 + x2) / 2 - uy * off * 2
        const my = (y1 + y2) / 2 + ux * off * 2
        d._mx = (x1 + x2) / 4 + mx / 2; d._my = (y1 + y2) / 4 + my / 2   // the curve's midpoint
        return `M${x1},${y1} Q${mx},${my} ${x2},${y2}`
      }
      link.attr('d', pathD)
      linkHit.attr('d', pathD)
      node.attr('transform', d => `translate(${d.x},${d.y})`)
    }
    simulation.on('tick', drawPositions)
    simulation.on('end', declutterLabels)
    simulation.on('end.persist', freezeAndSave)

    // Zoom out (never in) and centre so the whole layout is in view.
    const fitTransform = () => {
      const labelWidth = compactMode ? 0 : 130   // titles sit to the right of nodes
      const x0 = d3.min(nodeData, d => d.x - d._r), x1 = d3.max(nodeData, d => d.x + d._r + labelWidth)
      const y0 = d3.min(nodeData, d => d.y - d._r), y1 = d3.max(nodeData, d => d.y + d._r)
      const pad = 40
      const viewW = svgEl.clientWidth, viewH = svgEl.clientHeight
      // Leave the open legend's strip free on wide canvases so it doesn't cover notes.
      const legendW = svgEl.parentElement?.querySelector('.graph-legend-panel')?.offsetWidth || 0
      const inset = legendW && viewW > 900 ? legendW + 16 : 0
      const k = Math.max(0.2, Math.min(1, (viewW - inset - pad * 2) / (x1 - x0), (viewH - pad * 2) / (y1 - y0)))
      return d3.zoomIdentity
        .translate(inset + (viewW - inset) / 2 - k * (x0 + x1) / 2, viewH / 2 - k * (y0 + y1) / 2)
        .scale(k)
    }
    const sameTransform = (a, b) => a.k === b.k && a.x === b.x && a.y === b.y

    // For the Fit button and the 0 key.
    fitViewRef.current = () => {
      settleNow()
      if (!nodeData.some(d => d.x != null)) return
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      svg.interrupt().transition().duration(reduce ? 0 : 450).call(zoomBehavior.transform, fitTransform())
    }

    // Fresh default layout: paint the seed straight away so the view opens at
    // once, then settle and untangle it a slice per frame and glide the nodes to
    // the result. Unless the view has been zoomed or panned, the zoom fits the
    // seed now and follows the layout to its final fit.
    if (seeded) {
      drawPositions()
      firstLabelsFrame = requestAnimationFrame(settleLabels)   // after the first paint
      const t = zoomTransformRef.current
      let fitted = null
      if (!t || sameTransform(t, d3.zoomIdentity)) {
        fitted = fitTransform()
        svg.call(zoomBehavior.transform, fitted)
        zoomTransformRef.current = fitted
      }
      const shown = nodeData.map(d => [d.x, d.y])
      refine = {
        shown,
        cancel: settleUntangledInFrames(simulation, nodeData, linkData, {
          onDone: () => {
            refine = null
            const target = nodeData.map(d => [d.x, d.y])
            if (fitted && sameTransform(d3.zoomTransform(svgEl), fitted))
              svg.transition().duration(GLIDE_MS).call(zoomBehavior.transform, fitTransform())
            glide = {
              target,
              timer: d3.timer(elapsed => {
                const p = d3.easeCubicInOut(Math.min(1, elapsed / GLIDE_MS))
                nodeData.forEach((d, i) => {
                  d.x = shown[i][0] + (target[i][0] - shown[i][0]) * p
                  d.y = shown[i][1] + (target[i][1] - shown[i][1]) * p
                })
                drawPositions()
                if (p === 1) { glide.timer.stop(); glide = null; settleLabels(); freezeAndSave() }
              }),
            }
          },
        }),
      }
    } else {
      // Opening a saved arrangement: go back to the saved view of it, or fit it in.
      if (natural && sameTransform(zoomTransformRef.current, d3.zoomIdentity) && nodeData.some(d => d.x != null)) {
        const view = graphId ? loadView(graphId, arrangement) : null
        const t = view ? transformFromView(view, svgEl.clientWidth, svgEl.clientHeight) : null
        const target = t ? d3.zoomIdentity.translate(t.x, t.y).scale(t.k) : fitTransform()
        svg.call(zoomBehavior.transform, target)
        zoomTransformRef.current = target
      }
      if (allHeld) drawPositions()
      firstLabelsFrame = requestAnimationFrame(settleLabels)
    }

    svg.on('contextmenu', (event) => {
      event.preventDefault()
      // The live transform: zoomTransformRef is only refreshed on rebuilds, so it
      // goes stale as soon as the view is panned or zoomed.
      const t = d3.zoomTransform(svgEl)
      const rect = svgEl.getBoundingClientRect()
      const graphX = (event.clientX - rect.left - t.x) / t.k
      const graphY = (event.clientY - rect.top  - t.y) / t.k
      setContextMenu({ x: event.clientX, y: event.clientY, nodeId: null, graphX, graphY })
    })

    return () => {
      simulation.stop()
      svg.interrupt()
      clearTimeout(declutterTimer)
      cancelAnimationFrame(firstLabelsFrame)
      nodeData.forEach(d => clearTimeout(d._hoverTimer))
      hideCard()
      if (refine) {
        // Interrupted before the layout was refined (a rebuild, or React's
        // development double-run): forget the half-done positions so the next
        // build lays the graph out afresh instead of keeping the raw seed.
        refine.cancel()
        refine = null
        nodeData.forEach(d => { d.x = d.y = undefined })
      }
      settleNow()
    }
  }, [structureKey, tagFilter, layoutMode,
    layoutMode === 'radial' ? selectedNodeId : null, compactMode, layoutReady, layoutEpoch])

  // Keep the graph centred when the canvas changes size (split view, its
  // divider, the window) by shifting the view rather than laying the graph out
  // again, which would throw away the untangled layout.
  useEffect(() => {
    const svgEl = svgRef.current
    if (!svgEl) return
    let last = { w: svgEl.clientWidth, h: svgEl.clientHeight }
    const observer = new ResizeObserver(() => {
      const w = svgEl.clientWidth, h = svgEl.clientHeight
      const zoom = zoomBehaviorRef.current
      if (zoom && (w !== last.w || h !== last.h)) {
        const t = d3.zoomTransform(svgEl)
        d3.select(svgEl).interrupt().call(zoom.transform,
          d3.zoomIdentity.translate(t.x + (w - last.w) / 2, t.y + (h - last.h) / 2).scale(t.k))
      }
      last = { w, h }
    })
    observer.observe(svgEl)
    return () => observer.disconnect()
  }, [])

  // Lightweight content sync — refreshes titles/confidence text and the bound
  // datum in place when node content changes without a structural change,
  // so autosaves and quick edits never restart the simulation.
  useEffect(() => {
    if (!svgRef.current) return
    const byId = new Map(nodes.map(n => [n.id, n]))
    d3.select(svgRef.current).selectAll('.graph-node').each(function (d) {
      const fresh = d?.id ? byId.get(d.id) : null
      if (!fresh) return
      d.title = fresh.title
      d.metadata = fresh.metadata
      d.confidence = fresh.confidence
      const sel = d3.select(this)
      sel.attr('aria-label', (fresh.title || 'Untitled note') + (d._ariaSuffix || ''))
      sel.select('text.graph-node-label').text(labelText(fresh.title))
      sel.select('text.graph-node-rate').text(confidenceText(d))
    })
  }, [nodes])

  // Lightweight selection — toggles the class and moves the ring, no simulation restart
  useEffect(() => {
    if (!svgRef.current) return
    const allNodes = d3.select(svgRef.current).selectAll('.graph-node')
    allNodes.classed('selected', d => d?.id === selectedNodeId)
    allNodes.selectAll('.graph-node-ring').remove()
    allNodes.filter(d => d?.id === selectedNodeId).each(function () { addRing(this, 'graph-node-ring') })
  }, [selectedNodeId])

  // Lightweight ego view — dims non-neighborhood nodes, no simulation restart
  useEffect(() => {
    if (!svgRef.current) return
    const allNodes = d3.select(svgRef.current).selectAll('.graph-node')
    const allLinks = d3.select(svgRef.current).selectAll('.graph-link')
    if (!egoView || !selectedNodeId) {
      allNodes.classed('ego-dimmed', false)
      allLinks.classed('ego-dimmed', false)
      return
    }
    const outAdj = {}, inAdj = {}
    allLinks.each(d => {
      const s = typeof d.source === 'object' ? d.source.id : d.source
      const t = typeof d.target === 'object' ? d.target.id : d.target
      if (!outAdj[s]) outAdj[s] = []
      if (!inAdj[t]) inAdj[t] = []
      outAdj[s].push(t)
      inAdj[t].push(s)
    })
    const reachable = new Set([selectedNodeId])
    let frontier = [selectedNodeId]
    for (let hop = 0; hop < egoHops; hop++) {
      const next = []
      frontier.forEach(id => {
        ;[...(outAdj[id] || []), ...(inAdj[id] || [])].forEach(nb => {
          if (!reachable.has(nb)) { reachable.add(nb); next.push(nb) }
        })
      })
      frontier = next
    }
    allNodes.classed('ego-dimmed', d => !reachable.has(d?.id))
    allLinks.classed('ego-dimmed', d => {
      const s = typeof d.source === 'object' ? d.source.id : d.source
      const t = typeof d.target === 'object' ? d.target.id : d.target
      return !reachable.has(s) || !reachable.has(t)
    })
  }, [egoView, egoHops, selectedNodeId])

  // Lightweight search — just toggles CSS classes, no simulation restart
  useEffect(() => {
    if (!svgRef.current) return
    const allNodes = d3.select(svgRef.current).selectAll('.graph-node')
    const allLinks = d3.select(svgRef.current).selectAll('.graph-link')
    const q = searchQuery.trim().toLowerCase()
    if (!q) {
      allNodes.classed('search-match', false).classed('search-dimmed', false)
      allLinks.classed('search-dimmed', false)
      setSearchMatchCount(0)
      return
    }
    const matches = new Set()
    allNodes.each(d => { if ((d.title || '').toLowerCase().includes(q)) matches.add(d.id) })
    setSearchMatchCount(matches.size)
    allNodes
      .classed('search-match', d => matches.has(d.id))
      .classed('search-dimmed', d => !matches.has(d.id))
    allLinks.classed('search-dimmed', l => {
      const src = typeof l.source === 'object' ? l.source.id : l.source
      const tgt = typeof l.target === 'object' ? l.target.id : l.target
      return !matches.has(src) || !matches.has(tgt)
    })
  }, [searchQuery])

  // Study path — highlights the panel's result and numbers its steps, no simulation restart.
  // Shares the rebuild effect's triggers so it re-applies after the svg is redrawn.
  useEffect(() => {
    if (!svgRef.current) return
    const allNodes = d3.select(svgRef.current).selectAll('.graph-node')
    const allLinks = d3.select(svgRef.current).selectAll('.graph-link')
    allNodes.selectAll('.graph-node-step').remove()
    if (!studyHighlight) {
      allNodes.classed('study-primary study-secondary study-warn study-dimmed', false)
      allLinks.classed('study-link study-dimmed', false)
      return
    }
    const { roles, steps, edges } = studyHighlight
    allNodes
      .classed('study-primary', d => roles.get(d.id) === 'primary')
      .classed('study-secondary', d => roles.get(d.id) === 'secondary')
      .classed('study-warn', d => roles.get(d.id) === 'warn')
      .classed('study-dimmed', d => !roles.has(d.id))
    allLinks.each(function (l) {
      const src = typeof l.source === 'object' ? l.source.id : l.source
      const tgt = typeof l.target === 'object' ? l.target.id : l.target
      const onPath = edges.has(edgeKey(src, tgt, l.relationshipId))
      d3.select(this).classed('study-link', onPath).classed('study-dimmed', !onPath)
    })
    if (!compactMode) {
      allNodes.filter(d => steps.has(d.id))
        .append('g')
        .attr('class', 'graph-node-step')
        .attr('transform', d => `translate(${-Math.round(d._r * 0.8)},${-Math.round(d._r * 0.8)})`)
        .call(g => {
          g.append('circle').attr('r', 6)
          g.append('text')
            .text(d => steps.get(d.id))
            .attr('text-anchor', 'middle')
        })
    }
  }, [studyHighlight, structureKey, tagFilter, layoutMode, compactMode])

  // ── Zoom, pan and find — for the on-canvas buttons and the keyboard ─────────
  const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

  function zoomBy(factor) {
    const svgEl = svgRef.current
    const zoom = zoomBehaviorRef.current
    if (!svgEl || !zoom) return
    d3.select(svgEl).interrupt().transition().duration(reducedMotion() ? 0 : 200).call(zoom.scaleBy, factor)
  }

  function panBy(dx, dy) {
    const svgEl = svgRef.current
    const zoom = zoomBehaviorRef.current
    if (!svgEl || !zoom) return
    const t = d3.zoomTransform(svgEl)
    d3.select(svgEl).interrupt().call(zoom.translateBy, dx / t.k, dy / t.k)
  }

  // Centres the view on the first note whose title matches the search, and selects it.
  function jumpToFirstMatch() {
    const svgEl = svgRef.current
    const zoom = zoomBehaviorRef.current
    const q = searchQuery.trim().toLowerCase()
    if (!svgEl || !zoom || !q) return
    const match = d3.select(svgEl).selectAll('.graph-node').data()
      .filter(d => d?.x != null && (d.title || '').toLowerCase().includes(q))
      .sort((a, b) => (a.title || '').toLowerCase().indexOf(q) - (b.title || '').toLowerCase().indexOf(q))[0]
    if (!match) return
    const k = Math.max(1, d3.zoomTransform(svgEl).k)
    const target = d3.zoomIdentity
      .translate(svgEl.clientWidth / 2 - match.x * k, svgEl.clientHeight / 2 - match.y * k)
      .scale(k)
    d3.select(svgEl).interrupt().transition().duration(reducedMotion() ? 0 : 450).call(zoom.transform, target)
    if (splitModeRef.current) onSelectNodeSplit?.(match)
    else onHighlightNode?.(match)
  }

  function onCanvasKeyDown(e) {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return
    const step = 80
    const keys = {
      '+': () => zoomBy(1.3), '=': () => zoomBy(1.3), '-': () => zoomBy(1 / 1.3), '_': () => zoomBy(1 / 1.3),
      '0': () => fitViewRef.current?.(),
      ArrowLeft: () => panBy(step, 0), ArrowRight: () => panBy(-step, 0),
      ArrowUp: () => panBy(0, step), ArrowDown: () => panBy(0, -step),
    }
    const action = keys[e.key]
    if (action && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault()
      action()
    }
  }

  const relTypesInUse = useMemo(() => {
    const used = new Set()
    nodes.forEach(n => (n.relationships || []).forEach(r => used.add(r.relationshipId)))
    return Object.entries(relDefs || {}).filter(([id]) => used.has(id)).map(([id, r]) => ({ ...r, id }))
  }, [nodes, relDefs])

  return (
    <div className={`graph-overlay${pendingRel ? ' graph-overlay--pending' : ''}`} ref={splitOverlayRef}>
      {pendingRel && (
        <div className="gv-pending-hint">
          Click target node to add relationship — <button onClick={() => setPendingRel(null)}>Cancel</button>
        </div>
      )}
      <div className="graph-view-header">
        <button className="btn-ghost" onClick={onClose}>← Back</button>
        <div className="graph-search-wrap">
          <input
            className="graph-search"
            type="text"
            placeholder="Find a note…"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') { e.preventDefault(); jumpToFirstMatch() }
              if (e.key === 'Escape') setSearchQuery('')
            }}
            autoComplete="off"
            aria-label="Find a note in the graph (Enter jumps to it)"
            title="Enter jumps to the first match"
          />
          {searchQuery.trim() && (
            <span className={`graph-search-count${searchMatchCount === 0 ? ' is-none' : ''}`} aria-live="polite">
              {searchMatchCount === 0 ? 'No match' : `${searchMatchCount} found`}
            </span>
          )}
        </div>
        <div className="graph-tag-dropdown" ref={tagDropdownRef}>
          <button
            className={`graph-tag-dropdown-btn${tagDropdownOpen ? ' open' : ''}`}
            onClick={() => setTagDropdownOpen(v => !v)}
          >
            {tagFilter.size === 0
              ? 'All tags'
              : tagFilter.size === 1
                ? tagsList.find(t => tagFilter.has(t.id))?.name ?? '1 tag'
                : `${tagFilter.size} tags`
            }
            <svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
              <path d={tagDropdownOpen ? 'M2 7L5 4l3 3' : 'M2 3l3 3 3-3'} />
            </svg>
          </button>
          {tagDropdownOpen && (
            <div className="graph-tag-dropdown-menu">
              <button
                className={`graph-tag-dropdown-item${tagFilter.size === 0 ? ' selected' : ''}`}
                onClick={() => setTagFilter(new Set())}
              >
                <span className="graph-tag-dropdown-check">{tagFilter.size === 0 ? '✓' : ''}</span>
                All tags
              </button>
              {tagsList.map(t => (
                <button
                  key={t.id}
                  className={`graph-tag-dropdown-item${tagFilter.has(t.id) ? ' selected' : ''}`}
                  onClick={() => toggleTag(t.id)}
                >
                  <span className="graph-tag-dropdown-check">{tagFilter.has(t.id) ? '✓' : ''}</span>
                  <span className="graph-tag-dropdown-dot" style={t.color ? { background: t.color } : undefined} />
                  {t.name}
                </button>
              ))}
            </div>
          )}
        </div>
        <button
          className={`${compactMode ? '' : 'btn-ghost'}`}
          onClick={() => setCompactMode(v => !v)}
          title="Toggle compact view"
        >
          Compact
        </button>
        <button
          className={`${splitMode ? '' : 'btn-ghost'}`}
          onClick={() => setSplitMode(v => !v)}
          title="Toggle split view"
          style={{ marginLeft: 'auto' }}
        >
          Split View
        </button>
        <select
          className="graph-view-style-select"
          value={layoutMode ?? ''}
          onChange={e => setLayoutMode(e.target.value || null)}
          title="How notes are arranged"
          aria-label="Layout"
        >
          <option value="">Layout: Natural</option>
          <option value="hierarchical">Layout: Top-down</option>
          <option value="pinnedTop">Layout: Pinned on top</option>
          <option value="radial">Layout: Around selected</option>
          <option value="tagClusters">Layout: Grouped by tag</option>
        </select>
        {layoutMode == null && (confirmRearrange ? (
          <span className="graph-rearrange-confirm" role="group" aria-label="Re-arrange the graph">
            <span>Discard your arrangement and lay it out afresh?</span>
            <button onClick={rearrange} autoFocus>Re-arrange</button>
            <button className="btn-ghost" onClick={() => setConfirmRearrange(false)}>Keep</button>
          </span>
        ) : (
          <button
            className="btn-ghost"
            onClick={() => setConfirmRearrange(true)}
            title="Lay the graph out afresh. The Natural layout is saved as you arrange it: drag a note, or focus it and press Shift+arrow keys, and it stays put."
          >
            Re-arrange
          </button>
        ))}
        <div className="graph-ego-controls">
          <button
            className={egoView ? '' : 'btn-ghost'}
            onClick={() => setEgoView(v => !v)}
            title="Show only neighborhood of selected node"
          >Neighbor View</button>
          {egoView && (
            <div className="graph-ego-hops">
              <button
                className={egoHops === 1 ? '' : 'btn-ghost'}
                onClick={() => setEgoHops(1)}
              >1</button>
              <button
                className={egoHops === 2 ? '' : 'btn-ghost'}
                onClick={() => setEgoHops(2)}
              >2</button>
            </div>
          )}
        </div>
        <button
          className={`btn-icon-header${showStudyPath ? ' btn-icon-header--active' : ''}`}
          onClick={onToggleStudyPath}
          title="Study path"
        >
          <StudyPathIcon />
          Study Path
        </button>
        {/* No handler when the AI-assisted tools are turned off in Settings. */}
        {onToggleChat && (
          <button
            className={`btn-icon-header${showChat ? ' btn-icon-header--active' : ''}`}
            onClick={onToggleChat}
            title="Assistant"
          >
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ width: 13, height: 13, flexShrink: 0 }}>
              <path d="M2.5 4L13.5 4A1 1 0 0114.5 5L14.5 11A1 1 0 0113.5 12L6 12L3.5 14L3.5 12A1 1 0 012.5 11Z" />
              <line x1="5.5" y1="7" x2="5.5" y2="7.01" /><line x1="8" y1="7" x2="8" y2="7.01" /><line x1="10.5" y1="7" x2="10.5" y2="7.01" />
            </svg>
            Assistant
          </button>
        )}
      </div>
      <div className={`graph-body${splitMode ? ' graph-body--split' : ''}`}>
        <div
          className="graph-canvas-area"
          style={splitMode ? { width: `${splitWidth}%` } : undefined}
          onKeyDown={onCanvasKeyDown}
        >
          <svg
            ref={svgRef}
            className="graph-svg"
            tabIndex={0}
            role="group"
            aria-label={`Graph of ${nodes.length} note${nodes.length === 1 ? '' : 's'}. Tab through notes; Enter opens one; Shift and the arrow keys move the focused note. Arrow keys pan, plus and minus zoom, 0 fits everything.`}
          />

          {/* What the picture means: open by default, collapsible, remembered */}
          <div className={`graph-legend${legendOpen ? ' is-open' : ''}`}>
            {legendOpen ? (
              <div className="graph-legend-panel" role="region" aria-label="Legend">
                <div className="graph-legend-head">
                  <span>Legend</span>
                  <button className="graph-legend-close" onClick={toggleLegend} aria-label="Hide legend" title="Hide legend">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
                  </button>
                </div>

                {tagsList.length > 0 && (
                  <div className="graph-legend-section">
                    <div className="graph-legend-label">Colour = tag <span className="graph-legend-sub">click to filter</span></div>
                    <div className="graph-legend-tags">
                      {tagsList.map(t => (
                        <button
                          key={t.id}
                          className={`graph-legend-tag${tagFilter.has(t.id) ? ' is-active' : ''}${tagFilter.size > 0 && !tagFilter.has(t.id) ? ' is-off' : ''}`}
                          onClick={() => toggleTag(t.id)}
                          aria-pressed={tagFilter.has(t.id)}
                        >
                          <span className="graph-legend-dot" style={t.color ? { background: t.color } : undefined} />
                          {t.name}
                        </button>
                      ))}
                      {tagFilter.size > 0 && (
                        <button className="graph-legend-tag graph-legend-clear" onClick={() => setTagFilter(new Set())}>Show all</button>
                      )}
                    </div>
                  </div>
                )}

                {relTypesInUse.length > 0 && (
                  <div className="graph-legend-section">
                    <div className="graph-legend-label">Relationships</div>
                    {relTypesInUse.map(r => (
                      <div key={r.id} className="graph-legend-row" title={r.isBidirectional ? 'Two-way: reads the same from either note' : 'One-way: points from the note it starts at'}>
                        <svg width="28" height="10" aria-hidden="true" style={{ flexShrink: 0, color: r.color || 'var(--text-2)' }}>
                          {r.isBidirectional
                            ? <line x1="1" y1="5" x2="27" y2="5" stroke="currentColor" strokeWidth="2" />
                            : <>
                                <line x1="1" y1="5" x2="21" y2="5" stroke="currentColor" strokeWidth="2" />
                                <path d="M20 1.5L27 5L20 8.5z" fill="currentColor" />
                              </>}
                        </svg>
                        <span>{r.name}{r.isBidirectional ? ' (both ways)' : ''}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="graph-legend-section graph-legend-keys">
                  <div className="graph-legend-row"><span className="graph-legend-size" aria-hidden="true"><i /><i /><i /></span>Bigger = more connections</div>
                  {!compactMode && <div className="graph-legend-row"><span className="graph-legend-num" aria-hidden="true">7</span>Number = confidence (0–10)</div>}
                </div>

                <p className="graph-legend-hint">
                  Hover to see links · Double-click to open · Right-click for more
                </p>
              </div>
            ) : (
              <button className="graph-legend-open" onClick={toggleLegend} aria-label="Show legend" title="Show legend">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5.5M12 7.5v.01" /></svg>
                Legend
              </button>
            )}
          </div>

          <div className="graph-zoom" role="group" aria-label="Zoom">
            <button onClick={() => zoomBy(1.3)} title="Zoom in (+)" aria-label="Zoom in">
              <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
            </button>
            <button onClick={() => zoomBy(1 / 1.3)} title="Zoom out (−)" aria-label="Zoom out">
              <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M5 12h14" /></svg>
            </button>
            <button onClick={() => fitViewRef.current?.()} title="Fit everything (0)" aria-label="Fit everything in view">
              <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9V5a1 1 0 011-1h4M20 9V5a1 1 0 00-1-1h-4M4 15v4a1 1 0 001 1h4M20 15v4a1 1 0 01-1 1h-4" /></svg>
            </button>
          </div>
        </div>
        {splitMode && (
          <>
            <div className="graph-split-divider" onMouseDown={onSplitDividerMouseDown} />
            <div className="graph-split-panel">
              {renderSplitPanel ? renderSplitPanel() : <p className="graph-split-empty">Select a node</p>}
            </div>
          </>
        )}
      </div>
      {contextMenu && (
        <GraphViewContextMenu
          ref={contextMenuRef}
          x={contextMenu.x}
          y={contextMenu.y}
          nodeId={contextMenu.nodeId}
          nodeData={nodes.find(n => n.id === contextMenu.nodeId)}
          edgeData={contextMenu.edgeData}
          relTypesList={relTypesList ?? []}
          tagsList={tagsListProp ?? []}
          onAddRelationship={(sourceNodeId, relTypeId) => setPendingRel({ sourceNodeId, relTypeId })}
          onAddTag={(nodeId, tagId) => onEditAddTag?.(nodeId, tagId)}
          onDeleteNode={(nodeId) => onEditDeleteNode?.(nodeId)}
          onDeleteEdge={(src, tgt, relId) => onEditDeleteEdge?.(src, tgt, relId)}
          onChangeRelType={(src, tgt, oldRelId, newRelId) => onEditChangeRelType?.(src, tgt, oldRelId, newRelId)}
          onQuickEdit={(nodeId, data) => onEditQuickEdit?.(nodeId, data)}
          nodes={nodes}
          foldersList={foldersList}
          isPinned={!!contextMenu.nodeId && pinnedNodeIds.has(contextMenu.nodeId)}
          onCreateNote={data => onCreateNote?.(data, contextMenu.graphX, contextMenu.graphY)}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  )
})

export default GraphView
