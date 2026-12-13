import { useState } from 'react'
import SearchSelect from './SearchSelect'

// The graph view's note form, opened from the right-click menu, for making a note or quickly
// editing one without leaving the graph: a title, an optional new link, tags and a folder, and
// when editing, the self-rating and pin.
//
// mode 'create': a new note. `linkFrom` prefills the link with the note that was right-clicked.
// mode 'edit': `note` is { id, title, tagIds, folderId, rating, pinned }; the link starts from it.
//
// onSubmit gets { title, tagIds, folderId, link, open }, plus { rating, pinned } when editing.
// link is { relationshipId, otherId, outgoing } (outgoing: this note → the other note) or null.
export default function GraphNoteForm({ mode = 'create', note = null, nodes, relTypesList, tagsList, foldersList, linkFrom = null, onSubmit, onCancel }) {
  const editing = mode === 'edit'
  const [title, setTitle] = useState(note?.title ?? '')
  const [relationshipId, setRelationshipId] = useState(linkFrom && relTypesList.length === 1 ? relTypesList[0].id : '')
  const [otherId, setOtherId] = useState(linkFrom?.id ?? '')
  const [outgoing, setOutgoing] = useState(!linkFrom)   // from a note: "that note → new note" reads naturally
  const [tagIds, setTagIds] = useState(note?.tagIds ?? [])
  const [folderId, setFolderId] = useState(note?.folderId ?? '')
  const [rating, setRating] = useState(note?.rating ?? 0)
  const [pinned, setPinned] = useState(!!note?.pinned)
  const thisLabel = editing ? 'This note' : 'New note'

  const ready = title.trim().length > 0
  const linkReady = !!(relationshipId && otherId)
  const rel = relTypesList.find(r => r.id === relationshipId)
  const otherTitle = nodes.find(n => n.id === otherId)?.title || '(untitled)'

  function submit(open) {
    if (!ready) return
    onSubmit({
      title: title.trim(),
      tagIds,
      folderId: folderId || null,
      link: linkReady ? { relationshipId, otherId, outgoing } : null,
      open,
      ...(editing && { rating, pinned }),
    })
  }

  function onKeyDown(e) {
    if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.classList.contains('gnn-title')) {
      e.preventDefault()
      submit(e.ctrlKey || e.metaKey)
    }
  }

  const newToken = <span className="gnn-token gnn-token--new">{thisLabel}</span>
  const otherSlot = linkFrom
    ? <span className="gnn-token" title={otherTitle}>{otherTitle}</span>
    : (
      <div className="gnn-slot">
        <SearchSelect value={otherId} onChange={setOtherId} placeholder="Find a note…"
          options={nodes.filter(n => n.id !== '__draft__' && n.id !== note?.id).map(n => ({ id: n.id, label: n.title || '(untitled)' }))} />
      </div>
    )

  const tagName = id => tagsList.find(t => t.id === id)?.name ?? ''
  const tagColor = id => tagsList.find(t => t.id === id)?.color

  return (
    <form className="gnn" onSubmit={e => { e.preventDefault(); submit(false) }} onKeyDown={onKeyDown} aria-label={editing ? 'Quick edit' : 'New note'}>
      <div className="gnn-head">
        {editing ? 'Quick edit' : linkFrom ? `New note linked to “${linkFrom.title || '(untitled)'}”` : 'New note here'}
      </div>

      <label className="gnn-field">
        <span>Title</span>
        <input className="gnn-title" value={title} onChange={e => setTitle(e.target.value)} placeholder="Note title" autoFocus />
      </label>

      {editing && (
        <div className="gnn-row">
          <label className="gnn-field gnn-field--grow">
            <span>Self-rating <em>{rating} / 10</em></span>
            <input type="range" min="0" max="10" step="0.5" value={rating} onChange={e => setRating(Number(e.target.value))}
              aria-valuetext={`${rating} out of 10`} />
          </label>
          <label className="gnn-check">
            <input type="checkbox" checked={pinned} onChange={e => setPinned(e.target.checked)} />
            Pinned
          </label>
        </div>
      )}

      {relTypesList.length > 0 && (
        <div className="gnn-field">
          <span>{editing ? 'Add a link' : 'Link'} <em>optional</em></span>
          {/* Reads as a sentence; Swap flips which note the link starts from. */}
          <div className="gnn-link">
            {outgoing ? newToken : otherSlot}
            <div className="gnn-slot gnn-slot--rel">
              <SearchSelect value={relationshipId} onChange={setRelationshipId} placeholder="relationship…"
                options={relTypesList.map(r => ({ id: r.id, label: r.isBidirectional ? `${r.name} (both ways)` : r.name }))} />
            </div>
            {outgoing ? otherSlot : newToken}
          </div>
          {!rel?.isBidirectional && (
            <button type="button" className="gnn-swap" onClick={() => setOutgoing(v => !v)} title="Swap which note the link starts from">
              ⇄ Swap direction
            </button>
          )}
        </div>
      )}

      {tagsList.length > 0 && (
        <div className="gnn-field">
          <span>Tags <em>optional</em></span>
          <div className="gnn-tags">
            {tagIds.map(id => (
              <span key={id} className="tag-pill gnn-tag" style={tagColor(id) ? { color: tagColor(id), borderColor: tagColor(id), background: tagColor(id) + '20' } : undefined}>
                {tagName(id)}
                <button type="button" className="pill-remove" onClick={() => setTagIds(ids => ids.filter(t => t !== id))} aria-label={`Remove tag ${tagName(id)}`}>
                  <span className="app-icon icon-close" />
                </button>
              </span>
            ))}
            {tagsList.some(t => !tagIds.includes(t.id)) && (
              <div className="gnn-slot gnn-slot--tag">
                <SearchSelect value="" onChange={id => { if (id) setTagIds(ids => [...ids, id]) }} placeholder="+ Add tag"
                  options={tagsList.filter(t => !tagIds.includes(t.id)).map(t => ({ id: t.id, label: t.name }))} />
              </div>
            )}
          </div>
        </div>
      )}

      {foldersList.length > 0 && (
        <label className="gnn-field">
          <span>Folder</span>
          <select value={folderId} onChange={e => setFolderId(e.target.value)}>
            <option value="">Unfiled</option>
            {foldersList.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>
      )}

      <div className="gnn-actions">
        <button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn-ghost" disabled={!ready} onClick={() => submit(true)}
          title={`${editing ? 'Save' : 'Create'}, then open it in the editor (Ctrl+Enter)`}>
          {editing ? 'Save & open' : 'Create & open'}
        </button>
        <button type="submit" className="gv-ctx-quick-save gnn-create" disabled={!ready}
          title={`${editing ? 'Save' : 'Create'} and stay in the graph (Enter)`}>
          {editing ? 'Save' : 'Create'}
        </button>
      </div>
    </form>
  )
}
