// When each notegraph was last opened on this device, so the home screen can list
// recent work first. The server's UpdatedAt only moves on name/description edits,
// not on note edits, so it can't answer "what was I working on".
const STORAGE_KEY = 'graphnotelm:lastOpened'

function read(storage) {
  try {
    const parsed = JSON.parse(storage.getItem(STORAGE_KEY) || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

export function getLastOpened(storage = localStorage) {
  return read(storage)
}

export function markGraphOpened(graphId, now = Date.now(), storage = localStorage) {
  if (!graphId) return
  const map = read(storage)
  map[graphId] = now
  try { storage.setItem(STORAGE_KEY, JSON.stringify(map)) } catch { /* storage full or blocked */ }
}

export function forgetGraph(graphId, storage = localStorage) {
  const map = read(storage)
  if (!(graphId in map)) return
  delete map[graphId]
  try { storage.setItem(STORAGE_KEY, JSON.stringify(map)) } catch { /* storage full or blocked */ }
}

// "just now", "5 min ago", "3 hr ago", "Yesterday", "4 days ago", then a date.
export function formatRelativeTime(timestamp, now = Date.now()) {
  if (timestamp == null || Number.isNaN(timestamp)) return null
  const diff = Math.max(0, now - timestamp)
  const minute = 60_000
  const hour = 60 * minute
  const day = 24 * hour
  if (diff < minute) return 'just now'
  if (diff < hour) return `${Math.floor(diff / minute)} min ago`
  if (diff < day) return `${Math.floor(diff / hour)} hr ago`
  if (diff < 2 * day) return 'Yesterday'
  if (diff < 7 * day) return `${Math.floor(diff / day)} days ago`
  const date = new Date(timestamp)
  const sameYear = date.getFullYear() === new Date(now).getFullYear()
  return date.toLocaleDateString(undefined, sameYear
    ? { month: 'short', day: 'numeric' }
    : { month: 'short', day: 'numeric', year: 'numeric' })
}

// Sorts graphs for the home screen. 'recent' puts opened graphs first (newest first),
// then never-opened graphs by creation date.
export function sortGraphs(graphs, sortBy, lastOpened = {}) {
  const list = [...graphs]
  const created = g => (g.createdAt ? Date.parse(g.createdAt) : 0) || 0
  if (sortBy === 'name') {
    return list.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
  }
  if (sortBy === 'created') {
    return list.sort((a, b) => created(b) - created(a))
  }
  return list.sort((a, b) => {
    const oa = lastOpened[a.id] ?? 0
    const ob = lastOpened[b.id] ?? 0
    if (oa !== ob) return ob - oa
    return created(b) - created(a)
  })
}
