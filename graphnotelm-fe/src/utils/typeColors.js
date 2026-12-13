// Colours offered for tags and relationship types: distinct from each other and
// readable on both the dark and light page. Stored as #rrggbb, which the rest of
// the app relies on (it appends alpha to make tag backgrounds).
export const TYPE_PALETTE = [
  { name: 'Green', value: '#4ade80' },
  { name: 'Blue', value: '#60a5fa' },
  { name: 'Pink', value: '#f472b6' },
  { name: 'Yellow', value: '#facc15' },
  { name: 'Orange', value: '#fb923c' },
  { name: 'Violet', value: '#a78bfa' },
  { name: 'Teal', value: '#2dd4bf' },
  { name: 'Red', value: '#f87171' },
  { name: 'Sky', value: '#38bdf8' },
  { name: 'Purple', value: '#c084fc' },
  { name: 'Lime', value: '#a3e635' },
  { name: 'Slate', value: '#94a3b8' },
]

// The first palette colour nobody uses yet, so new types don't all look alike.
export function nextColor(usedColors) {
  const used = new Set(usedColors.filter(Boolean).map(c => c.toLowerCase()))
  const free = TYPE_PALETTE.find(c => !used.has(c.value))
  return (free ?? TYPE_PALETTE[used.size % TYPE_PALETTE.length]).value
}
