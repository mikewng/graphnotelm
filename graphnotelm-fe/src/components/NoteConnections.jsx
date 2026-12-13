import { forwardRef, useEffect, useMemo, useState } from 'react'
import SearchSelect from './SearchSelect'
import { STARTER_RELATIONSHIPS, isTwoWay, linkExists, linkSummary, splitLinks } from '../utils/links'
import { nextColor } from '../utils/typeColors'

const ROW_H = 40         // height of one note in the neighbourhood map
const MAP_MAX = 4        // notes shown per side before "+N more"
const GAP_W = 64         // width of the connector columns
const CHIP_CAP = 6       // notes shown per relationship before "+N more"
const FILTER_AT = 10     // links on a note before the filter box appears

function shortTitle(t, max = 34) {
  const s = t || '(untitled)'
  return s.length > max ? s.slice(0, max - 1) + '…' : s
}

// Vertical centre of row i when n rows are centred in a box of height h.
function rowY(i, n, h) {
  return (h - n * ROW_H) / 2 + i * ROW_H + ROW_H / 2
}

// Curved connectors between one side's notes and the centre, each ending in an arrowhead.
// side 'in': from the notes (left edge) to the centre; 'out': from the centre to the notes.
function Connectors({ rows, height, side }) {
  const cy = height / 2
  return (
    <svg className="lk-connectors" width={GAP_W} height={height} aria-hidden="true">
      {rows.map((r, i) => {
        if (r.toggle) return null   // the "+N more" button isn't a link
        const y = rowY(i, rows.length, height)
        const [x1, y1, x2, y2] = side === 'in' ? [0, y, GAP_W - 4, cy] : [4, cy, GAP_W, y]
        const mid = (x1 + x2) / 2
        return (
          <g key={r.key} style={{ color: r.color || 'var(--text-3)' }}>
            <path d={`M${x1},${y1} C${mid},${y1} ${mid},${y2} ${r.mutual ? x2 : x2 - 5},${y2}`} fill="none" stroke="currentColor" strokeWidth="1.6" />
            {/* A two-way link has no direction, so no arrowhead. */}
            {!r.mutual && <path d={`M${x2 - 7},${y2 - 4} L${x2},${y2} L${x2 - 7},${y2 + 4} Z`} fill="currentColor" />}
          </g>
        )
      })}
    </svg>
  )
}

// This note in the middle, notes that link to it on the left, notes it links to on the right,
// followed there by notes linked both ways (drawn without an arrowhead).
function NeighborhoodMap({ title, incoming, outgoing, both, getTitle, relOf, onNavigate, preview }) {
  // Each side shows its first few notes; "+N more" expands that side to all of them.
  const [showAll, setShowAll] = useState({ in: false, out: false })
  const side = (edges, which) => {
    const all = showAll[which]
    const rows = (all ? edges : edges.slice(0, MAP_MAX)).map(e => {
      const rel = relOf(e.relTypeId)
      return { key: `${e.id}:${e.relTypeId}`, id: e.id, title: getTitle(e.id), verb: rel.name, color: rel.color, mutual: e.mutual }
    })
    if (edges.length > MAP_MAX)
      rows.push({ key: 'toggle', toggle: which, more: all ? 0 : edges.length - MAP_MAX })
    return rows
  }
  const left = side(incoming.map(e => ({ id: e.sourceNodeId, relTypeId: e.relTypeId })), 'in')
  const right = side([
    ...outgoing.map(e => ({ id: e.targetNodeId, relTypeId: e.relTypeId })),
    ...both.map(e => ({ id: e.nodeId, relTypeId: e.relTypeId, mutual: true })),
  ], 'out')
  const height = Math.max(left.length, right.length, 1) * ROW_H

  const pill = (r, dir) => r.toggle ? (
    <button
      key={r.key}
      type="button"
      className="lk-map-more"
      onClick={() => setShowAll(prev => ({ ...prev, [r.toggle]: !prev[r.toggle] }))}
      aria-expanded={!r.more}
    >
      {r.more ? `+${r.more} more` : 'Show fewer'}
    </button>
  ) : (
    <button
      key={r.key}
      type="button"
      className={`lk-map-note lk-map-note--${dir}`}
      style={{ '--rel': r.color || 'var(--text-3)' }}
      onClick={() => onNavigate(r.id)}
      onMouseEnter={e => preview.show(r.id, e.currentTarget)}
      onMouseLeave={preview.hide}
      aria-label={dir === 'in'
        ? `${r.title} ${r.verb} this note. Open ${r.title}`
        : `This note ${r.verb} ${r.title}${r.mutual ? ', both ways' : ''}. Open ${r.title}`}
    >
      <span className="lk-map-verb">{dir === 'in' ? `${r.verb} →` : r.mutual ? `↔ ${r.verb}` : `→ ${r.verb}`}</span>
      <span className="lk-map-title">{shortTitle(r.title, 28)}</span>
    </button>
  )

  return (
    // + padding (2 × 6px) and border (2 × 1px), so the rows get the full height the connectors assume
    <div className="lk-map" style={{ height: height + 14 }} role="img" aria-label={`${incoming.length} notes link here, this note links to ${outgoing.length}${both.length ? `, ${both.length} linked both ways` : ''}`}>
      <div className="lk-map-col lk-map-col--in">
        {left.length ? left.map(r => pill(r, 'in')) : <span className="lk-map-none">Nothing links here</span>}
      </div>
      {left.length ? <Connectors rows={left} height={height} side="in" /> : <span style={{ width: GAP_W }} />}
      <div className="lk-map-center" title={title}>{shortTitle(title, 22)}</div>
      {right.length ? <Connectors rows={right} height={height} side="out" /> : <span style={{ width: GAP_W }} />}
      <div className="lk-map-col lk-map-col--out">
        {right.length ? right.map(r => pill(r, 'out')) : <span className="lk-map-none">Links to nothing yet</span>}
      </div>
    </div>
  )
}

