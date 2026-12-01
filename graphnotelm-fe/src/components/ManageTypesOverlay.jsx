import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import SidePanel from './SidePanel'

// Colours offered for tags and relationship types: distinct from each other and
// readable on both the dark and light page. Stored as #rrggbb, which the rest of
// the app relies on (it appends alpha to make tag backgrounds).
export const TYPE_PALETTE = [
  { name: 'Green', value: '#4ade80' },
  { name: 'Blue', value: '#60a5fa' },
  { name: 'Pink', value: '#f472b6' },
  { name: 'Yellow', value: '#facc15' },
  { name: 'Orange', value: '#fb923c' },
  { name: 'Violet', value: '#a78bfa' },
  { name: 'Teal', value: '#2dd4bf' },
  { name: 'Red', value: '#f87171' },
  { name: 'Sky', value: '#38bdf8' },
  { name: 'Purple', value: '#c084fc' },
  { name: 'Lime', value: '#a3e635' },
  { name: 'Slate', value: '#94a3b8' },
]

// The first palette colour nobody uses yet, so new types don't all look alike.
export function nextColor(usedColors) {
  const used = new Set(usedColors.filter(Boolean).map(c => c.toLowerCase()))
  const free = TYPE_PALETTE.find(c => !used.has(c.value))
  return (free ?? TYPE_PALETTE[used.size % TYPE_PALETTE.length]).value
}

// Text that turns into an input when clicked. Enter or leaving the field saves,
// Escape cancels. `allowEmpty` lets a field be cleared (the reverse name).
function EditableText({ value, onSave, placeholder, ariaLabel, className = '', allowEmpty = false, emptyLabel }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)   // Enter saves and disables the field, which fires blur; save once
  const inputRef = useRef(null)

  useEffect(() => { if (!editing) setDraft(value) }, [value, editing])
  useLayoutEffect(() => {
    if (editing) { inputRef.current?.focus(); inputRef.current?.select() }
  }, [editing])

  async function commit() {
    if (savingRef.current) return
    const next = draft.trim()
    if (next === (value || '').trim() || (!next && !allowEmpty)) {
      setEditing(false)
      setDraft(value)
      return
    }
    savingRef.current = true
    setSaving(true)
    const ok = await onSave(next)
    savingRef.current = false
    setSaving(false)
    if (ok !== false) setEditing(false)
  }

  if (editing) {
    return (
      <input
        ref={inputRef}
        className={`mt-edit-input ${className}`}
        value={draft}
        disabled={saving}
        placeholder={placeholder}
        aria-label={ariaLabel}
        onChange={e => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); commit() }
          if (e.key === 'Escape') { e.preventDefault(); setDraft(value); setEditing(false) }
        }}
      />
    )
  }
  return (
    <button
      type="button"
      className={`mt-edit-text ${className}${value ? '' : ' is-empty'}`}
      onClick={() => setEditing(true)}
      title="Click to edit"
      aria-label={`${ariaLabel}: ${value || 'not set'}. Click to edit`}
    >
      {value || emptyLabel || placeholder}
    </button>
  )
}

