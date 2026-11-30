import { useState, useMemo } from 'react'
import SearchSelect from './SearchSelect'
import { displayConfidence } from '../utils/review'
import './StudyViews.css'

// Table view over all nodes in a graph — supports multi-select for bulk
// tag assignment, and per-node tag removal via the bulk delete endpoint.
// Built so additional bulk-action columns/toolbar groups can be dropped in later.

const COLUMNS = [
  { id: 'title', label: 'Title' },
  { id: 'folder', label: 'Folder' },
  { id: 'links', label: 'Links', numeric: true, title: 'Connections to and from other notes' },
  { id: 'confidence', label: 'Confidence', numeric: true },
]

function formatConfidence(value) {
  if (value == null) return null
  return Math.round(value * 10) / 10
}

function SortArrow({ dir }) {
  return (
    <svg className={`vt-sort-arrow${dir ? ' is-on' : ''}`} viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {dir === 'desc' ? <path d="M12 5v14M6 13l6 6 6-6" /> : <path d="M12 19V5M6 11l6-6 6 6" />}
    </svg>
  )
}

export default function NodeTableView({
  nodesList,
  tagsList,
  tagDefs,
  folderDefs = {},
  pinnedNodeIds = new Set(),
  onOpenNote,
  onAddTagToNodes,
  onRemoveTagFromNodes,
  onSetPinnedMany,
  onRequestConfirm,
}) {
  const [search, setSearch] = useState('')
  const [selectedNodeIds, setSelectedNodeIds] = useState(new Set())
  const [tagsToDelete, setTagsToDelete] = useState(new Map()) // tagId -> Set(nodeId)
  const [addTagId, setAddTagId] = useState('')
  const [busy, setBusy] = useState(false)
  const [sort, setSort] = useState({ by: 'title', dir: 'asc' })

  // Links in and out of each note, counted once for the whole table.
  const linkCounts = useMemo(() => {
    const counts = new Map()
    for (const n of nodesList) {
      for (const r of n.relationships || []) {
        counts.set(n.id, (counts.get(n.id) || 0) + 1)
        counts.set(r.targetNodeId, (counts.get(r.targetNodeId) || 0) + 1)
      }
    }
    return counts
  }, [nodesList])

  const allNotes = useMemo(() => nodesList.filter(n => n.id !== '__draft__'), [nodesList])

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = q ? allNotes.filter(n => (n.title || '').toLowerCase().includes(q)) : [...allNotes]
    const folderName = n => (n.folderId && folderDefs[n.folderId]?.name) || ''
    const value = {
      title: n => (n.title || '').toLowerCase(),
      folder: n => folderName(n).toLowerCase(),
      links: n => linkCounts.get(n.id) || 0,
      confidence: n => displayConfidence(n) ?? -1,
    }[sort.by]
    const dir = sort.dir === 'asc' ? 1 : -1
    return list.sort((a, b) => {
      const va = value(a)
      const vb = value(b)
      if (va < vb) return -dir
      if (va > vb) return dir
      return (a.title || '').localeCompare(b.title || '')
    })
  }, [allNotes, search, sort, folderDefs, linkCounts])

  const tagDeleteCount = useMemo(
    () => [...tagsToDelete.values()].reduce((sum, set) => sum + set.size, 0),
    [tagsToDelete]
  )

  const allSelected = rows.length > 0 && rows.every(n => selectedNodeIds.has(n.id))
  const someSelected = !allSelected && rows.some(n => selectedNodeIds.has(n.id))

  function sortBy(column) {
    setSort(prev => prev.by === column
      ? { by: column, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
      : { by: column, dir: column === 'title' || column === 'folder' ? 'asc' : 'desc' })
  }

  function toggleSelectAll() {
    setSelectedNodeIds(prev => {
      if (allSelected) return new Set()
      const next = new Set(prev)
      rows.forEach(n => next.add(n.id))
      return next
    })
  }

  function toggleSelectNode(nodeId) {
    setSelectedNodeIds(prev => {
      const next = new Set(prev)
      if (next.has(nodeId)) next.delete(nodeId)
      else next.add(nodeId)
      return next
    })
  }

  function toggleTagForDeletion(nodeId, tagId) {
    setTagsToDelete(prev => {
      const next = new Map(prev)
      const set = new Set(next.get(tagId) || [])
      if (set.has(nodeId)) set.delete(nodeId)
      else set.add(nodeId)
      if (set.size === 0) next.delete(tagId)
      else next.set(tagId, set)
      return next
    })
  }

  async function handleAddTag() {
    if (!addTagId || selectedNodeIds.size === 0 || busy) return
    setBusy(true)
    try {
      await onAddTagToNodes(addTagId, [...selectedNodeIds])
      setAddTagId('')
      // Selection is preserved intentionally so more tags can be added.
    } finally {
      setBusy(false)
    }
  }

  function handleDeleteTagsClick() {
    if (tagDeleteCount === 0 || busy) return
    const tagNames = [...tagsToDelete.keys()].map(tagId => tagDefs[tagId]?.name || 'tag')
    onRequestConfirm({
      title: 'Remove tags',
      message: `Remove ${tagDeleteCount} tag assignment${tagDeleteCount === 1 ? '' : 's'} (${tagNames.join(', ')}) from these notes?`,
      confirmLabel: 'Remove',
      danger: true,
      onConfirm: async () => {
        setBusy(true)
        try {
          for (const [tagId, nodeIdSet] of tagsToDelete) {
            await onRemoveTagFromNodes(tagId, [...nodeIdSet])
          }
          setTagsToDelete(new Map())
        } finally {
          setBusy(false)
        }
      },
    })
  }

  async function handlePinSelected(isPinned) {
    if (selectedNodeIds.size === 0 || busy) return
    setBusy(true)
    try {
      await onSetPinnedMany([...selectedNodeIds], isPinned)
    } finally {
      setBusy(false)
    }
  }

  const tagOptions = tagsList.map(t => ({ id: t.id, label: t.name }))
  const selectedCount = selectedNodeIds.size

  return (
    <div className="view-page table-view">
      <div className="view-header">
        <div className="view-heading">
          <h1>All notes</h1>
          <p>{allNotes.length} {allNotes.length === 1 ? 'note' : 'notes'} · select rows to tag or pin them together, click a tag to mark it for removal</p>
        </div>
        <label className="view-search">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
          <input
            type="text"
            placeholder="Filter by title"
            aria-label="Filter notes by title"
            value={search}
            onChange={e => setSearch(e.target.value)}
            onKeyDown={e => { if (e.key === 'Escape') setSearch('') }}
          />
        </label>
      </div>

      {/* Bulk actions only show once there's something to act on */}
      {(selectedCount > 0 || tagDeleteCount > 0) && (
        <div className="vt-actionbar" role="region" aria-label="Bulk actions">
          {selectedCount > 0 && (
            <>
              <span className="vt-actionbar-count">{selectedCount} selected</span>
              <div className="vt-actionbar-group">
                <SearchSelect
                  value={addTagId}
                  onChange={setAddTagId}
                  options={tagOptions}
                  placeholder={tagOptions.length ? 'Choose a tag…' : 'No tags yet'}
                />
                <button className="vt-btn vt-btn--primary" onClick={handleAddTag} disabled={!addTagId || busy}>
                  Add tag
                </button>
              </div>
              <span className="vt-actionbar-sep" aria-hidden="true" />
              <button className="vt-btn" onClick={() => handlePinSelected(true)} disabled={busy}>Pin</button>
              <button className="vt-btn" onClick={() => handlePinSelected(false)} disabled={busy}>Unpin</button>
              <button className="vt-btn vt-btn--quiet" onClick={() => setSelectedNodeIds(new Set())}>Clear selection</button>
            </>
          )}
          {tagDeleteCount > 0 && (
            <div className="vt-actionbar-group vt-actionbar-right">
              <button className="vt-btn vt-btn--quiet" onClick={() => setTagsToDelete(new Map())} disabled={busy}>Unmark</button>
              <button className="vt-btn vt-btn--danger" onClick={handleDeleteTagsClick} disabled={busy}>
                Remove {tagDeleteCount} tag{tagDeleteCount === 1 ? '' : 's'}
              </button>
            </div>
          )}
        </div>
      )}

      <div className="vt-scroll">
        <table className="vt-table">
          <thead>
            <tr>
              <th className="vt-col-check">
                <input
                  type="checkbox"
                  className="vt-checkbox"
                  checked={allSelected}
                  ref={el => { if (el) el.indeterminate = someSelected }}
                  onChange={toggleSelectAll}
                  aria-label={allSelected ? 'Deselect all' : 'Select all'}
                />
              </th>
              {COLUMNS.map(col => {
                const active = sort.by === col.id
                return (
                  <th
                    key={col.id}
                    className={`vt-col-${col.id}${col.numeric ? ' is-numeric' : ''}`}
                    aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                  >
                    <button className={`vt-sort${active ? ' is-active' : ''}`} onClick={() => sortBy(col.id)} title={col.title || `Sort by ${col.label.toLowerCase()}`}>
                      {col.label}
                      <SortArrow dir={active ? sort.dir : null} />
                    </button>
                  </th>
                )
              })}
              <th className="vt-col-tags">Tags</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(n => {
              const selected = selectedNodeIds.has(n.id)
              const folder = n.folderId ? folderDefs[n.folderId] : null
              const links = linkCounts.get(n.id) || 0
              const confidence = formatConfidence(displayConfidence(n))
              const primaryTag = (n.tags || [])[0]
              return (
                <tr
                  key={n.id}
                  className={selected ? 'is-selected' : ''}
                  onClick={() => toggleSelectNode(n.id)}
                >
                  <td className="vt-col-check">
                    <input
                      type="checkbox"
                      className="vt-checkbox"
                      checked={selected}
                      onChange={() => toggleSelectNode(n.id)}
                      onClick={e => e.stopPropagation()}
                      aria-label={`Select ${n.title || 'untitled note'}`}
                    />
                  </td>
                  <td className="vt-col-title">
                    <span className="vt-title-cell">
                      <span className="vt-dot" style={primaryTag && tagDefs[primaryTag]?.color ? { background: tagDefs[primaryTag].color } : undefined} />
                      <button
                        className="vt-title"
                        onClick={e => { e.stopPropagation(); onOpenNote?.(n.id) }}
                        title="Open note"
                      >
                        {n.title || '(untitled)'}
                      </button>
                      {pinnedNodeIds.has(n.id) && (
                        <span className="vt-pin" title="Pinned">
                          <svg viewBox="0 0 16 16" fill="currentColor" width="12" height="12" aria-label="Pinned">
                            <path d="M9.828.722a.5.5 0 0 1 .354.146l4.95 4.95a.5.5 0 0 1 0 .707c-.48.48-1.072.588-1.503.588-.177 0-.335-.018-.46-.039l-3.134 3.134a5.927 5.927 0 0 1 .16 1.013c.046.702-.032 1.687-.72 2.375a.5.5 0 0 1-.707 0l-2.829-2.828-3.182 3.182c-.195.195-1.219.902-1.414.707-.195-.195.512-1.22.707-1.414l3.182-3.182-2.828-2.829a.5.5 0 0 1 0-.707c.688-.688 1.673-.767 2.375-.72a5.922 5.922 0 0 1 1.013.16l3.134-3.133a2.772 2.772 0 0 1-.04-.461c0-.43.108-1.022.589-1.503a.5.5 0 0 1 .353-.146z"/>
                          </svg>
                        </span>
                      )}
                    </span>
                  </td>
                  <td className="vt-col-folder">
                    {folder
                      ? <span className="vt-folder"><span className="vt-folder-swatch" style={folder.color ? { background: folder.color } : undefined} />{folder.name}</span>
                      : <span className="vt-muted">—</span>}
                  </td>
                  <td className="vt-col-links is-numeric">{links || <span className="vt-muted">0</span>}</td>
                  <td className="vt-col-confidence is-numeric">
                    {confidence != null ? (
                      <span className="vt-conf">
                        <span className="vt-conf-meter" aria-hidden="true"><span style={{ width: `${Math.min(100, Math.max(0, confidence * 10))}%` }} /></span>
                        {confidence}
                      </span>
                    ) : <span className="vt-muted">—</span>}
                  </td>
                  <td className="vt-col-tags">
                    <div className="vt-tags">
                      {(n.tags || []).map(tagId => {
                        const tag = tagDefs[tagId]
                        const marked = tagsToDelete.get(tagId)?.has(n.id)
                        return (
                          <button
                            key={tagId}
                            className={`vt-tag${marked ? ' is-marked' : ''}`}
                            style={!marked && tag?.color ? { borderColor: tag.color, color: tag.color, background: tag.color + '1a' } : undefined}
                            onClick={e => { e.stopPropagation(); toggleTagForDeletion(n.id, tagId) }}
                            title={marked ? 'Marked for removal — click to keep' : 'Click to mark for removal'}
                          >
                            {tag?.name || 'tag'}
                          </button>
                        )
                      })}
                      {(n.tags || []).length === 0 && <span className="vt-muted">—</span>}
                    </div>
                  </td>
                </tr>
              )
            })}
            {rows.length === 0 && (
              <tr className="vt-empty-row">
                <td colSpan={6} className="vt-empty">
                  {search.trim() ? `No notes match “${search.trim()}”.` : 'No notes yet.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
