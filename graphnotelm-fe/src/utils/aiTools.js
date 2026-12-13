import { useSyncExternalStore } from 'react'

// Whether the AI-assisted tools (the assistant chat and creating notes or notegraphs with AI)
// are shown. On by default; turned off and on under Settings › Account, and remembered on
// this device until changed.
const KEY = 'graphnotelm:aiTools'
const CHANGE = 'graphnotelm:aiTools-change'

export function aiToolsEnabled() {
  try { return localStorage.getItem(KEY) !== 'off' } catch { return true }
}

export function setAiToolsEnabled(on) {
  try { localStorage.setItem(KEY, on ? 'on' : 'off') } catch { /* storage unavailable */ }
  window.dispatchEvent(new Event(CHANGE))
}

function subscribe(onChange) {
  window.addEventListener(CHANGE, onChange)
  window.addEventListener('storage', onChange)   // another window of the app
  return () => {
    window.removeEventListener(CHANGE, onChange)
    window.removeEventListener('storage', onChange)
  }
}

// Re-renders whenever the setting changes, so screens already open follow the toggle at once.
export function useAiToolsEnabled() {
  return useSyncExternalStore(subscribe, aiToolsEnabled)
}