// A colour dot that opens a small palette (plus a custom colour) below it.
function ColorDot({ value, onChange, label }) {
  const [open, setOpen] = useState(null) // { top, left } | null
  const btnRef = useRef(null)
  const popRef = useRef(null)

  useEffect(() => {
    if (!open) return
    function onDown(e) {
      if (popRef.current?.contains(e.target) || btnRef.current?.contains(e.target)) return
      setOpen(null)
    }
    function onKey(e) { if (e.key === 'Escape') { setOpen(null); btnRef.current?.focus() } }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  function toggle() {
    if (open) { setOpen(null); return }
    const r = btnRef.current.getBoundingClientRect()
    // Fixed position, so the scrolling panel can't clip it; kept on screen.
    const width = 196
    setOpen({ top: Math.min(r.bottom + 6, window.innerHeight - 150), left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)) })
  }

  function pick(color) {
    setOpen(null)
    if (color.toLowerCase() !== (value || '').toLowerCase()) onChange(color)
  }

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className="mt-color-dot"
        style={{ '--dot': value || 'var(--border-strong)' }}
        onClick={toggle}
        aria-label={`${label} colour`}
        aria-haspopup="dialog"
        aria-expanded={!!open}
        title="Change colour"
      />
      {open && createPortal(
        <div ref={popRef} className="mt-palette" style={{ top: open.top, left: open.left }} role="dialog" aria-label={`${label} colour`}>
          <div className="mt-palette-grid">
            {TYPE_PALETTE.map(c => (
              <button
                key={c.value}
                type="button"
                className={`mt-swatch${c.value === (value || '').toLowerCase() ? ' is-active' : ''}`}
                style={{ background: c.value }}
                onClick={() => pick(c.value)}
                title={c.name}
                aria-label={c.name}
              />
            ))}
          </div>
          <label className="mt-palette-custom">
            <input type="color" value={/^#[0-9a-f]{6}$/i.test(value || '') ? value : '#888888'} onChange={e => pick(e.target.value)} />
            Custom colour…
          </label>
        </div>,
        // On <body>: the side panel slides in with a transform, which would trap a fixed popover.
        document.body,
      )}
    </>
  )
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3" />
    </svg>
  )
}

function UsageBadge({ count, unit }) {
  if (count === 0) return <span className="mt-usage is-unused" title={`No ${unit}s use this yet`}>Unused</span>
  return <span className="mt-usage">{count} {unit}{count === 1 ? '' : 's'}</span>
}

// Inline "add" row: name (+ optional reverse name) and an auto-picked colour.
function AddForm({ kind, usedColors, onCreate }) {
  const [name, setName] = useState('')
  const [inverse, setInverse] = useState('')
  const [color, setColor] = useState(null)   // null = follow the automatic pick
  const [busy, setBusy] = useState(false)
  const autoColor = nextColor(usedColors)
  const shownColor = color ?? autoColor
  const isRel = kind === 'relationship'

  async function submit(e) {
    e.preventDefault()
    if (!name.trim() || busy) return
    setBusy(true)
    const ok = await onCreate({ name: name.trim(), inverse: inverse.trim(), color: shownColor })
    setBusy(false)
    if (ok) { setName(''); setInverse(''); setColor(null) }
  }

  return (
    <form className="mt-add" onSubmit={submit}>
      <div className="mt-add-row">
        <ColorDot value={shownColor} onChange={setColor} label={isRel ? 'New relationship' : 'New tag'} />
        <input
          className="mt-add-input"
          value={name}
          onChange={e => setName(e.target.value)}
          placeholder={isRel ? 'e.g. depends on' : 'New tag name'}
          aria-label={isRel ? 'New relationship name' : 'New tag name'}
          disabled={busy}
        />
        <button type="submit" className="mt-add-btn" disabled={!name.trim() || busy}>Add</button>
      </div>
      {isRel && name.trim() && (
        <input
          className="mt-add-input mt-add-inverse"
          value={inverse}
          onChange={e => setInverse(e.target.value)}
          placeholder="Reverse name (optional), e.g. is needed by"
          aria-label="Reverse relationship name"
          disabled={busy}
        />
      )}
    </form>
  )
}

