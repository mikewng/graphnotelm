import { describe, expect, it } from 'vitest'
import {
  layoutKey, layoutsFromResponse, loadView, placeNewNodes, positionsToSave, saveView,
  transformFromView, viewFromTransform,
} from './graphPersist'

describe('layoutsFromResponse', () => {
  it('maps each known layout by node id and skips bad entries', () => {
    const maps = layoutsFromResponse({
      layouts: {
        natural: [{ nodeId: 'a', x: 1, y: 2 }, { nodeId: 'b', x: null, y: 3 }],
        compact: [{ nodeId: 'a', x: 5, y: 6 }],
        sideways: [{ nodeId: 'a', x: 0, y: 0 }],
      },
    })
    expect([...maps.natural]).toEqual([['a', { x: 1, y: 2 }]])
    expect(maps.compact.get('a')).toEqual({ x: 5, y: 6 })
    expect(maps.sideways).toBeUndefined()
  })

  it('copes with no saved layout', () => {
    expect(layoutsFromResponse(null).natural.size).toBe(0)
  })
})

it('layoutKey follows compact mode', () => {
  expect(layoutKey(false)).toBe('natural')
  expect(layoutKey(true)).toBe('compact')
})

it('positionsToSave rounds and drops unplaced nodes', () => {
  expect(positionsToSave([['a', { x: 1.234, y: -5.678 }], ['b', { x: NaN, y: 1 }]]))
    .toEqual([{ nodeId: 'a', x: 1.2, y: -5.7 }])
})

describe('placeNewNodes', () => {
  it('puts a new node near its placed neighbours', () => {
    const nodes = [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 100, y: 0 }, { id: 'new' }]
    const placed = placeNewNodes(nodes, [{ source: 'new', target: 'a' }, { source: 'b', target: 'new' }], 100)
    expect(placed).toBe(1)
    const n = nodes[2]
    expect(Math.hypot(n.x - 50, n.y - 0)).toBeCloseTo(60)
  })

  it('fans out several new nodes around the same neighbour', () => {
    const nodes = [{ id: 'hub', x: 0, y: 0 }, { id: 'n1' }, { id: 'n2' }]
    placeNewNodes(nodes, [{ source: 'hub', target: 'n1' }, { source: 'hub', target: 'n2' }], 100)
    expect(Math.hypot(nodes[1].x - nodes[2].x, nodes[1].y - nodes[2].y)).toBeGreaterThan(20)
  })

  it('puts an unlinked new node under everything placed', () => {
    const nodes = [{ id: 'a', x: 10, y: 0 }, { id: 'b', x: 50, y: 200 }, { id: 'lone' }]
    placeNewNodes(nodes, [], 100)
    expect(nodes[2].x).toBe(10)
    expect(nodes[2].y).toBeGreaterThan(200)
  })

  it('leaves placed nodes alone', () => {
    const nodes = [{ id: 'a', x: 3, y: 4 }]
    expect(placeNewNodes(nodes, [], 100)).toBe(0)
    expect(nodes[0]).toEqual({ id: 'a', x: 3, y: 4 })
  })
})

describe('saved view', () => {
  it('round-trips through the centre point, whatever the canvas size', () => {
    const view = viewFromTransform({ x: 100, y: 50, k: 2 }, 800, 600)
    const t = transformFromView(view, 1000, 600)
    // The same graph point sits at the middle of the wider canvas.
    expect((500 - t.x) / t.k).toBeCloseTo(view.cx)
    expect(t.k).toBe(2)
  })

  it('is stored per graph and layout, and ignores junk', () => {
    saveView('g1', 'natural', { cx: 1, cy: 2, k: 1.5 })
    expect(loadView('g1', 'natural')).toEqual({ cx: 1, cy: 2, k: 1.5 })
    expect(loadView('g1', 'compact')).toBeNull()
    localStorage.setItem('graphnotelm:graphView:g2:natural', '{"cx":1,"cy":2,"k":0}')
    expect(loadView('g2', 'natural')).toBeNull()
  })
})
