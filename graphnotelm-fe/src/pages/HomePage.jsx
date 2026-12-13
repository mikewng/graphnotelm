import { useState, useEffect, useRef, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { noteGraphApi } from '../api'
import Modal from '../components/Modal'
import SettingsModal from '../components/settings/SettingsModal'
import GraphThumbnail, { graphHue } from '../components/GraphThumbnail'
import { getLastOpened, markGraphOpened, forgetGraph, formatRelativeTime, sortGraphs } from '../utils/recentGraphs'
import './HomePage.css'
import { useAiToolsEnabled } from '../utils/aiTools'

const VIEW_MODE_KEY = 'graphnotelm:homeViewMode'
const SORT_KEY = 'graphnotelm:homeSort'

const SORT_OPTIONS = [
  { id: 'recent', label: 'Last opened' },
  { id: 'name', label: 'Name' },
  { id: 'created', label: 'Date created' },
]

function formatCreated(iso) {
  if (!iso) return null
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return null
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

// Closes a popover when the user clicks outside it or presses Escape.
function useDismiss(open, ref, onClose) {
  useEffect(() => {
    if (!open) return
    function onDown(e) { if (ref.current && !ref.current.contains(e.target)) onClose() }
    function onKey(e) { if (e.key === 'Escape') onClose() }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open, ref, onClose])
}

function Icon({ name, size = 16 }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }
  switch (name) {
    case 'search': return <svg {...common}><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
    case 'plus': return <svg {...common}><path d="M12 5v14M5 12h14" /></svg>
    case 'sparkle': return <svg {...common}><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" /><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" /></svg>
    case 'upload': return <svg {...common}><path d="M12 15V4M7.5 8.5L12 4l4.5 4.5" /><path d="M4 15v3a2 2 0 002 2h12a2 2 0 002-2v-3" /></svg>
    case 'grid': return <svg {...common}><rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect x="4" y="13" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" /></svg>
    case 'list': return <svg {...common}><path d="M9 6h11M9 12h11M9 18h11" /><circle cx="4.5" cy="6" r="1" /><circle cx="4.5" cy="12" r="1" /><circle cx="4.5" cy="18" r="1" /></svg>
    case 'more': return <svg {...common} strokeWidth="2.6"><path d="M12 5.5v.01M12 12v.01M12 18.5v.01" /></svg>
    case 'gear': return <svg {...common}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" /></svg>
    case 'logout': return <svg {...common}><path d="M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3" /><path d="M10 17l-5-5 5-5M5 12h11" /></svg>
    case 'open': return <svg {...common}><path d="M14 4h6v6M20 4l-9 9" /><path d="M18 14v4a2 2 0 01-2 2H6a2 2 0 01-2-2V8a2 2 0 012-2h4" /></svg>
    case 'edit': return <svg {...common}><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></svg>
    case 'archive': return <svg {...common}><rect x="3" y="4" width="18" height="4" rx="1" /><path d="M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8M10 12h4" /></svg>
    case 'restore': return <svg {...common}><path d="M4 12a8 8 0 108-8 8.5 8.5 0 00-6 2.5L4 8.5" /><path d="M4 4v4.5h4.5" /></svg>
    case 'trash': return <svg {...common}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3" /></svg>
    case 'logo': return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M7 7l10 4M7 7l3 10M17 11l-7 6" stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.6" />
        <circle cx="7" cy="7" r="3" fill="currentColor" />
        <circle cx="17" cy="11" r="2.4" fill="currentColor" />
        <circle cx="10" cy="17" r="2.2" fill="currentColor" />
      </svg>
    )
    default: return null
  }
}

