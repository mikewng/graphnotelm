import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import NoteConnections from './NoteConnections'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let container, root
beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const graph = {
  nodes: {
    a: { title: 'Algebra', relationships: [{ targetNodeId: 'b', relationshipId: 'pre' }, { targetNodeId: 'b', relationshipId: 'rel' }] },
    b: { title: 'Calculus', relationships: [] },
    c: { title: 'Geometry', relationships: [{ targetNodeId: 'a', relationshipId: 'rel' }] },
  },
  relationships: {
    pre: { name: 'is a prerequisite of', inverse: 'requires', color: '#4ade80' },
    rel: { name: 'related to', color: '#60a5fa', isBidirectional: true },
  },
}
const relTypesList = Object.entries(graph.relationships).map(([id, r]) => ({ id, ...r }))
const nodesList = Object.entries(graph.nodes).map(([id, n]) => ({ id, ...n }))

function renderFor(props = {}) {
  const handlers = { onRemoveConnection: vi.fn(), onRemoveIncoming: vi.fn(), onCreateRelType: vi.fn() }
  const noop = () => {}
  act(() => root.render(
    <NoteConnections
      graph={graph} selectedNodeId="a" nodeTitle="Algebra" isDraft={false}
      outgoing={[{ targetNodeId: 'b', relTypeId: 'pre' }, { targetNodeId: 'b', relTypeId: 'rel' }]}
      incoming={[{ sourceNodeId: 'c', relTypeId: 'rel' }]}
      nodesList={nodesList} relTypesList={relTypesList}
      connTarget="" setConnTarget={noop} connRelType="" setConnRelType={noop}
      connInverseTarget="" setConnInverseTarget={noop} connInverseRelType="" setConnInverseRelType={noop}
      direction="out" setDirection={noop}
      onAddConnection={noop} onAddInverseConnection={noop} onNavigate={noop}
      preview={{ show: noop, hide: noop }}
      {...handlers} {...props}
    />,
  ))
  return handlers
}

const groupTitled = text => [...container.querySelectorAll('.lk-group')].find(g => g.querySelector('.lk-group-title')?.textContent.includes(text))

describe('NoteConnections', () => {
  it('lists two-way links under Both ways, whichever note stores them', () => {
    renderFor()
    expect(groupTitled('From this note').querySelector('.lk-count').textContent).toBe('1')
    expect(groupTitled('Both ways').querySelector('.lk-count').textContent).toBe('2')
    const both = groupTitled('Both ways')
    expect(both.textContent).toContain('Calculus')
    expect(both.textContent).toContain('Geometry')
    expect(groupTitled('From this note').textContent).not.toContain('related to')
  })

  it('removes each link from the note that stores it, by its own type', () => {
    const { onRemoveConnection, onRemoveIncoming } = renderFor()
    const remove = (group, title) => act(() => {
      groupTitled(group).querySelector(`[aria-label*="${title}"].lk-chip-remove`).click()
    })
    remove('From this note', 'Calculus')
    expect(onRemoveConnection).toHaveBeenLastCalledWith('b', 'pre')
    remove('Both ways', 'Calculus')
    expect(onRemoveConnection).toHaveBeenLastCalledWith('b', 'rel')
    remove('Both ways', 'Geometry')
    expect(onRemoveIncoming).toHaveBeenLastCalledWith('c', 'rel')
  })

  it('hides Swap direction once a two-way relationship is picked', () => {
    renderFor()
    expect(container.querySelector('.lk-swap')).not.toBeNull()
    renderFor({ connRelType: 'rel' })
    expect([...container.querySelectorAll('.lk-swap')].some(b => b.textContent.includes('Swap'))).toBe(false)
  })

  it('offers starter relationship types when there are none', async () => {
    const { onCreateRelType } = renderFor({ relTypesList: [] })
    const related = [...container.querySelectorAll('.lk-starter-row button')].find(b => b.textContent.includes('related to'))
    await act(async () => related.click())
    expect(onCreateRelType).toHaveBeenCalledWith(expect.objectContaining({ name: 'related to', isBidirectional: true }))
  })
})
