import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import NodeSidebar from './NodeSidebar'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let container, root
beforeEach(() => {
  sessionStorage.clear()   // the sidebar remembers open folders there
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const folders = [{ id: 'f1', name: 'Biology', color: '#4ade80' }, { id: 'f2', name: 'Chemistry', color: '' }]
const nodes = [
  { id: 'n1', title: 'Cells', folderId: 'f1', tags: [], relationships: [] },
  { id: 'n2', title: 'Loose note', folderId: null, tags: [], relationships: [{ targetNodeId: 'n1', relationshipId: 'r' }] },
]

function renderSidebar(props = {}) {
  const handlers = { onCreateNode: vi.fn(), onEditFolder: vi.fn(), onDeleteFolder: vi.fn(), onMoveNodeToFolder: vi.fn(), onReorderFolders: vi.fn() }
  act(() => root.render(
    <NodeSidebar
      nodesList={nodes} tagsList={[]} tagDefs={{}} foldersList={folders} graphId="g"
      search="" setSearch={() => {}} tagFilter={null} setTagFilter={() => {}}
      selectedNodeId={null} onSelectNode={() => {}} onCreateFolder={() => {}}
      {...handlers} {...props}
    />,
  ))
  return handlers
}

const rightClick = el => act(() => { el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 })) })
const click = el => act(() => { el.click() })
const menuItems = () => [...document.querySelectorAll('.sidebar-context-menu [role="menuitem"]')]
const item = text => menuItems().find(b => b.textContent.includes(text))
const folderHeader = name => [...container.querySelectorAll('.folder-header')].find(h => h.textContent.includes(name))

describe('NodeSidebar folder menu', () => {
  it('starts a new note in the right-clicked folder', () => {
    const { onCreateNode } = renderSidebar()
    rightClick(folderHeader('Biology'))
    click(item('New note in this folder'))
    expect(onCreateNode).toHaveBeenCalledWith('f1')
    expect(document.querySelector('.sidebar-context-menu')).toBeNull()
  })

  it('offers rename, reorder and delete for the folder', () => {
    const { onEditFolder, onDeleteFolder, onReorderFolders } = renderSidebar()
    rightClick(folderHeader('Biology'))
    expect(item('Move up').disabled).toBe(true)
    click(item('Move down'))
    expect(onReorderFolders).toHaveBeenCalledWith(['f2', 'f1'])
    rightClick(folderHeader('Chemistry'))
    click(item('Rename'))
    expect(onEditFolder).toHaveBeenCalledWith('f2')
    rightClick(folderHeader('Chemistry'))
    click(item('Delete folder'))
    expect(onDeleteFolder).toHaveBeenCalledWith('f2')
  })

  it('starts an unfiled note from the Unfiled section', () => {
    const { onCreateNode } = renderSidebar()
    rightClick(folderHeader('Unfiled'))
    click(item('New unfiled note'))
    expect(onCreateNode).toHaveBeenCalledWith(null)
  })

  it('has a new-note button on each folder', () => {
    const { onCreateNode } = renderSidebar()
    click(container.querySelector('[aria-label="New note in Chemistry"]'))
    expect(onCreateNode).toHaveBeenCalledWith('f2')
  })

  it('closes on Escape', () => {
    renderSidebar()
    rightClick(folderHeader('Biology'))
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
    expect(document.querySelector('.sidebar-context-menu')).toBeNull()
  })
})

describe('NodeSidebar note menu', () => {
  it("starts a new note in the note's folder and marks its current folder", () => {
    const { onCreateNode, onMoveNodeToFolder } = renderSidebar()
    // Open Biology so its note is listed.
    click(folderHeader('Biology').querySelector('.folder-toggle'))
    const cells = [...container.querySelectorAll('.note-item')].find(n => n.textContent.includes('Cells'))
    rightClick(cells)
    const moveTarget = name => menuItems().find(b => b.textContent.startsWith(name))
    expect(moveTarget('Biology').disabled).toBe(true)
    expect(moveTarget('Biology').textContent).toContain('current')
    click(moveTarget('Chemistry'))
    expect(onMoveNodeToFolder).toHaveBeenCalledWith('n1', 'f2')
    rightClick(cells)
    click(item('New note in Biology'))
    expect(onCreateNode).toHaveBeenCalledWith('f1')
  })

  it('counts links to and from each note', () => {
    renderSidebar()
    click(folderHeader('Biology').querySelector('.folder-toggle'))
    const cells = [...container.querySelectorAll('.note-item')].find(n => n.textContent.includes('Cells'))
    expect(cells.querySelector('.note-meta').textContent).toBe('1')
  })
})
