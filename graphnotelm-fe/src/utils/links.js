// Sorting a note's links into how they read from that note.
//
// A one-way relationship ("depends on") reads differently from each end, so its links are
// either outgoing (stored on this note) or incoming (stored on another note, pointing here).
// A two-way relationship ("related to") reads the same from both ends: its links are stored
// once, on whichever note they were made from, but belong in one "both ways" list.

export const isTwoWay = (relationships, relTypeId) => !!relationships?.[relTypeId]?.isBidirectional

/**
 * outgoing: [{ targetNodeId, relTypeId }]  links stored on this note
 * incoming: [{ sourceNodeId, relTypeId }]  links other notes made to this one
 * Returns { out, in, both }, where out and in hold only one-way links and both holds
 * two-way links as { nodeId, relTypeId, ownedHere }: ownedHere says which note stores the
 * link, which is the note it has to be removed from. A pair linked both ways round by the
 * same two-way type (saved before the type was two-way) is listed once.
 */
export function splitLinks(outgoing, incoming, relationships) {
  const out = [], inn = [], both = []
  const seen = new Set()
  const addBoth = (nodeId, relTypeId, ownedHere) => {
    const key = `${nodeId}:${relTypeId}`
    if (seen.has(key)) return
    seen.add(key)
    both.push({ nodeId, relTypeId, ownedHere })
  }
  for (const e of outgoing) {
    if (isTwoWay(relationships, e.relTypeId)) addBoth(e.targetNodeId, e.relTypeId, true)
    else out.push(e)
  }
  for (const e of incoming) {
    if (isTwoWay(relationships, e.relTypeId)) addBoth(e.sourceNodeId, e.relTypeId, false)
    else inn.push(e)
  }
  return { out, in: inn, both }
}

// A short count for a note's links, e.g. "2 out · 1 in · 3 both ways".
export function linkSummary({ out, in: inn, both }) {
  if (out.length + inn.length + both.length === 0) return 'No links'
  const parts = []
  if (out.length || inn.length) parts.push(`${out.length} out`, `${inn.length} in`)
  if (both.length) parts.push(`${both.length} both ways`)
  return parts.join(' · ')
}

/**
 * Whether linking `fromId` to `toId` with relTypeId would repeat a link that already exists.
 * nodes: { [id]: { relationships: [{ targetNodeId, relationshipId }] } }. For a two-way type a
 * link the other way round counts as a repeat too.
 */
export function linkExists(nodes, fromId, toId, relTypeId, relationships) {
  const has = (a, b) => (nodes?.[a]?.relationships || [])
    .some(r => r.targetNodeId === b && r.relationshipId === relTypeId)
  return has(fromId, toId) || (isTwoWay(relationships, relTypeId) && has(toId, fromId))
}

// Offered when a notegraph has no relationship types yet, so a first link is one click away.
// "is a prerequisite of" reads source-first, which is what Study Path assumes by default.
export const STARTER_RELATIONSHIPS = [
  { name: 'is a prerequisite of', inverse: 'requires', isBidirectional: false },
  { name: 'is part of', inverse: 'contains', isBidirectional: false },
  { name: 'related to', inverse: '', isBidirectional: true },
]
