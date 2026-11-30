import { describe, it, expect } from 'vitest'
import { getLastOpened, markGraphOpened, forgetGraph, formatRelativeTime, sortGraphs } from './recentGraphs'

function memoryStorage(initial = {}) {
  const data = { ...initial }
  return {
    getItem: k => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v) },
  }
}

describe('last opened tracking', () => {
  it('records and forgets graphs', () => {
    const storage = memoryStorage()
    markGraphOpened('a', 100, storage)
    markGraphOpened('b', 200, storage)
    expect(getLastOpened(storage)).toEqual({ a: 100, b: 200 })
    forgetGraph('a', storage)
    expect(getLastOpened(storage)).toEqual({ b: 200 })
  })

  it('treats corrupt storage as empty', () => {
    const storage = memoryStorage({ 'graphnotelm:lastOpened': 'not json' })
    expect(getLastOpened(storage)).toEqual({})
    markGraphOpened('a', 5, storage)
    expect(getLastOpened(storage)).toEqual({ a: 5 })
  })
})

describe('formatRelativeTime', () => {
  const now = new Date(2026, 5, 15, 12).getTime()
  it('uses relative words for recent times', () => {
    expect(formatRelativeTime(now - 10_000, now)).toBe('just now')
    expect(formatRelativeTime(now - 5 * 60_000, now)).toBe('5 min ago')
    expect(formatRelativeTime(now - 3 * 3_600_000, now)).toBe('3 hr ago')
    expect(formatRelativeTime(now - 30 * 3_600_000, now)).toBe('Yesterday')
    expect(formatRelativeTime(now - 4 * 86_400_000, now)).toBe('4 days ago')
  })
  it('returns null without a timestamp', () => {
    expect(formatRelativeTime(null, now)).toBeNull()
  })
})

describe('sortGraphs', () => {
  const graphs = [
    { id: 'a', name: 'beta', createdAt: '2026-01-01T00:00:00Z' },
    { id: 'b', name: 'Alpha', createdAt: '2026-03-01T00:00:00Z' },
    { id: 'c', name: 'gamma', createdAt: '2026-02-01T00:00:00Z' },
  ]
  it('puts opened graphs first, then newest created', () => {
    expect(sortGraphs(graphs, 'recent', { a: 10 }).map(g => g.id)).toEqual(['a', 'b', 'c'])
  })
  it('sorts by name ignoring case', () => {
    expect(sortGraphs(graphs, 'name').map(g => g.id)).toEqual(['b', 'a', 'c'])
  })
  it('sorts by creation date, newest first', () => {
    expect(sortGraphs(graphs, 'created').map(g => g.id)).toEqual(['b', 'c', 'a'])
  })
})
