import { useEffect, useId, useLayoutEffect, useRef, useState, useMemo, memo } from 'react'
import { useEditor, useEditorState, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import TextAlign from '@tiptap/extension-text-align'
import Highlight from '@tiptap/extension-highlight'
import { TextStyle, Color, FontFamily, FontSize } from '@tiptap/extension-text-style'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import SearchSelect from './SearchSelect'
import NoteEditorToolbar from './NoteEditorToolbar'
import NoteSelectionMenu from './NoteSelectionMenu'
import EditorIcon from './editorIcons'
import { NodeRef } from './NodeRefExtension'
import { NoteImage } from './NoteImageExtension'
import { getImageFiles, uploadAndInsertImages } from '../utils/imageUpload'
import { useNodePreview, NodePreviewCard } from './NodePreview'
import { formatDue } from '../utils/review'
import NodeFlashcards from './NodeFlashcards'
import NoteConnections from './NoteConnections'
import SidePanel from './SidePanel'
import './NoteEditor.css'
import { linkSummary, splitLinks } from '../utils/links'

const PAPER_KEY = 'graphnotelm:paperStyle'   // 'dark' | 'light'
const WIDTH_KEY = 'graphnotelm:pageWidth'    // 'page' | 'wide'

function findScrollParent(el) {
  let node = el?.parentElement
  while (node && node !== document.body) {
    const oy = window.getComputedStyle(node).overflowY
    if (oy === 'auto' || oy === 'scroll') return node
    node = node.parentElement
  }
  return null
}

function usePreference(key, allowed, fallback) {
  const [value, setValue] = useState(() => {
    const saved = localStorage.getItem(key)
    return allowed.includes(saved) ? saved : fallback
  })
  function update(next) {
    setValue(next)
    localStorage.setItem(key, next)
  }
  return [value, update]
}

// Word and character counts for the status bar. Its own component so typing only
// re-renders this line, not the whole editor.
function DocStats({ editor }) {
  const stats = useEditorState({
    editor,
    selector: ctx => {
      const ed = ctx.editor
      if (!ed) return null
      const text = ed.state.doc.textBetween(0, ed.state.doc.content.size, ' ', ' ')
      const words = (text.match(/\S+/g) || []).length
      return { words, chars: text.replace(/\s/g, '').length }
    },
  })
  if (!stats) return null
  const minutes = Math.max(1, Math.round(stats.words / 220))
  return (
    <span className="doc-stats" aria-live="off">
      {stats.words.toLocaleString()} {stats.words === 1 ? 'word' : 'words'}
      <span className="doc-stats-sep" aria-hidden="true">·</span>
      {stats.chars.toLocaleString()} characters
      {stats.words > 0 && <><span className="doc-stats-sep" aria-hidden="true">·</span>{minutes} min read</>}
    </span>
  )
}

// "Saving…" while edits are pending or in flight, "Saved" once they've landed, and a
// warning if the last save failed (the page keeps retrying on the next edit).
// `titleEdits` counts the user's title edits (loading a note sets the title too, and
// that must not read as an unsaved change).
function SaveIndicator({ editor, saveStatus, titleEdits }) {
  const [dirty, setDirty] = useState(false)
  const [failed, setFailed] = useState(false)
  const prevStatus = useRef(saveStatus)

  useEffect(() => {
    if (!editor) return
    const onUpdate = () => setDirty(true)
    editor.on('update', onUpdate)
    return () => { editor.off('update', onUpdate) }
  }, [editor])

  // Remounted per note (the editor is keyed by note), so the count at mount is the baseline.
  const titleBaseline = useRef(titleEdits)
  useEffect(() => {
    if (titleEdits !== titleBaseline.current) setDirty(true)
  }, [titleEdits])

  useEffect(() => {
    if (saveStatus === 'saving') { setDirty(false); setFailed(false) }
    if (prevStatus.current === 'saving' && saveStatus === 'idle') setFailed(true)
    if (saveStatus === 'saved') setFailed(false)
    prevStatus.current = saveStatus
  }, [saveStatus])

  if (failed && !dirty) {
    return (
      <span className="doc-save doc-save--error" role="status" title="The last change couldn't be saved. Keep typing to retry.">
        <EditorIcon name="cloudOff" size={17} /> Not saved
      </span>
    )
  }
  if (dirty || saveStatus === 'saving') {
    return (
      <span className="doc-save" role="status">
        <span className="save-spinner doc-save-spinner" aria-hidden="true" /> Saving…
      </span>
    )
  }
  return (
    <span className={`doc-save${saveStatus === 'saved' ? ' doc-save--fresh' : ''}`} role="status" title="All changes saved">
      <EditorIcon name="cloud" size={17} /> Saved
    </span>
  )
}

const NodeEditor = memo(function NodeEditor({
  graph,
  graphId,
  selectedNodeId,
  nodesList,
  tagsList,
  relTypesList,
  nodeTitle, setNodeTitle,
  setNodeNote,
  localTags,
  localRels = [],
  connTarget, setConnTarget,
  connRelType, setConnRelType,
  connInverseTarget, setConnInverseTarget,
  connInverseRelType, setConnInverseRelType,
  noteLoadVersion,
  nodeLoading,
  confidenceRate,
  selfRating = null,
  memory = null,
  onReviewNote,
  onCardsChanged,
  saveStatus,
  isPinned,
  onTogglePin,
  onDelete,
  onToggleMetadata,
  onConfirmDraft,
  draftFolderId,
  onSetDraftFolder,
  foldersList = [],
  draftIncoming = [],
  onRemoveDraftIncoming,
  onAddTag,
  onRemoveTag,
  onAddConnection,
  onAddInverseConnection,
  onRemoveConnection,
  onRemoveIncoming,
  onCreateRelType,
  // Which tab of the note panel is open ('links' | 'cards'), or null when it's closed.
  notePanel = null,
  onNotePanelChange,
  onNavigate,
  onCreateNode,
  onError,
}) {
  // useEditor binds editorProps once, and this component stays mounted while the
  // selected node changes — so the paste/drop handlers read current values from refs.
  const editorRef = useRef(null)
  const imageContextRef = useRef(null)
  imageContextRef.current = { graphId, nodeId: selectedNodeId, onError }

  // The link popover in the toolbar; Ctrl+K opens it from the keyboard.
  const [linkOpen, setLinkOpen] = useState(false)
  const openLinkRef = useRef(null)
  openLinkRef.current = () => setLinkOpen(true)

  function insertImageFiles(files) {
    const editorInstance = editorRef.current
    const { graphId: currentGraphId, nodeId } = imageContextRef.current
    if (!editorInstance || files.length === 0) return
    if (!currentGraphId || !nodeId || nodeId === '__draft__') {
      imageContextRef.current.onError?.('Create the note before adding images.')
      return
    }
    uploadAndInsertImages(editorInstance, files, () => imageContextRef.current)
  }

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        link: {
          // Autolink only text that declares itself a URL. The default linkifies
          // any `word.tld`, so ordinary prose becomes a link — a missing space
          // after a period ("is.It") turns into a link to an Italian domain.
          // `shouldAutoLink` receives the matched text, not the normalised href.
          shouldAutoLink: url => /^(https?:\/\/|www\.)/i.test(url),
        },
      }),
      Placeholder.configure({
        includeChildren: false,
        placeholder: ({ editor: ed, node }) => {
          if (node.type.name === 'heading') return `Heading ${node.attrs.level}`
          if (ed.isEmpty) return 'Start writing… (# for a heading, - for a list)'
          return ''
        },
      }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Highlight.configure({ multicolor: true }),
      TextStyle,
      Color,
      FontFamily,
      FontSize,
      TaskList,
      TaskItem.configure({ nested: true }),
      NodeRef,
      NoteImage,
    ],
    content: graph.nodes?.[selectedNodeId]?.note || '',
    editable: !nodeLoading,
    onUpdate: ({ editor }) => setNodeNote(editor.getHTML()),
    editorProps: {
      attributes: { 'aria-label': 'Note body', spellcheck: 'true' },
      handleKeyDown: (_view, event) => {
        const mod = event.ctrlKey || event.metaKey
        if (mod && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k') {
          event.preventDefault()
          openLinkRef.current?.()
          return true
        }
        if (mod && event.key === '\\') {
          event.preventDefault()
          editorRef.current?.chain().focus().unsetAllMarks().clearNodes().run()
          return true
        }
        return false
      },
      // Only take over when the clipboard carries image files; text and HTML paste as usual.
      handlePaste: (_view, event) => {
        const files = getImageFiles(event.clipboardData?.files)
        if (files.length === 0) return false
        event.preventDefault()
        insertImageFiles(files)
        return true
      },
      handleDrop: (view, event, _slice, moved) => {
        if (moved) return false // an existing node dragged within the editor
        const files = getImageFiles(event.dataTransfer?.files)
        if (files.length === 0) return false
        event.preventDefault()
        const target = view.posAtCoords({ left: event.clientX, top: event.clientY })
        if (target) editorRef.current?.commands.setTextSelection(target.pos)
        insertImageFiles(files)
        return true
      },
    },
  })
  editorRef.current = editor

  // Page look — remembered across notes and sessions
  const [paper, setPaper] = usePreference(PAPER_KEY, ['dark', 'light'], 'dark')
  const [pageWidth, setPageWidth] = usePreference(WIDTH_KEY, ['page', 'wide'], 'page')

  // Node-ref picker
  const [refPicker, setRefPicker] = useState(null) // { x, y, query } | null
  const refPickerRef = useRef(null)
  useEffect(() => {
    if (!refPicker) return
    function onDown(e) {
      if (refPickerRef.current && !refPickerRef.current.contains(e.target))
        setRefPicker(null)
    }
    function onKey(e) { if (e.key === 'Escape') setRefPicker(null) }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [refPicker])

  function handleInsertNodeRef(rect) {
    if (!editor) return
    if (editor.isActive('nodeRef')) {
      editor.chain().focus().unsetNodeRef().run()
      return
    }
    const x = Math.min(rect.left, window.innerWidth - 260)
    setRefPicker({ x: Math.max(8, x), y: rect.bottom + 6, query: '' })
  }

  function handlePickNode(node) {
    if (!editor) return
    editor.chain().focus().setNodeRef({ nodeId: node.id, nodeTitle: node.title || '' }).run()
    setRefPicker(null)
  }

  // Mark stale node-refs (referenced node was deleted)
  useEffect(() => {
    if (!editor) return
    const editorEl = editor.view.dom
    const nodeIds = new Set(nodesList.map(n => n.id))
    editorEl.querySelectorAll('a[data-node-id]').forEach(el => {
      const nid = el.getAttribute('data-node-id')
      el.classList.toggle('node-ref--stale', !!nid && !nodeIds.has(nid))
    })
  }, [editor, nodesList])

  // Intercept clicks on node-ref links — capture phase so we fire before Electron's shell handler
  const editorContentRef = useRef(null)
  useEffect(() => {
    const el = editorContentRef.current
    if (!el) return
    function onCapture(e) {
      const link = e.target.closest('[data-node-id]')
      if (!link) return
      e.preventDefault()
      e.stopPropagation()
      const nodeId = link.getAttribute('data-node-id')
      if (nodeId && !link.classList.contains('node-ref--stale')) onNavigate(nodeId)
    }
    el.addEventListener('click', onCapture, true)
    return () => el.removeEventListener('click', onCapture, true)
  }, [onNavigate, selectedNodeId])

  // Folder dropdown for draft node
  const [folderDropdownOpen, setFolderDropdownOpen] = useState(false)
  const folderDropdownRef = useRef(null)
  useEffect(() => {
    if (!folderDropdownOpen) return
    function onDown(e) {
      if (folderDropdownRef.current && !folderDropdownRef.current.contains(e.target))
        setFolderDropdownOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [folderDropdownOpen])

  // ⋯ menu in the top bar
  const [moreOpen, setMoreOpen] = useState(false)
  const moreRef = useRef(null)
  useEffect(() => {
    if (!moreOpen) return
    function onDown(e) { if (moreRef.current && !moreRef.current.contains(e.target)) setMoreOpen(false) }
    function onKey(e) { if (e.key === 'Escape') setMoreOpen(false) }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [moreOpen])

  // The note panel: links and flashcards beside the note, one tab at a time. Its buttons sit in
  // the tag row; pressing the button of the tab that's showing closes the panel.
  const panelId = useId()
  const buttonRefs = { links: useRef(null), cards: useRef(null) }
  const tabRefs = { links: useRef(null), cards: useRef(null) }
  const focusTabOnOpen = useRef(false)
  const [cardCount, setCardCount] = useState(null)

  // The panel is fixed to the window's right edge. Where the editor runs under it, pad the
  // editor so the panel sits beside the note; in a narrow editor (the graph's split view),
  // padding would leave no room to write, so the panel overlays the note instead.
  const docRef = useRef(null)
  const [panelWidth, setPanelWidth] = useState(420)
  const [panelReserve, setPanelReserve] = useState(0)
  useLayoutEffect(() => {
    if (!notePanel) { setPanelReserve(0); return }
    function measure() {
      const box = docRef.current?.getBoundingClientRect()
      if (!box) return
      const overlap = Math.max(0, box.right - (window.innerWidth - panelWidth))
      setPanelReserve(box.width - overlap >= 560 ? overlap : 0)
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
    // selectedNodeId: the page (and so docRef) only exists once a note is open.
  }, [notePanel, panelWidth, selectedNodeId])
  function togglePanel(tab) {
    const next = notePanel === tab ? null : tab
    focusTabOnOpen.current = next !== null && notePanel === null
    onNotePanelChange?.(next)
  }
  function closePanel() {
    const opener = buttonRefs[notePanel]?.current
    onNotePanelChange?.(null)
    opener?.focus()
  }
  // Opened from a button: move focus into the panel, to its tab.
  useEffect(() => {
    if (notePanel && focusTabOnOpen.current) tabRefs[notePanel].current?.focus()
    focusTabOnOpen.current = false
  }, [notePanel]) // eslint-disable-line react-hooks/exhaustive-deps
  function onTabKeyDown(e) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const next = notePanel === 'links' ? 'cards' : 'links'
    onNotePanelChange?.(next)
    tabRefs[next].current?.focus()
  }
  // Escape closes the panel, except where a field uses Escape itself (to clear or cancel).
  function onPanelKeyDown(e) {
    if (e.key !== 'Escape' || e.defaultPrevented) return
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return
    e.preventDefault()
    closePanel()
  }

  // 'out' adds this note → another; 'in' adds another note → this one
  const [connDirection, setConnDirection] = useState('out')

  // Hover preview for connection chips; a chip can unmount under the cursor when the note changes
  const nodePreview = useNodePreview(graph, graphId)
  useEffect(() => { nodePreview.hide() }, [selectedNodeId]) // eslint-disable-line react-hooks/exhaustive-deps

  // Title on the page grows to fit long titles. Once it scrolls out of view, the top
  // bar shows it instead so you always know which note you're in.
  const titleRef = useRef(null)
  const [titleHidden, setTitleHidden] = useState(false)
  const [titleEdits, setTitleEdits] = useState(0)
  useLayoutEffect(() => {
    const el = titleRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [nodeTitle, selectedNodeId, pageWidth])

  useEffect(() => {
    const el = titleRef.current
    if (!el) return
    setTitleHidden(false)
    const root = findScrollParent(el)
    const observer = new IntersectionObserver(
      ([entry]) => setTitleHidden(!entry.isIntersecting),
      { root, rootMargin: '-56px 0px 0px 0px', threshold: 0 },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [selectedNodeId])

  // Re-sync editor content when the loaded note changes for the current node
  // (selectedNodeId switches are handled by the `key` on doc-editor remounting the content)
  useEffect(() => {
    if (!editor) return
    const note = graph.nodes?.[selectedNodeId]?.note || ''
    if (note !== editor.getHTML()) editor.commands.setContent(note, { emitUpdate: false })
  }, [editor, noteLoadVersion]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    editor?.setEditable(!nodeLoading, false)
  }, [editor, nodeLoading])

  function getNodeTitle(nodeId) { return graph.nodes?.[nodeId]?.title || nodeId }
  function getTagName(tagId) { return graph.tags?.[tagId]?.name || tagId }

  const outgoing = useMemo(
    () => localRels.map(({ targetNodeId, relationshipId }) => ({ targetNodeId, relTypeId: relationshipId })),
    [localRels]
  )
  const computedIncoming = useMemo(
    () => nodesList.flatMap(n => {
      if (n.id === selectedNodeId) return []
      return (n.relationships || [])
        .filter(r => r.targetNodeId === selectedNodeId)
        .map(r => ({ sourceNodeId: n.id, relTypeId: r.relationshipId }))
    }),
    [nodesList, selectedNodeId]
  )
  const isDraft = selectedNodeId === '__draft__'
  const incoming = isDraft ? draftIncoming : computedIncoming

  if (!selectedNodeId) {
    return (
      <div className="doc-empty">
        <div className="doc-empty-art" aria-hidden="true"><EditorIcon name="page" size={44} /></div>
        <h2>No note open</h2>
        <p>Pick a note from the sidebar, or start a new one.</p>
        {onCreateNode && (
          <button className="doc-empty-btn" onClick={onCreateNode}>
            <EditorIcon name="plus" size={16} /> New note
          </button>
        )}
      </div>
    )
  }

  const folderId = isDraft ? draftFolderId : graph.nodes?.[selectedNodeId]?.folderId
  const folder = folderId ? foldersList.find(f => f.id === folderId) : null

  // Clicking the empty part of the page (below the text) puts the cursor at the end,
  // the way a word processor behaves.
  function handlePageMouseDown(e) {
    if (!editor || nodeLoading) return
    if (e.target === e.currentTarget || e.target.classList?.contains('doc-page-fill')) {
      e.preventDefault()
      editor.commands.focus('end')
    }
  }

  function handleTitleKeyDown(e) {
    if (e.key === 'Enter' || (e.key === 'ArrowDown' && e.currentTarget.selectionStart === e.currentTarget.value.length)) {
      e.preventDefault()
      editor?.commands.focus('start')
    }
  }

  const confidenceTitle = memory
    ? `Measured from ${memory.reviews} review${memory.reviews === 1 ? '' : 's'} — the chance you'd still remember this a week from now. `
      + `Next review ${formatDue(memory.dueAt)}.${selfRating ? ` Self-rated ${selfRating}.` : ''}`
    : confidenceRate != null
      ? `Self-rated ${confidenceRate}/10. Review this note to measure it.`
      : 'No confidence yet. Rate it in Note details, or review the note.'

  return (
    <div className="doc" key={selectedNodeId} ref={docRef} style={panelReserve ? { paddingRight: panelReserve } : undefined}>

      <div className="doc-topbar">
        <div className="doc-titlebar">
          <div className="doc-crumbs">
            <span className="doc-crumb-folder" style={folder?.color ? { '--folder-color': folder.color } : undefined}>
              <EditorIcon name="folder" size={15} />
              {folder ? folder.name : 'Unfiled'}
            </span>
            <span className={`doc-crumb-title${titleHidden ? ' is-visible' : ''}`} aria-hidden={!titleHidden}>
              <span className="doc-crumb-sep">/</span>
              {nodeTitle || 'Untitled note'}
            </span>
            {isDraft && <span className="doc-draft-badge">Draft</span>}
          </div>

          <div className="doc-actions">
            {isDraft ? (
              <div className="draft-create-group" ref={folderDropdownRef}>
                <button
                  onClick={onConfirmDraft}
                  disabled={!nodeTitle.trim()}
                  title={nodeTitle.trim() ? 'Create note' : 'Give the note a title first'}
                  className={`doc-create-btn draft-create-main${foldersList.length > 0 ? ' draft-create-main--split' : ''}`}
                >
                  Create note
                  {draftFolderId && (() => {
                    const f = foldersList.find(f => f.id === draftFolderId)
                    return f ? (
                      <span className="draft-folder-badge" style={f.color ? { background: f.color } : undefined} />
                    ) : null
                  })()}
                </button>
                {foldersList.length > 0 && (
                  <button
                    className="doc-create-btn draft-create-chevron"
                    onClick={() => setFolderDropdownOpen(v => !v)}
                    title="Choose folder"
                    aria-label="Choose folder"
                    disabled={!nodeTitle.trim()}
                  >
                    <svg viewBox="0 0 8 5" fill="currentColor" width="8" height="5">
                      <path d="M0 0l4 5 4-5z"/>
                    </svg>
                  </button>
                )}
                {folderDropdownOpen && (
                  <div className="draft-folder-dropdown">
                    <button
                      className={`draft-folder-item${!draftFolderId ? ' selected' : ''}`}
                      onClick={() => { onSetDraftFolder(null); setFolderDropdownOpen(false) }}
                    >
                      <svg className="folder-icon folder-icon--unfiled" viewBox="0 0 16 16" fill="currentColor" width="12" height="12">
                        <path d="M1 3.5A1.5 1.5 0 012.5 2h3.764a.5.5 0 01.447.276L7.5 4H13.5A1.5 1.5 0 0115 5.5v7A1.5 1.5 0 0113.5 14h-11A1.5 1.5 0 011 12.5v-9z"/>
                      </svg>
                      Unfiled
                    </button>
                    {foldersList.map(f => (
                      <button
                        key={f.id}
                        className={`draft-folder-item${draftFolderId === f.id ? ' selected' : ''}`}
                        onClick={() => { onSetDraftFolder(f.id); setFolderDropdownOpen(false) }}
                      >
                        <svg className="folder-icon" viewBox="0 0 16 16" fill="currentColor" width="12" height="12" style={f.color ? { color: f.color } : undefined}>
                          <path d="M1 3.5A1.5 1.5 0 012.5 2h3.764a.5.5 0 01.447.276L7.5 4H13.5A1.5 1.5 0 0115 5.5v7A1.5 1.5 0 0113.5 14h-11A1.5 1.5 0 011 12.5v-9z"/>
                        </svg>
                        {f.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <>
                <SaveIndicator editor={editor} saveStatus={saveStatus} titleEdits={titleEdits} />
                <span
                  className={`doc-confidence${memory ? ' doc-confidence--measured' : ''}`}
                  title={confidenceTitle}
                  tabIndex={0}
                  aria-label={`Confidence ${confidenceRate != null ? confidenceRate : 'not set'}. ${confidenceTitle}`}
                >
                  <span className="doc-confidence-meter" aria-hidden="true">
                    <span style={{ width: `${confidenceRate != null ? Math.min(100, Math.max(0, confidenceRate * 10)) : 0}%` }} />
                  </span>
                  {confidenceRate != null ? confidenceRate : '—'}
                </span>
                <button
                  className={`doc-icon-btn${isPinned ? ' is-active' : ''}`}
                  onClick={onTogglePin}
                  title={isPinned ? 'Unpin note' : 'Pin note'}
                  aria-label={isPinned ? 'Unpin note' : 'Pin note'}
                  aria-pressed={!!isPinned}
                >
                  <EditorIcon name="pin" size={17} />
                </button>
                <button className="doc-icon-btn" onClick={onToggleMetadata} title="Note details" aria-label="Note details">
                  <EditorIcon name="info" size={18} />
                </button>
                <div className="doc-more" ref={moreRef}>
                  <button
                    className={`doc-icon-btn${moreOpen ? ' is-active' : ''}`}
                    onClick={() => setMoreOpen(v => !v)}
                    title="More"
                    aria-label="More note actions"
                    aria-haspopup="menu"
                    aria-expanded={moreOpen}
                  >
                    <EditorIcon name="more" size={18} />
                  </button>
                  {moreOpen && (
                    <div className="doc-more-menu" role="menu">
                      <button role="menuitem" onClick={() => { setMoreOpen(false); onReviewNote?.() }}>
                        <EditorIcon name="check" size={16} /> Review this note
                      </button>
                      <button role="menuitem" onClick={() => { setMoreOpen(false); onToggleMetadata?.() }}>
                        <EditorIcon name="info" size={16} /> Note details
                      </button>
                      <div className="doc-more-sep" />
                      <button role="menuitem" className="danger" onClick={() => { setMoreOpen(false); onDelete?.() }}>
                        <EditorIcon name="trash" size={16} /> Delete note
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        <NoteEditorToolbar
          editor={editor}
          onInsertNodeRef={handleInsertNodeRef}
          onInsertImages={files => insertImageFiles(getImageFiles(files))}
          canInsertImages={!isDraft && !!graphId && !nodeLoading}
          linkOpen={linkOpen}
          onLinkOpenChange={setLinkOpen}
        />
      </div>

      <div className={`doc-canvas doc-canvas--${pageWidth}`}>
        <article
          className={`doc-page${nodeLoading ? ' is-loading' : ''}`}
          data-paper={paper}
          onMouseDown={handlePageMouseDown}
        >
          <textarea
            ref={titleRef}
            className="doc-title"
            value={nodeTitle}
            onChange={e => { setNodeTitle(e.target.value.replace(/\n/g, ' ')); setTitleEdits(n => n + 1) }}
            onKeyDown={handleTitleKeyDown}
            placeholder="Untitled note"
            disabled={nodeLoading}
            rows={1}
            aria-label="Note title"
            autoFocus={isDraft}
          />

          {/* Tags under the title */}
          <div className="doc-tags">
            {localTags.map(tagId => {
              const tagColor = graph.tags?.[tagId]?.color
              return (
                <span
                  key={tagId}
                  className="tag-pill doc-tag"
                  style={tagColor ? { color: tagColor, borderColor: tagColor, background: tagColor + '20' } : undefined}
                >
                  {getTagName(tagId)}
                  <button className="pill-remove" onClick={() => onRemoveTag(tagId)} title="Remove tag" aria-label={`Remove tag ${getTagName(tagId)}`}><span className="app-icon icon-close" /></button>
                </span>
              )
            })}
            {tagsList.length === 0
              ? localTags.length === 0 && <span className="doc-tags-hint">No tags yet — add some under ⋯ › Tags & relationships.</span>
              : tagsList.some(t => !localTags.includes(t.id)) && (
                  <div className="doc-tag-picker">
                    <SearchSelect
                      value=""
                      onChange={tagId => { if (tagId) onAddTag(tagId) }}
                      options={tagsList
                        .filter(t => !localTags.includes(t.id))
                        .map(t => ({ id: t.id, label: t.name }))}
                      placeholder="+ Add tag"
                    />
                  </div>
                )}
            <div className="doc-panel-buttons">
              <button
                ref={buttonRefs.links}
                type="button"
                className={`doc-links-summary${notePanel === 'links' ? ' is-active' : ''}`}
                onClick={() => togglePanel('links')}
                aria-expanded={notePanel === 'links'}
                aria-controls={panelId}
                aria-label={`Linked notes: ${linkSummary(splitLinks(outgoing, incoming, graph.relationships))}`}
                title={notePanel === 'links' ? 'Hide linked notes' : 'Show linked notes'}
              >
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="6" r="2.5" /><circle cx="18" cy="18" r="2.5" /><path d="M8.3 11l7.4-3.8M8.3 13l7.4 3.8" /></svg>
                {linkSummary(splitLinks(outgoing, incoming, graph.relationships))}
              </button>
              <button
                ref={buttonRefs.cards}
                type="button"
                className={`doc-links-summary${notePanel === 'cards' ? ' is-active' : ''}`}
                onClick={() => togglePanel('cards')}
                aria-expanded={notePanel === 'cards'}
                aria-controls={panelId}
                aria-label={isDraft ? 'Flashcards' : `Flashcards: ${cardCount ?? 'loading'}`}
                title={notePanel === 'cards' ? 'Hide flashcards' : 'Show flashcards'}
              >
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="6" width="14" height="13" rx="2" /><path d="M7 3h12a2 2 0 012 2v11" /></svg>
                {isDraft || cardCount == null ? 'Flashcards' : `${cardCount} card${cardCount === 1 ? '' : 's'}`}
              </button>
            </div>
          </div>

          <div ref={editorContentRef} className="doc-body">
            <EditorContent editor={editor} className="note-editor" />
          </div>
          <div className="doc-page-fill" aria-hidden="true" />
        </article>

        <NoteSelectionMenu editor={editor} onInsertNodeRef={handleInsertNodeRef} />

        <SidePanel
          title="This note"
          isOpen={!!notePanel}
          onClose={closePanel}
          defaultWidth={420}
          className="note-panel"
          onWidthChange={setPanelWidth}
        >
          <div id={panelId} className="note-panel-inner" onKeyDown={onPanelKeyDown}>
            <div className="note-panel-tabs" role="tablist" aria-label="Note panel">
              {[['links', 'Linked notes'], ['cards', 'Flashcards']].map(([tab, label]) => (
                <button
                  key={tab}
                  ref={tabRefs[tab]}
                  type="button"
                  role="tab"
                  id={`${panelId}-${tab}-tab`}
                  aria-selected={notePanel === tab}
                  aria-controls={`${panelId}-${tab}`}
                  tabIndex={notePanel === tab ? 0 : -1}
                  className={`note-panel-tab${notePanel === tab ? ' is-active' : ''}`}
                  onClick={() => onNotePanelChange?.(tab)}
                  onKeyDown={onTabKeyDown}
                >
                  {label}
                </button>
              ))}
            </div>
            {/* Both tabs stay mounted, so the Flashcards button knows its count while hidden. */}
            <div role="tabpanel" id={`${panelId}-links`} aria-labelledby={`${panelId}-links-tab`} hidden={notePanel !== 'links'}>
              <NoteConnections
                graph={graph}
                selectedNodeId={selectedNodeId}
                nodeTitle={nodeTitle}
                isDraft={isDraft}
                outgoing={outgoing}
                incoming={incoming}
                nodesList={nodesList}
                relTypesList={relTypesList}
                connTarget={connTarget} setConnTarget={setConnTarget}
                connRelType={connRelType} setConnRelType={setConnRelType}
                connInverseTarget={connInverseTarget} setConnInverseTarget={setConnInverseTarget}
                connInverseRelType={connInverseRelType} setConnInverseRelType={setConnInverseRelType}
                direction={connDirection} setDirection={setConnDirection}
                onAddConnection={onAddConnection}
                onAddInverseConnection={onAddInverseConnection}
                onRemoveConnection={onRemoveConnection}
                onRemoveIncoming={onRemoveIncoming || ((sourceId, relTypeId) => isDraft && onRemoveDraftIncoming(sourceId, relTypeId))}
                onCreateRelType={onCreateRelType}
                onNavigate={onNavigate}
                preview={nodePreview}
              />
            </div>
            <div role="tabpanel" id={`${panelId}-cards`} aria-labelledby={`${panelId}-cards-tab`} hidden={notePanel !== 'cards'}>
              {isDraft
                ? <p className="note-panel-empty">Save the note to add flashcards.</p>
                : (
                  <NodeFlashcards
                    graphId={graphId}
                    nodeId={selectedNodeId}
                    onError={onError}
                    onCardsChanged={onCardsChanged}
                    onReview={onReviewNote}
                    onCountChange={setCardCount}
                  />
                )}
            </div>
          </div>
        </SidePanel>
      </div>

      <footer className="doc-statusbar">
        <DocStats editor={editor} />
        <div className="doc-statusbar-controls">
          <div className="doc-seg" role="group" aria-label="Page style">
            <button
              className={paper === 'dark' ? 'is-active' : ''}
              onClick={() => setPaper('dark')}
              aria-pressed={paper === 'dark'}
              title="Dark page"
            >
              <EditorIcon name="moon" size={14} /> <span className="doc-seg-label">Dark</span>
            </button>
            <button
              className={paper === 'light' ? 'is-active' : ''}
              onClick={() => setPaper('light')}
              aria-pressed={paper === 'light'}
              title="Light page, like paper"
            >
              <EditorIcon name="sun" size={14} /> <span className="doc-seg-label">Light</span>
            </button>
          </div>
          <div className="doc-seg" role="group" aria-label="Page width">
            <button
              className={pageWidth === 'page' ? 'is-active' : ''}
              onClick={() => setPageWidth('page')}
              aria-pressed={pageWidth === 'page'}
              title="Page width, easier to read"
            >
              <EditorIcon name="widthNarrow" size={14} /> <span className="doc-seg-label">Page</span>
            </button>
            <button
              className={pageWidth === 'wide' ? 'is-active' : ''}
              onClick={() => setPageWidth('wide')}
              aria-pressed={pageWidth === 'wide'}
              title="Use the full width"
            >
              <EditorIcon name="widthWide" size={14} /> <span className="doc-seg-label">Wide</span>
            </button>
          </div>
        </div>
      </footer>

      {/* Node-ref picker */}
      {refPicker && (
        <div
          ref={refPickerRef}
          className="node-ref-picker"
          style={{ top: refPicker.y, left: refPicker.x }}
        >
          <input
            className="node-ref-picker-search"
            autoFocus
            placeholder="Search notes…"
            aria-label="Search notes to link"
            value={refPicker.query}
            onChange={e => setRefPicker(p => ({ ...p, query: e.target.value }))}
          />
          <div className="node-ref-picker-list">
            {nodesList
              .filter(n => n.id !== selectedNodeId && n.id !== '__draft__')
              .filter(n => !refPicker.query || (n.title || '').toLowerCase().includes(refPicker.query.toLowerCase()))
              .slice(0, 30)
              .map(n => (
                <button
                  key={n.id}
                  className="node-ref-picker-item"
                  onMouseDown={e => { e.preventDefault(); handlePickNode(n) }}
                >
                  {n.title || '(untitled)'}
                </button>
              ))
            }
            {nodesList.filter(n => n.id !== selectedNodeId && n.id !== '__draft__' &&
              (!refPicker.query || (n.title || '').toLowerCase().includes(refPicker.query.toLowerCase()))
            ).length === 0 && (
              <div className="node-ref-picker-empty">No notes found</div>
            )}
          </div>
        </div>
      )}

      <NodePreviewCard
        preview={nodePreview.preview}
        title={nodePreview.preview ? getNodeTitle(nodePreview.preview.nodeId) : ''}
      />

    </div>
  )
})

export default NodeEditor
