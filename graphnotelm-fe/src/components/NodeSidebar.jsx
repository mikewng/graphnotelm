import { useState, useRef, useEffect, useLayoutEffect, useMemo, memo } from 'react'

function PanelIcon() {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M9.5 4.5v15" />
    </svg>
  )
}

function FolderGlyph({ color, size = 12 }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" width={size} height={size} style={color ? { color } : undefined} aria-hidden="true">
      <path d="M1 3.5A1.5 1.5 0 012.5 2h3.764a.5.5 0 01.447.276L7.5 4H13.5A1.5 1.5 0 0115 5.5v7A1.5 1.5 0 0113.5 14h-11A1.5 1.5 0 011 12.5v-9z"/>
    </svg>
  )
}

function PlusGlyph({ size = 12 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
  )
}

function Chevron({ open }) {
  return (
    <svg className={`folder-chevron${open ? ' open' : ''}`} viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 6l6 6-6 6" />
    </svg>
  )
}

const NodeSidebar = memo(function NodeSidebar({
  nodesList,
  tagsList,
  tagDefs,
  foldersList = [],
  graphId,
  search,
  setSearch,
  tagFilter,
  setTagFilter,
  selectedNodeId,
  onSelectNode,
  onCreateNode,
  onCreateFolder,
  onEditFolder,
  onDeleteFolder,
  onMoveNodeToFolder,
  onReorderFolders,
  pinnedNodeIds = new Set(),
}) {
  const sessionKey = `sidebar-folders-${graphId}`
  const [sortAsc, setSortAsc] = useState(true)
  const [tagsExpanded, setTagsExpanded] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const searchInputRef = useRef(null)
  const focusSearchRef = useRef(false)
  useEffect(() => {
    if (!collapsed && focusSearchRef.current) {
      focusSearchRef.current = false
      searchInputRef.current?.focus()
    }
  }, [collapsed])
  const [expandedFolders, setExpandedFolders] = useState(() => {
    try {
      const stored = sessionStorage.getItem(sessionKey)
      return stored ? new Set(JSON.parse(stored)) : new Set()
    } catch { return new Set() }
  })
  const [dragOverTarget, setDragOverTarget] = useState(null) // folderId | '__unfiled__' | null
  // Reordering folders by dragging their header: which folder is moving, and where it would land.
  const dragFolderIdRef = useRef(null)
  const [draggingFolderId, setDraggingFolderId] = useState(null)
  const [folderDrop, setFolderDrop] = useState(null) // { folderId, before } | null
  // Right-click menu: on a note ({ kind: 'node', nodeId }), a folder ({ kind: 'folder', folderId })
  // or the Unfiled section ({ kind: 'unfiled' }), plus where it was opened.
  const [contextMenu, setContextMenu] = useState(null)
  const [menuPos, setMenuPos] = useState(null)   // kept on screen once the menu's size is known
  const contextMenuRef = useRef(null)
  const dragNodeIdRef = useRef(null)
  const TAG_LIMIT = 5

  useEffect(() => {
    if (!contextMenu) return
    function onDown(e) {
      if (contextMenuRef.current && !contextMenuRef.current.contains(e.target))
        setContextMenu(null)
    }
    function onKey(e) { if (e.key === 'Escape') setContextMenu(null) }
    function close() { setContextMenu(null) }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    window.addEventListener('resize', close)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', close)
      window.removeEventListener('blur', close)
    }
  }, [contextMenu])

  // Open the menu where the click was, nudged back inside the window near its edges,
  // and put focus on its first item so it works from the keyboard.
  useLayoutEffect(() => {
    if (!contextMenu) { setMenuPos(null); return }
    const el = contextMenuRef.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    setMenuPos({
      left: Math.max(8, Math.min(contextMenu.x, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(contextMenu.y, window.innerHeight - height - 8)),
    })
    el.querySelector('button:not(:disabled)')?.focus()
  }, [contextMenu])

  // Arrow keys move between menu items.
  function onMenuKeyDown(e) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const items = [...contextMenuRef.current.querySelectorAll('button:not(:disabled)')]
    const at = items.indexOf(document.activeElement)
    const next = e.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length
    items[next]?.focus()
  }

  // How many notes link to each note, counted once rather than per row.
  const incomingCount = useMemo(() => {
    const counts = new Map()
    for (const n of nodesList)
      for (const r of n.relationships || [])
        if (r.targetNodeId !== n.id) counts.set(r.targetNodeId, (counts.get(r.targetNodeId) || 0) + 1)
    return counts
  }, [nodesList])

  const filteredNodes = nodesList
    .filter(n => !search || (n.title || '').toLowerCase().includes(search.toLowerCase()))
    .filter(n => !tagFilter || (n.tags || []).includes(tagFilter))
    .sort((a, b) => {
      const aPinned = pinnedNodeIds.has(a.id)
      const bPinned = pinnedNodeIds.has(b.id)
      if (aPinned !== bPinned) return aPinned ? -1 : 1
      const ta = (a.title || '').toLowerCase()
      const tb = (b.title || '').toLowerCase()
      return sortAsc ? ta.localeCompare(tb) : tb.localeCompare(ta)
    })

  const nodesByFolder = {}
  const unfiledNodes = []
  for (const n of filteredNodes) {
    if (n.folderId) {
      if (!nodesByFolder[n.folderId]) nodesByFolder[n.folderId] = []
      nodesByFolder[n.folderId].push(n)
    } else {
      unfiledNodes.push(n)
    }
  }

  function toggleFolder(folderId) {
    setExpandedFolders(prev => {
      const next = new Set(prev)
      if (next.has(folderId)) next.delete(folderId)
      else next.add(folderId)
      try { sessionStorage.setItem(sessionKey, JSON.stringify([...next])) } catch {}
      return next
    })
  }

  function handleDragStart(e, nodeId) {
    dragNodeIdRef.current = nodeId
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', nodeId)
  }

  function handleDragEnd() {
    dragNodeIdRef.current = null
    setDragOverTarget(null)
  }

  // ── Folder reordering ──────────────────────────────────────────────────
  function reorderedIds(movingId, targetId, before) {
    const ids = foldersList.map(f => f.id).filter(fid => fid !== movingId)
    const at = ids.indexOf(targetId) + (before ? 0 : 1)
    ids.splice(at, 0, movingId)
    return ids
  }

  function commitOrder(ids) {
    const current = foldersList.map(f => f.id)
    if (ids.some((fid, i) => fid !== current[i])) onReorderFolders?.(ids)
  }

  // Move up / Move down: the keyboard (and precise) way to reorder.
  function moveFolder(folderId, delta) {
    const ids = foldersList.map(f => f.id)
    const from = ids.indexOf(folderId)
    const to = from + delta
    if (from < 0 || to < 0 || to >= ids.length) return
    ids.splice(from, 1)
    ids.splice(to, 0, folderId)
    commitOrder(ids)
  }

  function handleFolderDragStart(e, folderId) {
    e.stopPropagation()
    dragFolderIdRef.current = folderId
    setDraggingFolderId(folderId)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('application/x-graphnotelm-folder', folderId)
  }

  function handleFolderDragEnd() {
    dragFolderIdRef.current = null
    setDraggingFolderId(null)
    setFolderDrop(null)
  }

  function handleDragOver(e, target) {
    // A folder being dragged: show where it would land instead of the "file a note here" highlight.
    if (dragFolderIdRef.current) {
      if (target === '__unfiled__' || target === dragFolderIdRef.current) { setFolderDrop(null); return }
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      const header = e.currentTarget.querySelector('.folder-header') || e.currentTarget
      const rect = header.getBoundingClientRect()
      const before = e.clientY < rect.top + rect.height / 2
      setFolderDrop(prev => (prev?.folderId === target && prev.before === before ? prev : { folderId: target, before }))
      return
    }
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    setDragOverTarget(target)
  }

  function handleDragLeave(e) {
    if (!e.currentTarget.contains(e.relatedTarget)) {
      setDragOverTarget(null)
      setFolderDrop(null)
    }
  }

  function handleDrop(e, target) {
    e.preventDefault()
    const movingFolder = dragFolderIdRef.current
    if (movingFolder) {
      if (folderDrop && target !== '__unfiled__' && target !== movingFolder)
        commitOrder(reorderedIds(movingFolder, target, folderDrop.before))
      handleFolderDragEnd()
      return
    }
    const nodeId = dragNodeIdRef.current
    if (nodeId) {
      onMoveNodeToFolder(nodeId, target === '__unfiled__' ? null : target)
    }
    dragNodeIdRef.current = null
    setDragOverTarget(null)
  }

  function handleRightClick(e, nodeId) {
    e.preventDefault()
    e.stopPropagation()
    if (nodeId === '__draft__') return
    setContextMenu({ kind: 'node', nodeId, x: e.clientX, y: e.clientY })
  }

  function handleFolderRightClick(e, folderId) {
    e.preventDefault()
    e.stopPropagation()
    setContextMenu(folderId
      ? { kind: 'folder', folderId, x: e.clientX, y: e.clientY }
      : { kind: 'unfiled', x: e.clientX, y: e.clientY })
  }

  function moveToFolder(folderId) {
    if (contextMenu) onMoveNodeToFolder(contextMenu.nodeId, folderId)
    setContextMenu(null)
  }

  // Starts a draft filed into folderId (null = Unfiled), opening the folder so the note
  // shows up there once it's saved.
  function newNoteIn(folderId) {
    setContextMenu(null)
    const section = folderId || '__unfiled__'
    if (!expandedFolders.has(section)) toggleFolder(section)
    onCreateNode(folderId)
  }

  function runMenuAction(action) {
    setContextMenu(null)
    action()
  }

  function renderNodeItem(n) {
    const primaryTagId = (n.tags || [])[0]
    const dotColor = primaryTagId ? tagDefs[primaryTagId]?.color : null
    const connectionCount = (n.relationships?.length || 0) + (incomingCount.get(n.id) || 0)
    return (
      <div
        key={n.id}
        className={`note-item${selectedNodeId === n.id ? ' active' : ''}`}
        onClick={() => onSelectNode(n.id)}
        onContextMenu={e => handleRightClick(e, n.id)}
        draggable
        onDragStart={e => handleDragStart(e, n.id)}
        onDragEnd={handleDragEnd}
      >
        <span className="note-dot" style={dotColor ? { background: dotColor } : undefined} />
        <span className="note-name" title={n.title || undefined}>{n.title || '(untitled)'}</span>
        {pinnedNodeIds.has(n.id) && (
          <span className="pin-indicator" title="Pinned">
            <svg viewBox="0 0 16 16" fill="currentColor" width="11" height="11">
              <path d="M9.828.722a.5.5 0 0 1 .354.146l4.95 4.95a.5.5 0 0 1 0 .707c-.48.48-1.072.588-1.503.588-.177 0-.335-.018-.46-.039l-3.134 3.134a5.927 5.927 0 0 1 .16 1.013c.046.702-.032 1.687-.72 2.375a.5.5 0 0 1-.707 0l-2.829-2.828-3.182 3.182c-.195.195-1.219.902-1.414.707-.195-.195.512-1.22.707-1.414l3.182-3.182-2.828-2.829a.5.5 0 0 1 0-.707c.688-.688 1.673-.767 2.375-.72a5.922 5.922 0 0 1 1.013.16l3.134-3.133a2.772 2.772 0 0 1-.04-.461c0-.43.108-1.022.589-1.503a.5.5 0 0 1 .353-.146z"/>
            </svg>
          </span>
        )}
        {connectionCount > 0 && (
          <span className="note-meta" title={`${connectionCount} connection${connectionCount === 1 ? '' : 's'}`}>{connectionCount}</span>
        )}
      </div>
    )
  }

  // Collapsed, the sidebar stays on screen as a slim rail of its main actions.
  if (collapsed) {
    return (
      <nav className="sidebar-rail" aria-label="Notes (sidebar hidden)">
        <button className="sidebar-icon-btn" onClick={() => setCollapsed(false)} title="Show sidebar" aria-label="Show sidebar">
          <PanelIcon />
        </button>
        <button className="sidebar-rail-new" onClick={onCreateNode} title="New note" aria-label="New note">
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
        </button>
        <button
          className="sidebar-icon-btn"
          onClick={() => { focusSearchRef.current = true; setCollapsed(false) }}
          title="Search notes"
          aria-label="Search notes"
        >
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
        </button>
      </nav>
    )
  }

  const noteCount = nodesList.filter(n => n.id !== '__draft__').length

  return (
    <>
      <div className="sidebar">
        <div className="sidebar-header">
          <span className="sidebar-title">Notes <span className="sidebar-count">{noteCount}</span></span>
          <div className="sidebar-header-actions">
            <button className="sidebar-icon-btn" onClick={onCreateFolder} title="New folder" aria-label="New folder">
              <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3.5 7.5a2 2 0 012-2h3.8l2 2h7.2a2 2 0 012 2v7a2 2 0 01-2 2h-13a2 2 0 01-2-2z" /><path d="M12 10.5v5M9.5 13h5" />
              </svg>
            </button>
            <button className="sidebar-icon-btn" onClick={() => setCollapsed(true)} title="Hide sidebar" aria-label="Hide sidebar">
              <PanelIcon />
            </button>
          </div>
        </div>
        <div className="sidebar-new">
          <button className="sidebar-new-btn" onClick={onCreateNode}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
            New note
          </button>
        </div>
        <div className="sidebar-search">
          <label className="sidebar-search-field">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Search notes"
              aria-label="Search notes by title"
              value={search}
              onChange={e => setSearch(e.target.value)}
              onKeyDown={e => { if (e.key === 'Escape') setSearch('') }}
            />
          </label>
          <button
            className="sidebar-icon-btn"
            onClick={() => setSortAsc(v => !v)}
            title={sortAsc ? 'Sorted A→Z (click for Z→A)' : 'Sorted Z→A (click for A→Z)'}
            aria-label={sortAsc ? 'Sorted A to Z' : 'Sorted Z to A'}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              {sortAsc
                ? <><path d="M7 4v16M3.5 16.5L7 20l3.5-3.5" /><path d="M14 6h6M14 12h4.5M14 18h3" /></>
                : <><path d="M7 20V4M3.5 7.5L7 4l3.5 3.5" /><path d="M14 6h3M14 12h4.5M14 18h6" /></>}
            </svg>
          </button>
        </div>
        <div className="sidebar-tag-filter">
          <button
            className={tagFilter === null ? 'active' : ''}
            onClick={() => setTagFilter(null)}
          >all</button>
          {(tagsExpanded ? tagsList : tagsList.slice(0, TAG_LIMIT)).map(t => (
            <button
              key={t.id}
              className={tagFilter === t.id ? 'active' : ''}
              style={t.color ? { color: t.color, borderColor: t.color, background: t.color + '20' } : undefined}
              onClick={() => setTagFilter(tagFilter === t.id ? null : t.id)}
            >{t.name}</button>
          ))}
          {tagsList.length > TAG_LIMIT && (
            <button
              className="tag-expand-btn"
              onClick={() => setTagsExpanded(v => !v)}
            >
              {tagsExpanded ? '↑ less' : `+${tagsList.length - TAG_LIMIT}`}
            </button>
          )}
        </div>

        <div className="node-list">
          {/* Named folder sections */}
          {foldersList.map((folder, folderIndex) => {
            const nodes = nodesByFolder[folder.id] || []
            if (search && nodes.length === 0) return null
            // While searching, folders open so their matches are visible.
            const isCollapsed = !search && !expandedFolders.has(folder.id)
            const isDragOver = dragOverTarget === folder.id
            return (
              <div
                key={folder.id}
                className={`folder-section${isDragOver ? ' drag-over' : ''}`
                  + `${draggingFolderId === folder.id ? ' is-dragging' : ''}`
                  + `${folderDrop?.folderId === folder.id ? (folderDrop.before ? ' drop-before' : ' drop-after') : ''}`}
                onDragOver={e => handleDragOver(e, folder.id)}
                onDragLeave={handleDragLeave}
                onDrop={e => handleDrop(e, folder.id)}
              >
                <div
                  className="folder-header"
                  draggable={!search && foldersList.length > 1}
                  onDragStart={e => handleFolderDragStart(e, folder.id)}
                  onDragEnd={handleFolderDragEnd}
                  onContextMenu={e => handleFolderRightClick(e, folder.id)}
                  title={foldersList.length > 1 ? 'Drag to reorder · right-click for more' : 'Right-click for more'}
                >
                  <button
                    type="button"
                    className="folder-toggle"
                    onClick={() => toggleFolder(folder.id)}
                    aria-expanded={!isCollapsed}
                  >
                    <Chevron open={!isCollapsed} />
                    <svg
                      className="folder-icon"
                      viewBox="0 0 16 16"
                      fill="currentColor"
                      width="13" height="13"
                      style={folder.color ? { color: folder.color } : undefined}
                      aria-hidden="true"
                    >
                      <path d="M1 3.5A1.5 1.5 0 012.5 2h3.764a.5.5 0 01.447.276L7.5 4H13.5A1.5 1.5 0 0115 5.5v7A1.5 1.5 0 0113.5 14h-11A1.5 1.5 0 011 12.5v-9z"/>
                    </svg>
                    <span className="folder-name">{folder.name}</span>
                    <span className="folder-count" aria-label={`${nodes.length} notes`}>{nodes.length}</span>
                  </button>
                  <div className="folder-actions">
                    <button
                      className="folder-action-btn"
                      title="New note in this folder"
                      aria-label={`New note in ${folder.name}`}
                      onClick={() => newNoteIn(folder.id)}
                    >
                      <PlusGlyph size={12} />
                    </button>
                    {foldersList.length > 1 && (
                      <>
                        <button
                          className="folder-action-btn"
                          title="Move up"
                          aria-label={`Move ${folder.name} up`}
                          onClick={() => moveFolder(folder.id, -1)}
                          disabled={folderIndex === 0}
                        >
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="13" height="13"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
                        </button>
                        <button
                          className="folder-action-btn"
                          title="Move down"
                          aria-label={`Move ${folder.name} down`}
                          onClick={() => moveFolder(folder.id, 1)}
                          disabled={folderIndex === foldersList.length - 1}
                        >
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="13" height="13"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
                        </button>
                      </>
                    )}
                    <button
                      className="folder-action-btn"
                      title="Edit folder"
                      aria-label={`Edit ${folder.name}`}
                      onClick={() => onEditFolder(folder.id)}
                    >
                      <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" width="11" height="11">
                        <path d="M9.5 2L12 4.5 5 11.5H2.5V9L9.5 2z"/>
                      </svg>
                    </button>
                    <button
                      className="folder-action-btn folder-action-btn--danger"
                      title="Delete folder"
                      aria-label={`Delete ${folder.name}`}
                      onClick={() => onDeleteFolder(folder.id)}
                    >
                      <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" width="11" height="11">
                        <line x1="3" y1="3" x2="11" y2="11"/><line x1="11" y1="3" x2="3" y2="11"/>
                      </svg>
                    </button>
                  </div>
                </div>
                {!isCollapsed && (
                  <div className="folder-nodes">
                    {nodes.map(renderNodeItem)}
                  </div>
                )}
              </div>
            )
          })}

          {/* Unfiled section */}
          <div
            className={`folder-section${foldersList.length > 0 ? ' folder-section--unfiled' : ''}${dragOverTarget === '__unfiled__' ? ' drag-over' : ''}`}
            onDragOver={e => handleDragOver(e, '__unfiled__')}
            onDragLeave={handleDragLeave}
            onDrop={e => handleDrop(e, '__unfiled__')}
          >
            {foldersList.length > 0 && (
              <div className="folder-header" onContextMenu={e => handleFolderRightClick(e, null)}>
                <button
                  type="button"
                  className="folder-toggle"
                  onClick={() => toggleFolder('__unfiled__')}
                  aria-expanded={!!search || expandedFolders.has('__unfiled__')}
                >
                <Chevron open={!!search || expandedFolders.has('__unfiled__')} />
                <svg
                  className="folder-icon folder-icon--unfiled"
                  viewBox="0 0 16 16"
                  fill="currentColor"
                  width="13" height="13"
                >
                  <path d="M1 3.5A1.5 1.5 0 012.5 2h3.764a.5.5 0 01.447.276L7.5 4H13.5A1.5 1.5 0 0115 5.5v7A1.5 1.5 0 0113.5 14h-11A1.5 1.5 0 011 12.5v-9z"/>
                </svg>
                <span className="folder-name">Unfiled</span>
                <span className="folder-count">{unfiledNodes.length}</span>
                </button>
              </div>
            )}
            {(foldersList.length === 0 || search || expandedFolders.has('__unfiled__')) && unfiledNodes.map(renderNodeItem)}
          </div>
        </div>
      </div>

      {contextMenu && (
        <div
          ref={contextMenuRef}
          className="sidebar-context-menu"
          role="menu"
          aria-label={contextMenu.kind === 'node' ? 'Note actions' : 'Folder actions'}
          style={{ top: menuPos?.top ?? contextMenu.y, left: menuPos?.left ?? contextMenu.x, visibility: menuPos ? 'visible' : 'hidden' }}
          onKeyDown={onMenuKeyDown}
          onContextMenu={e => e.preventDefault()}
        >
          {contextMenu.kind === 'folder' && (() => {
            const folder = foldersList.find(f => f.id === contextMenu.folderId)
            if (!folder) return null
            const index = foldersList.indexOf(folder)
            return (
              <>
                <div className="sidebar-context-menu-label">{folder.name}</div>
                <button role="menuitem" className="sidebar-context-menu-item" onClick={() => newNoteIn(folder.id)}>
                  <PlusGlyph /> New note in this folder
                </button>
                <button role="menuitem" className="sidebar-context-menu-item" onClick={() => runMenuAction(() => onEditFolder(folder.id))}>
                  <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" width="12" height="12" aria-hidden="true"><path d="M9.5 2L12 4.5 5 11.5H2.5V9L9.5 2z"/></svg>
                  Rename or recolour…
                </button>
                {foldersList.length > 1 && (
                  <>
                    <button role="menuitem" className="sidebar-context-menu-item" disabled={index === 0} onClick={() => runMenuAction(() => moveFolder(folder.id, -1))}>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="12" height="12" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
                      Move up
                    </button>
                    <button role="menuitem" className="sidebar-context-menu-item" disabled={index === foldersList.length - 1} onClick={() => runMenuAction(() => moveFolder(folder.id, 1))}>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="12" height="12" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
                      Move down
                    </button>
                  </>
                )}
                <div className="sidebar-context-menu-sep" role="separator" />
                <button role="menuitem" className="sidebar-context-menu-item sidebar-context-menu-item--danger" onClick={() => runMenuAction(() => onDeleteFolder(folder.id))}>
                  <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" width="12" height="12" aria-hidden="true"><line x1="3" y1="3" x2="11" y2="11"/><line x1="11" y1="3" x2="3" y2="11"/></svg>
                  Delete folder…
                </button>
              </>
            )
          })()}

          {contextMenu.kind === 'unfiled' && (
            <button role="menuitem" className="sidebar-context-menu-item" onClick={() => newNoteIn(null)}>
              <PlusGlyph /> New unfiled note
            </button>
          )}

          {contextMenu.kind === 'node' && (() => {
            const currentFolderId = nodesList.find(n => n.id === contextMenu.nodeId)?.folderId || null
            const currentFolder = foldersList.find(f => f.id === currentFolderId)
            return (
              <>
                <button role="menuitem" className="sidebar-context-menu-item" onClick={() => newNoteIn(currentFolder ? currentFolder.id : null)}>
                  <PlusGlyph /> {currentFolder ? `New note in ${currentFolder.name}` : 'New unfiled note'}
                </button>
                {foldersList.length > 0 && (
                  <>
                    <div className="sidebar-context-menu-sep" role="separator" />
                    <div className="sidebar-context-menu-label">Move to folder</div>
                    {foldersList.map(f => (
                      <button key={f.id} role="menuitem" className="sidebar-context-menu-item" disabled={f.id === currentFolderId} onClick={() => moveToFolder(f.id)}>
                        <FolderGlyph color={f.color} />
                        {f.name}
                        {f.id === currentFolderId && <span className="sidebar-context-menu-hint">current</span>}
                      </button>
                    ))}
                    <button role="menuitem" className="sidebar-context-menu-item" disabled={!currentFolderId} onClick={() => moveToFolder(null)}>
                      <FolderGlyph color="var(--text-3)" />
                      Unfiled
                      {!currentFolderId && <span className="sidebar-context-menu-hint">current</span>}
                    </button>
                  </>
                )}
              </>
            )
          })()}
        </div>
      )}
    </>
  )
})

export default NodeSidebar
