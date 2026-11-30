import { useEffect, useMemo, useState } from 'react'
import { flashcardApi } from '../api'
import CardForm from './FlashcardForm'
import {
  FLASHCARD_FILTERS, countFlashcardNotes, filterFlashcardNotes, noteReviewStatus, withCards,
} from '../utils/flashcards'
import { NEW_PER_SESSION } from '../utils/review'
import './StudyViews.css'

const EMPTY_MESSAGES = {
  all: 'No flashcards yet. Add some from a note, or pick a note under "No cards".',
  due: 'Nothing is due right now. Nice work.',
  new: 'No new cards waiting — every note with cards has been reviewed.',
  empty: 'Every note has at least one card.',
}

function formatConfidence(value) {
  return value > 0 ? Math.round(value * 10) / 10 : null
}

// Every flashcard in the graph, grouped by note — shown in place of the editor, like the table view.
export default function FlashcardsView({ graphId, selectedNodeId, onOpenNote, onReviewNote, onReviewDue, onCardsChanged, onError }) {
  const [notes, setNotes] = useState(null) // null while loading
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [sort, setSort] = useState('title')
  const [editing, setEditing] = useState(null) // { nodeId, cardId (null when adding), front, back }
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    flashcardApi.listGraph(graphId)
      .then(list => { if (!cancelled) setNotes(list) })
      .catch(err => {
        if (cancelled) return
        setNotes([])
        onError?.(err.message)
      })
    return () => { cancelled = true }
  }, [graphId]) // eslint-disable-line react-hooks/exhaustive-deps

  const counts = useMemo(() => countFlashcardNotes(notes || []), [notes])
  const visible = useMemo(
    () => filterFlashcardNotes(notes || [], { query, filter, sort }),
    [notes, query, filter, sort],
  )
  // What a session will hold: everything due, plus new notes up to the per-session limit.
  const newInSession = Math.min(counts.new, NEW_PER_SESSION)
  const reviewable = counts.due + newInSession

  function updateCards(nodeId, change) {
    setNotes(prev => prev.map(n => n.nodeId === nodeId ? withCards(n, change(n.cards)) : n))
  }

  async function run(action) {
    setBusy(true)
    try {
      await action()
      onCardsChanged?.()
    } catch (err) {
      onError?.(err.message)
    } finally {
      setBusy(false)
    }
  }

  const saveEditing = () => run(async () => {
    const { nodeId, cardId, front, back } = editing
    if (cardId) {
      const card = await flashcardApi.edit(graphId, nodeId, cardId, { front, back })
      updateCards(nodeId, cards => cards.map(c => c.id === card.id ? card : c))
    } else {
      const card = await flashcardApi.create(graphId, nodeId, { front, back })
      updateCards(nodeId, cards => [...cards, card])
    }
    setEditing(null)
  })

  const deleteCard = (nodeId, cardId) => run(async () => {
    await flashcardApi.delete(graphId, nodeId, cardId)
    updateCards(nodeId, cards => cards.filter(c => c.id !== cardId))
    if (editing?.cardId === cardId) setEditing(null)
  })

  function renderForm() {
    return (
      <CardForm
        front={editing.front}
        back={editing.back}
        onFront={v => setEditing(e => ({ ...e, front: v }))}
        onBack={v => setEditing(e => ({ ...e, back: v }))}
        onSubmit={saveEditing}
        onCancel={() => setEditing(null)}
        submitLabel={editing.cardId ? 'Save' : 'Add card'}
        busy={busy}
        autoFocus
      />
    )
  }

  function renderNote(note) {
    const status = noteReviewStatus(note)
    const addingHere = editing?.nodeId === note.nodeId && !editing.cardId
    const confidence = formatConfidence(note.confidence)
    return (
      <section key={note.nodeId} className={`fc-note${note.nodeId === selectedNodeId ? ' is-selected' : ''}`}>
        <div className="fc-note-header">
          <button className="fc-note-title" onClick={() => onOpenNote(note.nodeId)} title="Open note">
            {note.title || '(untitled)'}
          </button>
          <span className={`fc-status fc-status--${status.tone}`}>{status.label}</span>
          <span className="fc-note-meta">
            {note.cards.length} card{note.cards.length === 1 ? '' : 's'}
          </span>
          {confidence != null && (
            <span className="vt-conf fc-conf" title="Confidence">
              <span className="vt-conf-meter" aria-hidden="true"><span style={{ width: `${Math.min(100, confidence * 10)}%` }} /></span>
              {confidence}
            </span>
          )}
          <div className="fc-note-actions">
            <button className="vt-btn" onClick={() => onReviewNote({ id: note.nodeId, title: note.title })}>
              Review
            </button>
          </div>
        </div>

        <div className="fc-grid">
          {note.cards.map(card => (
            editing?.cardId === card.id ? (
              <div key={card.id} className="fc-card fc-card--editing">{renderForm()}</div>
            ) : (
              <article key={card.id} className="fc-card">
                <div className="fc-card-front">{card.front}</div>
                <div className="fc-card-back">{card.back}</div>
                <div className="fc-card-actions">
                  <button className="fc-icon-btn" title="Edit card" aria-label="Edit card" disabled={busy}
                    onClick={() => setEditing({ nodeId: note.nodeId, cardId: card.id, front: card.front, back: card.back })}>
                    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z" /></svg>
                  </button>
                  <button className="fc-icon-btn fc-icon-btn--danger" title="Delete card" aria-label="Delete card" disabled={busy}
                    onClick={() => deleteCard(note.nodeId, card.id)}>
                    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3" /></svg>
                  </button>
                </div>
              </article>
            )
          ))}
          {addingHere ? (
            <div className="fc-card fc-card--editing">{renderForm()}</div>
          ) : (
            <button
              className="fc-card fc-card--add"
              onClick={() => setEditing({ nodeId: note.nodeId, cardId: null, front: '', back: '' })}
              disabled={busy}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
              Add card
            </button>
          )}
        </div>
      </section>
    )
  }

  return (
    <div className="view-page flashcards-view">
      <div className="view-header">
        <div className="view-heading">
          <h1>Flashcards</h1>
          <p>
            {counts.cards} card{counts.cards === 1 ? '' : 's'} across {counts.all} note{counts.all === 1 ? '' : 's'}
            {reviewable > 0 && <> · <strong>{counts.due} due</strong>{newInSession > 0 ? `, ${newInSession} new` : ''} ready to review</>}
          </p>
        </div>
        <button
          className="view-primary"
          onClick={onReviewDue}
          disabled={reviewable === 0}
          title={reviewable === 0 ? 'Nothing is due' : `${counts.due} due · ${newInSession} new`}
        >
          <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 001.5.86l11-6.5a1 1 0 000-1.72l-11-6.5A1 1 0 008 5.5z" /></svg>
          {reviewable > 0 ? `Start review · ${reviewable}` : 'All caught up'}
        </button>
      </div>

      <div className="view-toolbar">
        <div className="view-tabs" role="tablist" aria-label="Filter">
          {FLASHCARD_FILTERS.map(f => (
            <button
              key={f.id}
              role="tab"
              aria-selected={filter === f.id}
              className={filter === f.id ? 'is-active' : ''}
              onClick={() => setFilter(f.id)}
            >
              {f.label}
              <span className={`view-tab-count${f.id === 'due' && counts.due > 0 ? ' is-alert' : ''}`}>{counts[f.id]}</span>
            </button>
          ))}
        </div>
        <div className="view-toolbar-right">
          <label className="view-search view-search--compact">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
            <input
              type="text"
              placeholder="Search cards"
              aria-label="Search cards"
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => { if (e.key === 'Escape') setQuery('') }}
            />
          </label>
          <select className="view-select" value={sort} onChange={e => setSort(e.target.value)} aria-label="Sort">
            <option value="title">Sort by title</option>
            <option value="due">Sort by next review</option>
          </select>
        </div>
      </div>

      <div className="fc-body">
        {notes === null
          ? <p className="view-empty">Loading…</p>
          : visible.length === 0
            ? (
              <div className="view-empty">
                <div className="view-empty-art" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><rect x="2.5" y="6.5" width="14" height="12" rx="2" /><path d="M7 3.5h12a2 2 0 012 2v10" /></svg>
                </div>
                <p>{query.trim() ? 'No cards match your search.' : EMPTY_MESSAGES[filter]}</p>
              </div>
            )
            : visible.map(renderNote)}
      </div>
    </div>
  )
}
