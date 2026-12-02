import { useId } from 'react'
import { MOD } from './NoteEditorToolbar'

// Question and answer fields for adding or editing a flashcard.
// Ctrl/Cmd+Enter saves; Escape cancels (when there's something to cancel).
export default function FlashcardForm({
  front, back, onFront, onBack, onSubmit, submitLabel, onCancel, busy,
  autoFocus = false, frontRef, title,
}) {
  const id = useId()
  const canSubmit = front.trim() && back.trim() && !busy
  function onKeyDown(e) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && canSubmit) {
      e.preventDefault()
      onSubmit()
    }
    if (e.key === 'Escape' && onCancel) {
      e.preventDefault()
      onCancel()
    }
  }
  return (
    <form
      className="flashcard-form"
      onSubmit={e => { e.preventDefault(); if (canSubmit) onSubmit() }}
      aria-label={title || submitLabel}
    >
      <div className="flashcard-form-field">
        <label htmlFor={`${id}-front`}>Question</label>
        <textarea
          id={`${id}-front`}
          ref={frontRef}
          value={front}
          onChange={e => onFront(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="What should you be able to recall?"
          rows={2}
          autoFocus={autoFocus}
        />
      </div>
      <div className="flashcard-form-field">
        <label htmlFor={`${id}-back`}>Answer</label>
        <textarea
          id={`${id}-back`}
          value={back}
          onChange={e => onBack(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="The answer you'll check yourself against"
          rows={2}
        />
      </div>
      <div className="flashcard-form-actions">
        <span className="flashcard-form-hint" aria-hidden="true"><kbd>{MOD}</kbd>+<kbd>Enter</kbd> to save</span>
        {onCancel && <button type="button" className="flashcard-btn flashcard-btn--quiet" onClick={onCancel} disabled={busy}>Cancel</button>}
        <button type="submit" className="flashcard-btn flashcard-btn--primary" disabled={!canSubmit}>{submitLabel}</button>
      </div>
    </form>
  )
}
