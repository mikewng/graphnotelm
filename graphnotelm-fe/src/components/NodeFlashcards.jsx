import { useEffect, useId, useRef, useState } from 'react'
import { flashcardApi } from '../api'
import CardForm from './FlashcardForm'

const HIDE_ANSWERS_KEY = 'graphnotelm:hideFlashcardAnswers'

function Icon({ name }) {
  const paths = {
    edit: <path d="M4 20h4L19 9l-4-4L4 16z M13.5 6.5l4 4" />,
    trash: <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3" />,
    plus: <path d="M12 5v14M5 12h14" />,
    play: <path d="M8 5.5v13a1 1 0 001.5.86l11-6.5a1 1 0 000-1.72l-11-6.5A1 1 0 008 5.5z" fill="currentColor" />,
    eye: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="3" /></>,
    eyeOff: <><path d="M3 3l18 18M10.6 5.6A9.7 9.7 0 0112 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 01-3 3.8M6.2 6.7C3.9 8.4 2.5 12 2.5 12S6 18.5 12 18.5c1.6 0 3-.4 4.2-1" /><path d="M9.9 9.9a3 3 0 004.2 4.2" /></>,
  }
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  )
}

// The flashcards under a note in the editor: read them, quiz yourself with the
// answers hidden, and add, edit or delete cards without leaving the note.
// onCountChange gets the number of cards (null while they load), for the note's Flashcards button.
export default function NodeFlashcards({ graphId, nodeId, onError, onCardsChanged, onReview, onCountChange }) {
  const [cards, setCards] = useState(null) // null while loading
  const [front, setFront] = useState('')
  const [back, setBack] = useState('')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(null) // { id, front, back } | null
  const [confirmingDelete, setConfirmingDelete] = useState(null) // card id
  const [revealed, setRevealed] = useState(() => new Set()) // card ids shown while answers are hidden
  const [hideAnswers, setHideAnswers] = useState(() => localStorage.getItem(HIDE_ANSWERS_KEY) === 'true')
  const [busy, setBusy] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const addFrontRef = useRef(null)
  const addButtonRef = useRef(null)
  const headingId = useId()

  useEffect(() => {
    let cancelled = false
    setCards(null)
    setAdding(false)
    setEditing(null)
    setConfirmingDelete(null)
    flashcardApi.list(graphId, nodeId)
      .then(list => { if (!cancelled) setCards(list) })
      .catch(err => {
        if (cancelled) return
        setCards([])
        onError?.(err.message)
      })
    return () => { cancelled = true }
  }, [graphId, nodeId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { onCountChange?.(cards ? cards.length : null) }, [cards]) // eslint-disable-line react-hooks/exhaustive-deps

  async function run(action) {
    setBusy(true)
    try {
      await action()
      onCardsChanged?.()
      return true
    } catch (err) {
      onError?.(err.message)
      return false
    } finally {
      setBusy(false)
    }
  }

  const handleAdd = () => run(async () => {
    const card = await flashcardApi.create(graphId, nodeId, { front, back })
    setCards(prev => [...(prev || []), card])
    setFront('')
    setBack('')
    setAnnouncement(`Card ${(cards?.length || 0) + 1} added.`)
    // Ready for the next one
    requestAnimationFrame(() => addFrontRef.current?.focus())
  })

  const handleSaveEdit = () => run(async () => {
    const card = await flashcardApi.edit(graphId, nodeId, editing.id, { front: editing.front, back: editing.back })
    setCards(prev => prev.map(c => c.id === card.id ? card : c))
    setEditing(null)
    setAnnouncement('Card saved.')
  })

  const handleDelete = cardId => run(async () => {
    await flashcardApi.delete(graphId, nodeId, cardId)
    setCards(prev => prev.filter(c => c.id !== cardId))
    if (editing?.id === cardId) setEditing(null)
    setConfirmingDelete(null)
    setAnnouncement('Card deleted.')
    requestAnimationFrame(() => addButtonRef.current?.focus())
  })

  function toggleHideAnswers() {
    const next = !hideAnswers
    setHideAnswers(next)
    setRevealed(new Set())
    localStorage.setItem(HIDE_ANSWERS_KEY, String(next))
  }

  function toggleReveal(cardId) {
    setRevealed(prev => {
      const next = new Set(prev)
      if (next.has(cardId)) next.delete(cardId)
      else next.add(cardId)
      return next
    })
  }

  function cancelAdd() {
    setAdding(false)
    setFront('')
    setBack('')
    requestAnimationFrame(() => addButtonRef.current?.focus())
  }

  const count = cards?.length ?? 0
  // With no cards yet, the form is the main thing to do here, so it's shown straight away.
  const showAddForm = cards !== null && (adding || count === 0)

  return (
    <div className="nfc" role="group" aria-labelledby={headingId}>
      <div className="nfc-head">
        <h3 id={headingId} className="nfc-title">
          Flashcards
          {cards !== null && <span className="nfc-count">{count}</span>}
        </h3>
        <div className="nfc-head-actions">
          {count > 0 && (
            <button
              type="button"
              className={`flashcard-btn flashcard-btn--quiet${hideAnswers ? ' is-on' : ''}`}
              onClick={toggleHideAnswers}
              aria-pressed={hideAnswers}
              title="Hide the answers to quiz yourself"
            >
              <Icon name={hideAnswers ? 'eyeOff' : 'eye'} />
              {hideAnswers ? 'Answers hidden' : 'Hide answers'}
            </button>
          )}
          <button
            type="button"
            className="flashcard-btn"
            onClick={onReview}
            title="Review this note now, through a card, or from its own text if it has none"
          >
            <Icon name="play" />
            Review this note
          </button>
        </div>
      </div>

      <p className="sr-only" role="status" aria-live="polite">{announcement}</p>

      {cards === null ? (
        <p className="nfc-empty" role="status">Loading flashcards…</p>
      ) : (
        <>
          {count === 0 && (
            <p className="nfc-empty">
              Write a question and its answer to quiz yourself on this note. Notes with cards join your review queue, and each review updates the note's confidence.
            </p>
          )}

          {count > 0 && (
            <ol className="nfc-list">
              {cards.map((card, i) => {
                const isEditing = editing?.id === card.id
                const answerHidden = hideAnswers && !revealed.has(card.id)
                return (
                  <li key={card.id} className={`nfc-card${isEditing ? ' is-editing' : ''}`}>
                    {isEditing ? (
                      <CardForm
                        front={editing.front}
                        back={editing.back}
                        onFront={v => setEditing(e => ({ ...e, front: v }))}
                        onBack={v => setEditing(e => ({ ...e, back: v }))}
                        onSubmit={handleSaveEdit}
                        onCancel={() => setEditing(null)}
                        submitLabel="Save card"
                        title={`Edit card ${i + 1}`}
                        busy={busy}
                        autoFocus
                      />
                    ) : (
                      <>
                        <span className="nfc-num" aria-hidden="true">{i + 1}</span>
                        <dl className="nfc-sides">
                          <dt className="sr-only">Question</dt>
                          <dd className="nfc-front">{card.front}</dd>
                          <dt className="sr-only">Answer</dt>
                          <dd className="nfc-back">
                            {answerHidden ? (
                              <button type="button" className="nfc-reveal" onClick={() => toggleReveal(card.id)}>
                                Show answer
                              </button>
                            ) : (
                              <>
                                {card.back}
                                {hideAnswers && (
                                  <button type="button" className="nfc-reveal nfc-reveal--hide" onClick={() => toggleReveal(card.id)}>
                                    Hide
                                  </button>
                                )}
                              </>
                            )}
                          </dd>
                        </dl>
                        {confirmingDelete === card.id ? (
                          <div className="nfc-confirm" role="group" aria-label={`Delete card ${i + 1}?`}>
                            <span>Delete this card?</span>
                            <button type="button" className="flashcard-btn flashcard-btn--quiet" onClick={() => setConfirmingDelete(null)} autoFocus>Keep</button>
                            <button type="button" className="flashcard-btn flashcard-btn--danger" onClick={() => handleDelete(card.id)} disabled={busy}>Delete</button>
                          </div>
                        ) : (
                          <div className="nfc-actions">
                            <button
                              type="button"
                              className="nfc-icon-btn"
                              onClick={() => { setConfirmingDelete(null); setEditing({ id: card.id, front: card.front, back: card.back }) }}
                              disabled={busy}
                              aria-label={`Edit card ${i + 1}`}
                              title="Edit"
                            >
                              <Icon name="edit" />
                            </button>
                            <button
                              type="button"
                              className="nfc-icon-btn nfc-icon-btn--danger"
                              onClick={() => setConfirmingDelete(card.id)}
                              disabled={busy}
                              aria-label={`Delete card ${i + 1}`}
                              title="Delete"
                            >
                              <Icon name="trash" />
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </li>
                )
              })}
            </ol>
          )}

          {showAddForm ? (
            <div className="nfc-add">
              <CardForm
                front={front}
                back={back}
                onFront={setFront}
                onBack={setBack}
                onSubmit={handleAdd}
                onCancel={count > 0 ? cancelAdd : undefined}
                submitLabel="Add card"
                title="New flashcard"
                busy={busy}
                frontRef={addFrontRef}
                autoFocus={adding}
              />
            </div>
          ) : (
            <button type="button" ref={addButtonRef} className="nfc-add-btn" onClick={() => setAdding(true)}>
              <Icon name="plus" />
              Add flashcard
            </button>
          )}
        </>
      )}
    </div>
  )
}
