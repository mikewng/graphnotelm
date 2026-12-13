import { useState, useEffect, useLayoutEffect, useRef, forwardRef } from 'react'
import GraphNoteForm from './GraphNoteForm'

function SubmenuItem({ label, items, onSelect, onClose }) {
  const [flyoutStyle, setFlyoutStyle] = useState(null)
  const wrapRef = useRef(null)
  const closeTimer = useRef(null)

  function openFlyout() {
    clearTimeout(closeTimer.current)
    const rect = wrapRef.current.getBoundingClientRect()
    setFlyoutStyle({ position: 'fixed', left: rect.right + 4, top: rect.top })
  }

  function scheduleFlyoutClose() {
    closeTimer.current = setTimeout(() => setFlyoutStyle(null), 120)
  }

  function cancelClose() {
    clearTimeout(closeTimer.current)
  }

  return (
    <div
      className="gv-ctx-submenu-wrap"
      ref={wrapRef}
      onMouseEnter={openFlyout}
      onMouseLeave={scheduleFlyoutClose}
    >
      <div className={`gv-ctx-item gv-ctx-item--arrow${flyoutStyle ? ' hover' : ''}`}>
        <span>{label}</span>
        <svg viewBox="0 0 8 8" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
          <path d="M2 2l3 2-3 2"/>
        </svg>
      </div>
      {flyoutStyle && (
        <div
          className="gv-ctx-flyout"
          style={flyoutStyle}
          onMouseEnter={cancelClose}
          onMouseLeave={scheduleFlyoutClose}
          onMouseDown={e => e.stopPropagation()}
        >
          {items.map(item => (
            <button
              key={item.id}
              className="gv-ctx-item"
              onClick={() => { onSelect(item.id); onClose() }}
            >
              {item.color && <span className="gv-ctx-dot" style={{ background: item.color }} />}
              {item.name}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

const GraphViewContextMenu = forwardRef(function GraphViewContextMenu({
  x, y, nodeId, nodeData, edgeData,
  relTypesList, tagsList, nodes = [], foldersList = [], isPinned = false,
  onAddRelationship, onAddTag, onDeleteNode, onDeleteEdge, onChangeRelType,
  onQuickEdit, onCreateNote,
  onClose,
}, ref) {
  // The new-note form: open at once on empty canvas, or from "New linked note…" on a note.
  const [linkedNoteOpen, setLinkedNoteOpen] = useState(false)
  const [quickEditOpen, setQuickEditOpen] = useState(false)
  const formOpen = (!nodeId && !edgeData) || linkedNoteOpen || quickEditOpen

  function handleCreateNote(data) {
    onCreateNote?.(data)
    onClose()
  }

  // Keep the menu inside the window; the form makes it taller than the other menus.
  const boxRef = useRef(null)
  const [pos, setPos] = useState({ left: x, top: y })
  useLayoutEffect(() => {
    const el = boxRef.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    setPos({
      left: Math.max(8, Math.min(x, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - height - 8)),
    })
  }, [x, y, formOpen])
  const setRefs = el => {
    boxRef.current = el
    if (typeof ref === 'function') ref(el)
    else if (ref) ref.current = el
  }

  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  function handleQuickEdit(data) {
    onQuickEdit?.(nodeId, data)
    onClose()
  }

  return (
    <div
      ref={setRefs}
      className={`gv-ctx-menu${formOpen ? ' gv-ctx-menu--form' : ''}`}
      style={{ position: 'fixed', left: pos.left, top: pos.top }}
    >
      {formOpen && (quickEditOpen && nodeData ? (
        <GraphNoteForm
          mode="edit"
          note={{
            id: nodeId,
            title: nodeData.title || '',
            tagIds: nodeData.tags || [],
            folderId: nodeData.folderId || '',
            rating: nodeData.metadata?.userConfidenceRate ?? 0,
            pinned: isPinned,
          }}
          nodes={nodes}
          relTypesList={relTypesList}
          tagsList={tagsList}
          foldersList={foldersList}
          onSubmit={handleQuickEdit}
          onCancel={onClose}
        />
      ) : (
        <GraphNoteForm
          nodes={nodes}
          relTypesList={relTypesList}
          tagsList={tagsList}
          foldersList={foldersList}
          linkFrom={linkedNoteOpen && nodeData ? { id: nodeId, title: nodeData.title } : null}
          onSubmit={handleCreateNote}
          onCancel={onClose}
        />
      ))}
      {/* Edge-specific actions — only when right-clicking a relationship edge */}
      {edgeData && !formOpen && (
        <>
          <SubmenuItem
            label="Change Type"
            items={relTypesList.filter(r => r.id !== edgeData.relationshipId)}
            onSelect={newRelId => {
              onChangeRelType?.(edgeData.sourceId, edgeData.targetId, edgeData.relationshipId, newRelId)
              onClose()
            }}
            onClose={onClose}
          />
          <div className="gv-ctx-divider" />
          <button
            className="gv-ctx-item gv-ctx-item--danger"
            onClick={() => { onDeleteEdge?.(edgeData.sourceId, edgeData.targetId, edgeData.relationshipId); onClose() }}
          >
            Delete edge
          </button>
        </>
      )}

      {/* Node-specific actions — only when right-clicking on a node */}
      {nodeId && !formOpen && (
        <>
          <button className="gv-ctx-item" onClick={() => setLinkedNoteOpen(true)}>
            New linked note…
          </button>
          <div className="gv-ctx-divider" />
          {relTypesList.length > 0 && (
            <SubmenuItem label="Add Relationship" items={relTypesList}
              onSelect={relTypeId => onAddRelationship(nodeId, relTypeId)} onClose={onClose} />
          )}

          {tagsList.length > 0 && (
            <SubmenuItem label="Add Tag" items={tagsList}
              onSelect={tagId => onAddTag(nodeId, tagId)} onClose={onClose} />
          )}

          <div className="gv-ctx-divider" />
          <button className="gv-ctx-item" onClick={() => setQuickEditOpen(true)}>
            Quick edit…
          </button>

          <div className="gv-ctx-divider" />
          <button className="gv-ctx-item gv-ctx-item--danger"
            onClick={() => { onDeleteNode(nodeId); onClose() }}>
            Delete note
          </button>
        </>
      )}
    </div>
  )
})

export default GraphViewContextMenu
