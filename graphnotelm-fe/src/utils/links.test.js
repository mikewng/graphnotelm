import { describe, expect, it } from 'vitest'
import { linkExists, linkSummary, splitLinks } from './links'

const relationships = {
  dep: { name: 'depends on' },
  rel: { name: 'related to', isBidirectional: true },
}

describe('splitLinks', () => {
  it('keeps one-way links in their direction', () => {
    const r = splitLinks([{ targetNodeId: 'b', relTypeId: 'dep' }], [{ sourceNodeId: 'c', relTypeId: 'dep' }], relationships)
    expect(r.out).toEqual([{ targetNodeId: 'b', relTypeId: 'dep' }])
    expect(r.in).toEqual([{ sourceNodeId: 'c', relTypeId: 'dep' }])
    expect(r.both).toEqual([])
  })

  it('moves two-way links into both, whichever note stores them', () => {
    const r = splitLinks([{ targetNodeId: 'b', relTypeId: 'rel' }], [{ sourceNodeId: 'c', relTypeId: 'rel' }], relationships)
    expect(r.out).toEqual([])
    expect(r.in).toEqual([])
    expect(r.both).toEqual([
      { nodeId: 'b', relTypeId: 'rel', ownedHere: true },
      { nodeId: 'c', relTypeId: 'rel', ownedHere: false },
    ])
  })

  it('lists a pair linked both ways round once', () => {
    const r = splitLinks([{ targetNodeId: 'b', relTypeId: 'rel' }], [{ sourceNodeId: 'b', relTypeId: 'rel' }], relationships)
    expect(r.both).toHaveLength(1)
  })
})

describe('linkSummary', () => {
  it('describes each kind of link', () => {
    expect(linkSummary({ out: [], in: [], both: [] })).toBe('No links')
    expect(linkSummary({ out: [1], in: [], both: [] })).toBe('1 out · 0 in')
    expect(linkSummary({ out: [], in: [], both: [1, 2] })).toBe('2 both ways')
    expect(linkSummary({ out: [1], in: [1], both: [1] })).toBe('1 out · 1 in · 1 both ways')
  })
})

describe('linkExists', () => {
  const nodes = { a: { relationships: [{ targetNodeId: 'b', relationshipId: 'dep' }, { targetNodeId: 'c', relationshipId: 'rel' }] } }

  it('finds the same link', () => {
    expect(linkExists(nodes, 'a', 'b', 'dep', relationships)).toBe(true)
    expect(linkExists(nodes, 'a', 'b', 'rel', relationships)).toBe(false)
  })

  it('treats the reverse of a two-way link as the same link', () => {
    expect(linkExists(nodes, 'c', 'a', 'rel', relationships)).toBe(true)
    expect(linkExists(nodes, 'b', 'a', 'dep', relationships)).toBe(false)
  })
})