function CardMenu({ graph, archived, onOpen, onEdit, onArchive, onRestore, onHardDelete }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useDismiss(open, ref, () => setOpen(false))
  const run = fn => e => { e.stopPropagation(); setOpen(false); fn(graph) }
  return (
    <div className="card-menu" ref={ref} onClick={e => e.stopPropagation()}>
      <button
        className="card-menu-trigger"
        onClick={() => setOpen(v => !v)}
        aria-label={`More actions for ${graph.name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        title="More actions"
      >
        <Icon name="more" size={16} />
      </button>
      {open && (
        <div className="card-menu-list" role="menu">
          {archived ? (
            <>
              <button role="menuitem" onClick={run(onRestore)}><Icon name="restore" />Restore</button>
              <div className="card-menu-sep" />
              <button role="menuitem" className="danger" onClick={run(onHardDelete)}><Icon name="trash" />Delete forever</button>
            </>
          ) : (
            <>
              <button role="menuitem" onClick={run(onOpen)}><Icon name="open" />Open</button>
              <button role="menuitem" onClick={run(onEdit)}><Icon name="edit" />Rename &amp; describe</button>
              <div className="card-menu-sep" />
              <button role="menuitem" className="danger" onClick={run(onArchive)}><Icon name="archive" />Move to archive</button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

export default function HomePage() {
  const aiTools = useAiToolsEnabled()
  const [graphs, setGraphs] = useState([])
  const [graphsLoaded, setGraphsLoaded] = useState(false)
  const [archivedGraphs, setArchivedGraphs] = useState([])
  const [archivedLoaded, setArchivedLoaded] = useState(false)
  const [view, setView] = useState('active') // 'active' | 'archived'
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const [modal, setModal] = useState(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const [viewMode, setViewMode] = useState(() => localStorage.getItem(VIEW_MODE_KEY) === 'list' ? 'list' : 'grid')
  const [sortBy, setSortBy] = useState(() => {
    const saved = localStorage.getItem(SORT_KEY)
    return SORT_OPTIONS.some(o => o.id === saved) ? saved : 'recent'
  })
  const [lastOpened, setLastOpened] = useState(() => getLastOpened())
  const navigate = useNavigate()
  const importInputRef = useRef(null)
  const searchRef = useRef(null)
  const accountRef = useRef(null)
  useDismiss(accountOpen, accountRef, () => setAccountOpen(false))

  // ── Generate from extract ──────────────────────────────────────────────────
  const [showExtract, setShowExtract] = useState(false)
  const [extractName, setExtractName] = useState('')
  const [extractContent, setExtractContent] = useState('')
  const [extractLoading, setExtractLoading] = useState(false)

  useEffect(() => {
    noteGraphApi.list()
      .then(setGraphs)
      .catch(err => setError(err.message))
      .finally(() => setGraphsLoaded(true))
  }, [])

  // "/" jumps to search, as in most document apps.
  useEffect(() => {
    function onKey(e) {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return
      const tag = document.activeElement?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || document.activeElement?.isContentEditable) return
      e.preventDefault()
      searchRef.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  function loadArchived() {
    noteGraphApi.listArchived()
      .then(setArchivedGraphs)
      .catch(err => setError(err.message))
      .finally(() => setArchivedLoaded(true))
  }

  function handleViewToggle(v) {
    if (v === view) return
    setView(v)
    setSearch('')
    if (v === 'archived') loadArchived()
  }

  function changeViewMode(mode) {
    setViewMode(mode)
    localStorage.setItem(VIEW_MODE_KEY, mode)
  }

  function changeSort(value) {
    setSortBy(value)
    localStorage.setItem(SORT_KEY, value)
  }

  function openGraph(g) {
    markGraphOpened(g.id)
    setLastOpened(getLastOpened())
    navigate(`/notegraph/${g.id}`, { state: { name: g.name } })
  }

  // ── Active graph actions ───────────────────────────────────────────────────
  function handleEdit(g) {
    setModal({
      type: 'input',
      title: 'Rename notegraph',
      confirmLabel: 'Save',
      fields: [
        { key: 'name', label: 'Name', placeholder: 'Collection name...', defaultValue: g.name },
        { key: 'description', label: 'Description', placeholder: 'Optional description...', defaultValue: g.description || '', required: false },
      ],
      onConfirm: async ({ name, description }) => {
        try {
          await noteGraphApi.editMetadata(g.id, { name, description: description || null })
          setGraphs(prev => prev.map(x => x.id === g.id ? { ...x, name, description } : x))
        } catch (err) { setError(err.message) }
      },
    })
  }

  function handleArchive(g) {
    setModal({
      type: 'confirm',
      title: 'Move to archive',
      message: `Archive "${g.name}"? You can restore it from the Archive tab.`,
      confirmLabel: 'Archive',
      danger: true,
      onConfirm: async () => {
        try {
          await noteGraphApi.delete(g.id)
          setGraphs(prev => prev.filter(x => x.id !== g.id))
        } catch (err) { setError(err.message) }
      },
    })
  }

  // ── Archived graph actions ─────────────────────────────────────────────────
  function handleUnarchive(g) {
    setModal({
      type: 'confirm',
      title: 'Restore notegraph',
      message: `Restore "${g.name}" to your notegraphs?`,
      confirmLabel: 'Restore',
      onConfirm: async () => {
        try {
          await noteGraphApi.unarchive(g.id)
          setArchivedGraphs(prev => prev.filter(x => x.id !== g.id))
          noteGraphApi.list().then(setGraphs).catch(err => setError(err.message))
        } catch (err) { setError(err.message) }
      },
    })
  }

  function handleHardDelete(g) {
    setModal({
      type: 'confirm',
      title: 'Permanently delete',
      message: `Permanently delete "${g.name}"? This cannot be undone and all data will be lost forever.`,
      confirmLabel: 'Delete Forever',
      danger: true,
      onConfirm: async () => {
        try {
          await noteGraphApi.hardDelete(g.id)
          setArchivedGraphs(prev => prev.filter(x => x.id !== g.id))
          forgetGraph(g.id)
        } catch (err) { setError(err.message) }
      },
    })
  }

  async function handleImport(e) {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ''
    try {
      const text = await file.text()
      const data = JSON.parse(text)
      const result = await noteGraphApi.import(data)
      if (result?.id) openGraph({ id: result.id, name: result.name })
    } catch (err) { setError(err.message || 'Invalid JSON file.') }
  }

  function handleCreate() {
    setModal({
      type: 'input',
      title: 'New notegraph',
      confirmLabel: 'Create',
      fields: [
        { key: 'name', label: 'Name', placeholder: 'e.g. Biology 101, Reading notes…' },
        { key: 'description', label: 'Description', placeholder: 'Optional description...', required: false },
      ],
      onConfirm: async ({ name, description }) => {
        try {
          const created = await noteGraphApi.create({ name, ...(description ? { description } : {}) })
          openGraph({ id: created.id, name })
        } catch (err) { setError(err.message) }
      },
    })
  }

  function closeExtract() {
    setShowExtract(false)
    setExtractName('')
    setExtractContent('')
  }

  async function handleExtractGenerate() {
    if (!extractContent.trim()) return
    setExtractLoading(true)
    try {
      const created = await noteGraphApi.createFromExtract({
        name: extractName.trim() || null,
        content: extractContent,
      })
      closeExtract()
      if (created?.id) openGraph({ id: created.id, name: created.name })
    } catch (err) { setError(err.message) }
    finally { setExtractLoading(false) }
  }

  function handleLogout() {
    localStorage.removeItem('token')
    navigate('/auth')
  }

  const source = view === 'active' ? graphs : archivedGraphs
  const loaded = view === 'active' ? graphsLoaded : archivedLoaded
  const displayList = useMemo(() => {
    const q = search.trim().toLowerCase()
    const filtered = q
      ? source.filter(g => g.name.toLowerCase().includes(q) || (g.description || '').toLowerCase().includes(q))
      : source
    return sortGraphs(filtered, sortBy, lastOpened)
  }, [source, search, sortBy, lastOpened])

  const archived = view === 'archived'

  function metaLine(g) {
    const opened = formatRelativeTime(lastOpened[g.id])
    if (opened && !archived) return `Opened ${opened}`
    const created = formatCreated(g.createdAt)
    return created ? `Created ${created}` : ''
  }

  return (
    <div className="page home">
      <Modal modal={modal} onCancel={() => setModal(null)} />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />

      {aiTools && showExtract && (
        <div className="extract-backdrop" onClick={e => { if (e.target === e.currentTarget && !extractLoading) closeExtract() }}>
          <div className="extract-modal" role="dialog" aria-modal="true" aria-labelledby="extract-title">
            <div className="extract-header">
              <span id="extract-title">Generate a notegraph with AI</span>
              <button className="btn-ghost btn-icon-sm" onClick={closeExtract} disabled={extractLoading} aria-label="Close">
                <span className="app-icon icon-close" />
              </button>
            </div>
            <p className="extract-hint">Paste lecture notes, an article, or any text. The AI pulls out the key concepts, writes a note for each, and links them into a graph.</p>
            <input
              className="extract-name-input"
              value={extractName}
              onChange={e => setExtractName(e.target.value)}
              placeholder="Graph name (optional)"
              disabled={extractLoading}
              aria-label="Graph name"
            />
            <textarea
              className="extract-textarea"
              value={extractContent}
              onChange={e => setExtractContent(e.target.value)}
              placeholder="Paste your content here..."
              disabled={extractLoading}
              aria-label="Content to turn into a notegraph"
              autoFocus
            />
            {extractLoading && (
              <p className="extract-progress">
                <span className="generate-spinner" /> Building your knowledge graph — this may take a moment…
              </p>
            )}
            <div className="extract-footer">
              <button className="btn-ghost" onClick={closeExtract} disabled={extractLoading}>Cancel</button>
              <button
                className="extract-submit"
                onClick={handleExtractGenerate}
                disabled={!extractContent.trim() || extractLoading}
              >
                {extractLoading ? 'Generating…' : '✦ Generate'}
              </button>
            </div>
          </div>
        </div>
      )}

      <header className="home-header">
        <div className="home-brand">
          <span className="home-logo"><Icon name="logo" size={22} /></span>
          <span className="home-brand-name">GraphNoteLM</span>
        </div>

        <label className="home-search">
          <Icon name="search" size={16} />
          <input
            ref={searchRef}
            type="search"
            placeholder={archived ? 'Search archive' : 'Search notegraphs'}
            value={search}
            onChange={e => setSearch(e.target.value)}
            onKeyDown={e => { if (e.key === 'Escape') { setSearch(''); e.currentTarget.blur() } }}
            aria-label="Search notegraphs"
          />
          {!search && <kbd className="home-search-kbd" aria-hidden="true">/</kbd>}
        </label>

        <div className="home-header-actions">
          <button className="home-icon-btn" onClick={() => setSettingsOpen(true)} title="Settings" aria-label="Settings">
            <Icon name="gear" size={18} />
          </button>
          <div className="home-account" ref={accountRef}>
            <button
              className="home-icon-btn"
              onClick={() => setAccountOpen(v => !v)}
              title="Account"
              aria-label="Account"
              aria-haspopup="menu"
              aria-expanded={accountOpen}
            >
              <span className="home-avatar" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0116 0" /></svg>
              </span>
            </button>
            {accountOpen && (
              <div className="card-menu-list home-account-menu" role="menu">
                <button role="menuitem" onClick={() => { setAccountOpen(false); setSettingsOpen(true) }}><Icon name="gear" />Settings</button>
                <div className="card-menu-sep" />
                <button role="menuitem" onClick={handleLogout}><Icon name="logout" />Log out</button>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="home-scroll">
        {!archived && (
          <section className="home-start" aria-labelledby="home-start-title">
            <div className="home-start-inner">
              <h2 id="home-start-title" className="home-section-title">Start a new notegraph</h2>
              <div className="home-start-grid">
                <button className="start-card" onClick={handleCreate}>
                  <span className="start-card-art start-card-art--blank"><Icon name="plus" size={34} /></span>
                  <span className="start-card-label">Blank notegraph</span>
                  <span className="start-card-sub">Start from an empty page</span>
                </button>
                {aiTools && (
                  <button className="start-card" onClick={() => setShowExtract(true)}>
                    <span className="start-card-art start-card-art--ai"><Icon name="sparkle" size={30} /></span>
                    <span className="start-card-label">Generate with AI</span>
                    <span className="start-card-sub">Turn pasted text into linked notes</span>
                  </button>
                )}
                <button className="start-card" onClick={() => importInputRef.current.click()}>
                  <span className="start-card-art start-card-art--import"><Icon name="upload" size={30} /></span>
                  <span className="start-card-label">Import</span>
                  <span className="start-card-sub">Open an exported .json file</span>
                </button>
                <input ref={importInputRef} type="file" accept=".json,application/json" hidden onChange={handleImport} />
              </div>
            </div>
          </section>
        )}

        <section className="home-body" aria-label={archived ? 'Archived notegraphs' : 'Your notegraphs'}>
          <div className="home-toolbar">
            <div className="home-tabs" role="tablist">
              <button role="tab" aria-selected={!archived} className={`home-tab${!archived ? ' active' : ''}`} onClick={() => handleViewToggle('active')}>
                {search ? 'Results' : 'Recent notegraphs'}
              </button>
              <button role="tab" aria-selected={archived} className={`home-tab${archived ? ' active' : ''}`} onClick={() => handleViewToggle('archived')}>
                Archive
              </button>
            </div>
            <div className="home-toolbar-right">
              {loaded && (
                <span className="home-count">{displayList.length} {displayList.length === 1 ? 'notegraph' : 'notegraphs'}</span>
              )}
              <label className="home-sort">
                <span>Sort</span>
                <select value={sortBy} onChange={e => changeSort(e.target.value)} aria-label="Sort notegraphs">
                  {SORT_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                </select>
              </label>
              <div className="home-viewmode" role="group" aria-label="Layout">
                <button className={viewMode === 'grid' ? 'active' : ''} onClick={() => changeViewMode('grid')} aria-pressed={viewMode === 'grid'} title="Grid view" aria-label="Grid view">
                  <Icon name="grid" size={15} />
                </button>
                <button className={viewMode === 'list' ? 'active' : ''} onClick={() => changeViewMode('list')} aria-pressed={viewMode === 'list'} title="List view" aria-label="List view">
                  <Icon name="list" size={15} />
                </button>
              </div>
            </div>
          </div>

          {error && (
            <p className="home-error" role="alert">
              {error}
              <button className="home-error-close" onClick={() => setError('')} aria-label="Dismiss"><span className="app-icon icon-close" /></button>
            </p>
          )}

          {!loaded ? (
            <div className={viewMode === 'grid' ? 'graph-grid' : 'graph-rows'} aria-busy="true">
              {Array.from({ length: viewMode === 'grid' ? 4 : 3 }, (_, i) => (
                <div key={i} className={viewMode === 'grid' ? 'graph-card graph-card--skeleton' : 'graph-row graph-row--skeleton'} />
              ))}
            </div>
          ) : displayList.length === 0 ? (
            <div className="graph-empty">
              {search ? (
                <p>No notegraphs match “{search}”.</p>
              ) : archived ? (
                <p>Nothing in the archive. Archived notegraphs show up here.</p>
              ) : (
                <>
                  <div className="graph-empty-art"><GraphThumbnail id="welcome" /></div>
                  <p className="graph-empty-title">No notegraphs yet</p>
                  <p>A notegraph is a collection of notes that link to each other.<br />Start with a blank one, or let AI build one from text you paste.</p>
                  <button className="home-primary" onClick={handleCreate}><Icon name="plus" size={15} />New notegraph</button>
                </>
              )}
            </div>
          ) : viewMode === 'grid' ? (
            <ul className="graph-grid">
              {displayList.map(g => (
                <li key={g.id}>
                  <div
                    className={`graph-card${archived ? ' graph-card--archived' : ''}`}
                    style={{ '--card-hue': graphHue(g.id) }}
                  >
                    <button
                      className="graph-card-open"
                      onClick={() => !archived && openGraph(g)}
                      disabled={archived}
                      aria-label={archived ? `${g.name} (archived)` : `Open ${g.name}`}
                    >
                      <span className="graph-card-thumb"><GraphThumbnail id={g.id} muted={archived} /></span>
                      <span className="graph-card-text">
                        <span className="graph-card-name">{g.name}</span>
                        <span className={`graph-card-desc${g.description ? '' : ' is-empty'}`}>{g.description || 'No description'}</span>
                      </span>
                    </button>
                    <div className="graph-card-footer">
                      <span className="graph-card-meta">{metaLine(g)}</span>
                      <CardMenu
                        graph={g}
                        archived={archived}
                        onOpen={openGraph}
                        onEdit={handleEdit}
                        onArchive={handleArchive}
                        onRestore={handleUnarchive}
                        onHardDelete={handleHardDelete}
                      />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="graph-rows" role="table" aria-label="Notegraphs">
              <div className="graph-row graph-row--head" role="row">
                <span role="columnheader">Name</span>
                <span role="columnheader" className="graph-row-col-opened">{archived ? 'Created' : 'Last opened'}</span>
                <span role="columnheader" className="graph-row-col-menu"><span className="sr-only">Actions</span></span>
              </div>
              {displayList.map(g => (
                <div key={g.id} className={`graph-row${archived ? ' graph-row--archived' : ''}`} role="row" style={{ '--card-hue': graphHue(g.id) }}>
                  <button className="graph-row-main" role="cell" onClick={() => !archived && openGraph(g)} disabled={archived}>
                    <span className="graph-row-dot" aria-hidden="true" />
                    <span className="graph-row-text">
                      <span className="graph-row-name">{g.name}</span>
                      {g.description && <span className="graph-row-desc">{g.description}</span>}
                    </span>
                  </button>
                  <span className="graph-row-col-opened" role="cell">
                    {archived
                      ? formatCreated(g.createdAt) || '—'
                      : formatRelativeTime(lastOpened[g.id]) || '—'}
                  </span>
                  <span className="graph-row-col-menu" role="cell">
                    <CardMenu
                      graph={g}
                      archived={archived}
                      onOpen={openGraph}
                      onEdit={handleEdit}
                      onArchive={handleArchive}
                      onRestore={handleUnarchive}
                      onHardDelete={handleHardDelete}
                    />
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
