import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { aiToolsEnabled, setAiToolsEnabled, useAiToolsEnabled } from './aiTools'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let container, root
beforeEach(() => {
  localStorage.clear()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function Probe() {
  return <span>{useAiToolsEnabled() ? 'on' : 'off'}</span>
}

describe('AI-assisted tools setting', () => {
  it('is on until the user turns it off, and remembers the choice', () => {
    expect(aiToolsEnabled()).toBe(true)
    setAiToolsEnabled(false)
    expect(aiToolsEnabled()).toBe(false)
    expect(localStorage.getItem('graphnotelm:aiTools')).toBe('off')
    setAiToolsEnabled(true)
    expect(aiToolsEnabled()).toBe(true)
  })

  it('updates screens that are already open', () => {
    act(() => root.render(<Probe />))
    expect(container.textContent).toBe('on')
    act(() => setAiToolsEnabled(false))
    expect(container.textContent).toBe('off')
    act(() => setAiToolsEnabled(true))
    expect(container.textContent).toBe('on')
  })
})