// One direction's links, grouped by relationship: a short sentence per relationship
// followed by its notes as chips, so many links stay compact. Long groups show the first
// few notes with a "+N more" button.
function LinkGroups({ dir, edges, idKey, relOf, getTitle, onNavigate, onRemove, preview, filter, expanded, onToggleExpand }) {
  const q = filter.trim().toLowerCase()
  const groups = useMemo(() => {
    const byRel = new Map()
    for (const e of edges) {
      if (q && !getTitle(e[idKey]).toLowerCase().includes(q)) continue
      if (!byRel.has(e.relTypeId)) byRel.set(e.relTypeId, [])
      byRel.get(e.relTypeId).push(e)
    }
    return [...byRel].map(([relTypeId, items]) => ({ relTypeId, items, rel: relOf(relTypeId) }))
      .sort((x, y) => y.items.length - x.items.length || x.rel.name.localeCompare(y.rel.name))
  }, [edges, q]) // eslint-disable-line react-hooks/exhaustive-deps

  if (groups.length === 0) return null

  return groups.map(({ relTypeId, items, rel }) => {
    const groupKey = `${dir}:${relTypeId}`
    const showAll = !!q || expanded.has(groupKey)
    const shown = showAll ? items : items.slice(0, CHIP_CAP)
    const hidden = items.length - shown.length
    return (
      <div key={groupKey} className="lk-rel" style={{ '--rel': rel.color || 'var(--text-2)' }}>
        <p className="lk-rel-line">
          {dir === 'in'
            ? <><span className="lk-verb">{rel.name}</span> <span className="lk-this">this note</span></>
            : <><span className="lk-this">This note</span> <span className="lk-verb">{rel.name}</span></>}
          {items.length > 1 && <span className="lk-rel-count">{items.length}</span>}
          {dir === 'in' && rel.inverse && rel.inverse !== rel.name && <span className="lk-rel-inverse">· this note {rel.inverse} them</span>}
        </p>
        <ul className="lk-chips" aria-label={dir === 'in' ? `Notes that ${rel.name} this note` : `Notes this note ${rel.name}`}>
          {shown.map(e => {
            const nodeId = e[idKey]
            const title = getTitle(nodeId)
            return (
              <li key={`${nodeId}:${relTypeId}`} className="lk-chip">
                <button
                  type="button"
                  className="lk-chip-open"
                  onClick={() => onNavigate(nodeId)}
                  onMouseEnter={ev => preview.show(nodeId, ev.currentTarget)}
                  onMouseLeave={preview.hide}
                  title={`Open ${title}`}
                >
                  {title}
                </button>
                <button
                  type="button"
                  className="lk-chip-remove"
                  onClick={() => { preview.hide(); onRemove(e) }}
                  aria-label={dir === 'in' ? `Remove link: ${title} ${rel.name} this note` : `Remove link: this note ${rel.name} ${title}`}
                  title="Remove link"
                >
                  <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
              </li>
            )
          })}
          {!q && (hidden > 0 || (expanded.has(groupKey) && items.length > CHIP_CAP)) && (
            <li>
              <button type="button" className="lk-more" onClick={() => onToggleExpand(groupKey)} aria-expanded={hidden === 0}>
                {hidden > 0 ? `+${hidden} more` : 'Show less'}
              </button>
            </li>
          )}
        </ul>
      </div>
    )
  })
}