export default function ManageTypesOverlay({
  isOpen,
  tagsList,
  relTypesList,
  nodesList = [],
  onCreateTag,
  onUpdateTag,
  onDeleteTag,
  onCreateRelType,
  onUpdateRelType,
  onDeleteRelType,
  onClose,
}) {
  // How many notes carry each tag, and how many connections use each relationship.
  const { tagUse, relUse } = useMemo(() => {
    const tagUse = new Map()
    const relUse = new Map()
    for (const n of nodesList) {
      if (n.id === '__draft__') continue
      for (const t of n.tags || []) tagUse.set(t, (tagUse.get(t) || 0) + 1)
      for (const r of n.relationships || []) relUse.set(r.relationshipId, (relUse.get(r.relationshipId) || 0) + 1)
    }
    return { tagUse, relUse }
  }, [nodesList])

  return (
    <SidePanel title="Tags & relationships" onClose={onClose} isOpen={isOpen} defaultWidth={360}>
      <div className="mt-body">
        <section className="mt-section" aria-labelledby="mt-tags-title">
          <div className="mt-section-head">
            <h3 id="mt-tags-title">Tags</h3>
            <span className="mt-section-count">{tagsList.length}</span>
          </div>
          <p className="mt-explainer">Label notes by topic. Each tag's colour marks its notes in the sidebar and the graph. Click a name or colour to change it.</p>

          <ul className="mt-list">
            {tagsList.map(t => (
              <li key={t.id} className="mt-row">
                <ColorDot value={t.color} onChange={color => onUpdateTag(t.id, { color })} label={t.name} />
                <EditableText value={t.name} onSave={name => onUpdateTag(t.id, { name })} ariaLabel="Tag name" className="mt-name" />
                <UsageBadge count={tagUse.get(t.id) || 0} unit="note" />
                <button className="mt-icon-btn mt-icon-btn--danger" onClick={() => onDeleteTag(t.id)} title="Delete tag" aria-label={`Delete tag ${t.name}`}>
                  <TrashIcon />
                </button>
              </li>
            ))}
          </ul>
          {tagsList.length === 0 && <p className="mt-empty">No tags yet. Add your first one below.</p>}
          <AddForm kind="tag" usedColors={tagsList.map(t => t.color)} onCreate={onCreateTag} />
        </section>

        <section className="mt-section" aria-labelledby="mt-rels-title">
          <div className="mt-section-head">
            <h3 id="mt-rels-title">Relationships</h3>
            <span className="mt-section-count">{relTypesList.length}</span>
          </div>
          <p className="mt-explainer">How notes connect. Each one reads as a sentence from one note to another; the reverse name is how it reads the other way round.</p>

          <ul className="mt-list">
            {relTypesList.map(r => (
              <li key={r.id} className="mt-rel">
                <div className="mt-row">
                  <ColorDot value={r.color} onChange={color => onUpdateRelType(r.id, { color })} label={r.name} />
                  <EditableText value={r.name} onSave={name => onUpdateRelType(r.id, { name })} ariaLabel="Relationship name" className="mt-name" />
                  <UsageBadge count={relUse.get(r.id) || 0} unit="connection" />
                  <button className="mt-icon-btn mt-icon-btn--danger" onClick={() => onDeleteRelType(r.id)} title="Delete relationship type" aria-label={`Delete relationship ${r.name}`}>
                    <TrashIcon />
                  </button>
                </div>
                {/* How it reads, both ways */}
                <div className="mt-sentences" style={{ '--rel': r.color || 'var(--text-2)' }}>
                  <div className="mt-sentence">
                    <span className="mt-node">A</span>
                    <span className="mt-arrow" aria-hidden="true">→</span>
                    <span className="mt-verb">{r.name}</span>
                    <span className="mt-node">B</span>
                  </div>
                  <div className="mt-sentence">
                    <span className="mt-node">B</span>
                    <span className="mt-arrow" aria-hidden="true">→</span>
                    <EditableText
                      value={r.inverse || ''}
                      onSave={inverse => onUpdateRelType(r.id, { inverse })}
                      ariaLabel="Reverse name"
                      placeholder="reverse name"
                      emptyLabel="+ add reverse name"
                      allowEmpty
                      className="mt-verb"
                    />
                    <span className="mt-node">A</span>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          {relTypesList.length === 0 && <p className="mt-empty">No relationship types yet. Try "depends on" or "is part of".</p>}
          <AddForm kind="relationship" usedColors={relTypesList.map(r => r.color)} onCreate={onCreateRelType} />
        </section>
      </div>
    </SidePanel>
  )
}