// Shown while the notegraph has no relationship types: a link needs one, so offer a few to
// start from rather than sending a new user off to the settings panel first.
export function StarterTypes({ relTypesList, onCreateRelType, intro = true }) {
  const [busy, setBusy] = useState(false)
  async function add(starter) {
    if (busy || !onCreateRelType) return
    setBusy(true)
    await onCreateRelType({ ...starter, color: nextColor(relTypesList.map(r => r.color)) })
    setBusy(false)
  }
  return (
    <div className="lk-starters">
      {intro && (
        <p className="lk-empty">
          A link joins two notes with a relationship, like “Variables <b>is a prerequisite of</b> Functions”.
          Add one of these to start, or make your own under ⋯ › Tags &amp; relationships.
        </p>
      )}
      {onCreateRelType && (
        <div className="lk-starter-row">
          {STARTER_RELATIONSHIPS.map(s => (
            <button key={s.name} type="button" className="lk-swap" disabled={busy} onClick={() => add(s)}
              title={s.isBidirectional ? 'Reads the same both ways' : `One way; read backwards it's “${s.inverse}”`}>
              <span aria-hidden="true">{s.isBidirectional ? '↔' : '→'}</span> {s.name}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// The "Linked notes" section under a note.
const NoteConnections = forwardRef(function NoteConnections({
  graph,
  selectedNodeId,
  nodeTitle,
  isDraft,
  outgoing,
  incoming,
  nodesList,
  relTypesList,
  connTarget, setConnTarget,
  connRelType, setConnRelType,
  connInverseTarget, setConnInverseTarget,
  connInverseRelType, setConnInverseRelType,
  direction, setDirection,
  onAddConnection,
  onAddInverseConnection,
  onRemoveConnection,
  onRemoveIncoming,
  onCreateRelType,
  onNavigate,
  preview,
  open,
  onToggle,
}, ref) {
  const [filter, setFilter] = useState('')
  const [expanded, setExpanded] = useState(() => new Set())
  useEffect(() => { setFilter(''); setExpanded(new Set()) }, [selectedNodeId])
  function toggleExpand(key) {
    setExpanded(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const getTitle = nodeId => graph.nodes?.[nodeId]?.title || '(untitled)'
  const relOf = relTypeId => {
    const rel = graph.relationships?.[relTypeId]
    return { name: rel?.name || 'links to', inverse: rel?.inverse || '', color: rel?.color || '' }
  }
  const thisTitle = nodeTitle || 'This note'

  // One-way links by direction, and two-way links in a list of their own.
  const split = useMemo(() => splitLinks(outgoing, incoming, graph.relationships), [outgoing, incoming, graph.relationships])

  const isOut = direction === 'out'
  const pickedRel = isOut ? connRelType : connInverseRelType
  const pickedNote = isOut ? connTarget : connInverseTarget
  const pickedTwoWay = isTwoWay(graph.relationships, pickedRel)

  // Links as the builder should see them: a draft's links, both ways, aren't in the graph yet.
  const linkNodes = useMemo(() => {
    const nodes = {
      ...graph.nodes,
      [selectedNodeId]: { relationships: outgoing.map(e => ({ targetNodeId: e.targetNodeId, relationshipId: e.relTypeId })) },
    }
    for (const e of incoming) {
      const source = nodes[e.sourceNodeId]
      nodes[e.sourceNodeId] = { ...source, relationships: [...(source?.relationships || []), { targetNodeId: selectedNodeId, relationshipId: e.relTypeId }] }
    }
    return nodes
  }, [graph.nodes, selectedNodeId, outgoing, incoming])

  const relOptions = relTypesList.map(r => ({ id: r.id, label: r.isBidirectional ? `${r.name} (both ways)` : r.name }))
  // Once a relationship is picked, leave out notes already linked to this one that way.
  const candidates = linked => nodesList
    .filter(n => n.id !== selectedNodeId && n.id !== '__draft__' && !(pickedRel && linked(n.id)))
    .map(n => ({ id: n.id, label: n.title || '(untitled)' }))
  const targetOptions = candidates(nid => linkExists(linkNodes, selectedNodeId, nid, pickedRel, graph.relationships))
  const sourceOptions = candidates(nid => linkExists(linkNodes, nid, selectedNodeId, pickedRel, graph.relationships))

  const ready = !!(pickedRel && pickedNote)
  const previewText = ready
    ? (isOut
      ? `“${thisTitle}” ${relOf(pickedRel).name} “${getTitle(pickedNote)}”`
      : `“${getTitle(pickedNote)}” ${relOf(pickedRel).name} “${thisTitle}”`) + (pickedTwoWay ? ', both ways' : '')
    : null

  function swap() {
    // Carry the choices across so flipping the direction doesn't lose them, unless the
    // note can't be used that way round (it already links in that direction).
    if (isOut) {
      setConnInverseTarget(sourceOptions.some(o => o.id === connTarget) ? connTarget : '')
      setConnInverseRelType(connRelType)
      setConnTarget(''); setConnRelType('')
    } else {
      setConnTarget(targetOptions.some(o => o.id === connInverseTarget) ? connInverseTarget : '')
      setConnRelType(connInverseRelType)
      setConnInverseTarget(''); setConnInverseRelType('')
    }
    setDirection(isOut ? 'in' : 'out')
  }

  const total = split.out.length + split.in.length + split.both.length
  const matches = (list, idKey) => list.some(e => getTitle(e[idKey]).toLowerCase().includes(filter.trim().toLowerCase()))

  return (
    <section className="doc-section lk" ref={ref} aria-labelledby="lk-title">
      <button type="button" className="doc-section-toggle" onClick={onToggle} aria-expanded={open}>
        <span className={`doc-section-chevron${open ? ' open' : ''}`} aria-hidden="true">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M7 10l5 5 5-5" /></svg>
        </span>
        <span className="doc-section-title" id="lk-title">Linked notes</span>
        <span className="lk-summary">
          {total === 0 ? 'None yet' : linkSummary(split)}
        </span>
      </button>

      {open && (
        <div className="doc-section-body lk-body">
          {total > 0 && (
            <NeighborhoodMap
              title={thisTitle}
              incoming={split.in}
              outgoing={split.out}
              both={split.both}
              getTitle={getTitle}
              relOf={relOf}
              onNavigate={onNavigate}
              preview={preview}
            />
          )}

          {total > FILTER_AT && (
            <label className="lk-filter">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
              <input
                value={filter}
                onChange={e => setFilter(e.target.value)}
                onKeyDown={e => { if (e.key === 'Escape') setFilter('') }}
                placeholder={`Filter ${total} linked notes`}
                aria-label="Filter linked notes by title"
              />
            </label>
          )}

          <div className="lk-lists">
            <div className="lk-group">
              <h4 className="lk-group-title">
                <span className="lk-dir lk-dir--out" aria-hidden="true">→</span>
                From this note <span className="lk-count">{split.out.length}</span>
              </h4>
              {split.out.length === 0
                ? <p className="lk-empty">This note doesn't link to anything yet.</p>
                : <LinkGroups dir="out" edges={split.out} idKey="targetNodeId" relOf={relOf} getTitle={getTitle} onNavigate={onNavigate} preview={preview} filter={filter} expanded={expanded} onToggleExpand={toggleExpand}
                    onRemove={e => onRemoveConnection(e.targetNodeId, e.relTypeId)} />}
              {filter && split.out.length > 0 && !matches(split.out, 'targetNodeId') && (
                <p className="lk-empty">No matches.</p>
              )}
            </div>

            <div className="lk-group">
              <h4 className="lk-group-title">
                <span className="lk-dir lk-dir--in" aria-hidden="true">←</span>
                To this note <span className="lk-count">{split.in.length}</span>
              </h4>
              {split.in.length === 0
                ? <p className="lk-empty">No other note links here yet.</p>
                : <LinkGroups dir="in" edges={split.in} idKey="sourceNodeId" relOf={relOf} getTitle={getTitle} onNavigate={onNavigate} preview={preview} filter={filter} expanded={expanded} onToggleExpand={toggleExpand}
                    onRemove={e => onRemoveIncoming(e.sourceNodeId, e.relTypeId)} />}
              {filter && split.in.length > 0 && !matches(split.in, 'sourceNodeId') && (
                <p className="lk-empty">No matches.</p>
              )}
            </div>

            {split.both.length > 0 && (
              <div className="lk-group">
                <h4 className="lk-group-title">
                  <span className="lk-dir lk-dir--both" aria-hidden="true">↔</span>
                  Both ways <span className="lk-count">{split.both.length}</span>
                </h4>
                {/* A two-way link is stored on the note it was made from, so remove it there. */}
                <LinkGroups dir="both" edges={split.both} idKey="nodeId" relOf={relOf} getTitle={getTitle} onNavigate={onNavigate} preview={preview} filter={filter} expanded={expanded} onToggleExpand={toggleExpand}
                  onRemove={e => e.ownedHere ? onRemoveConnection(e.nodeId, e.relTypeId) : onRemoveIncoming(e.nodeId, e.relTypeId)} />
                {filter && !matches(split.both, 'nodeId') && <p className="lk-empty">No matches.</p>}
              </div>
            )}
          </div>

          {/* Build the link as a sentence; Swap flips which note it starts from. */}
          <div className="lk-builder" role="group" aria-labelledby="lk-builder-title">
            <h4 className="lk-group-title" id="lk-builder-title">Add a link</h4>
            {relTypesList.length === 0 ? (
              <StarterTypes relTypesList={relTypesList} onCreateRelType={onCreateRelType} />
            ) : (
              <>
                <div className="lk-sentence">
                  {isOut ? (
                    <span className="lk-this-token" title={thisTitle}>{shortTitle(thisTitle, 24)}</span>
                  ) : (
                    <div className="lk-slot">
                      <SearchSelect key="in-source" value={connInverseTarget} onChange={setConnInverseTarget} options={sourceOptions} placeholder="Find a note…" />
                    </div>
                  )}
                  <div className="lk-slot lk-slot--rel">
                    <SearchSelect key={isOut ? 'out-rel' : 'in-rel'} value={pickedRel} onChange={isOut ? setConnRelType : setConnInverseRelType} options={relOptions} placeholder="relationship…" />
                  </div>
                  {isOut ? (
                    <div className="lk-slot">
                      <SearchSelect key="out-target" value={connTarget} onChange={setConnTarget} options={targetOptions} placeholder="Find a note…" />
                    </div>
                  ) : (
                    <span className="lk-this-token" title={thisTitle}>{shortTitle(thisTitle, 24)}</span>
                  )}
                </div>
                <div className="lk-builder-foot">
                  {/* Direction only matters for one-way relationships. */}
                  {!pickedTwoWay && (
                    <button type="button" className="lk-swap" onClick={swap} title="Swap which note the link starts from">
                      <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5" /></svg>
                      Swap direction
                    </button>
                  )}
                  <span className="lk-preview" aria-live="polite">
                    {previewText || (pickedTwoWay
                      ? 'Pick the note to link. This relationship reads the same both ways.'
                      : isOut ? 'Pick how this note relates, then the note it points to.' : 'Pick the note that points here, then how it relates.')}
                  </span>
                  <button
                    type="button"
                    className="lk-add"
                    disabled={!ready}
                    onClick={isOut ? onAddConnection : onAddInverseConnection}
                  >
                    Add link
                  </button>
                </div>
                {isDraft && <p className="lk-empty">Links are saved when you create the note.</p>}
              </>
            )}
          </div>
        </div>
      )}
    </section>
  )
})

export default NoteConnections
