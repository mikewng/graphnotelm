// Builds a synthetic notegraph export (the import format) of a given size, deterministically,
// shaped like a real study graph: topic clusters, prerequisite chains, cross-links, tags,
// folders, flashcards, and notes of a few paragraphs.
import { randomUUID } from 'node:crypto'

function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const WORDS = 'graph node edge learn concept theory proof lemma vector matrix cache latency queue stream batch index shard replica commit log schema query plan join scan sort hash tree heap stack frame thread lock mutex atomic fence barrier signal kernel page memory buffer socket packet route gateway service lambda bucket table column row key value'.split(' ')

export function generateGraph(size, seed = 1) {
  const r = rng(seed)
  const pick = arr => arr[Math.floor(r() * arr.length)]
  const id = () => randomUUID()
  const sentence = n => Array.from({ length: n }, () => pick(WORDS)).join(' ')

  const tags = {}, folders = {}, relationships = {}
  const tagIds = Array.from({ length: 12 }, (_, i) => { const t = id(); tags[t] = { name: `tag ${i}`, color: '#60a5fa' }; return t })
  const folderIds = Array.from({ length: 8 }, (_, i) => { const f = id(); folders[f] = { name: `Folder ${i}`, color: '#4ade80', order: i }; return f })
  const relDefs = [
    { name: 'is a prerequisite of', inverse: 'requires' },
    { name: 'is part of', inverse: 'contains' },
    { name: 'explains', inverse: 'explained by' },
    { name: 'contrasts with', inverse: 'contrasts with' },
    { name: 'related to', inverse: '', isBidirectional: true },
  ]
  const relIds = relDefs.map(d => { const rid = id(); relationships[rid] = { ...d, color: '#f472b6' }; return rid })

  // Clusters of ~25 notes; most links stay inside a cluster, some cross over.
  const nodeIds = Array.from({ length: size }, id)
  const clusterOf = i => Math.floor(i / 25)
  const nodes = {}
  const flashcards = []
  nodeIds.forEach((nid, i) => {
    const paragraphs = 2 + Math.floor(r() * 4)
    const note = Array.from({ length: paragraphs }, () => `<p>${sentence(25 + Math.floor(r() * 40))}</p>`).join('')
    const rels = []
    const degree = 1 + Math.floor(r() * 3)
    for (let k = 0; k < degree && i > 0; k++) {
      const sameCluster = r() < 0.85
      const lo = sameCluster ? clusterOf(i) * 25 : 0
      const j = lo + Math.floor(r() * Math.max(1, i - lo))
      if (j === i || j >= i) continue
      const relId = pick(relIds)
      if (rels.some(x => x.targetNodeId === nodeIds[j] && x.relationshipId === relId)) continue
      rels.push({ targetNodeId: nodeIds[j], relationshipId: relId })
    }
    nodes[nid] = {
      id: nid,
      title: `${pick(WORDS)} ${pick(WORDS)} ${i}`,
      note,
      metadata: { userConfidenceRate: Math.round(r() * 10), llmMetadata: '', isPinned: r() < 0.02 },
      relationships: rels,
      tags: r() < 0.8 ? [tagIds[clusterOf(i) % tagIds.length]] : [],
      folderId: r() < 0.7 ? folderIds[clusterOf(i) % folderIds.length] : null,
    }
    if (r() < 0.3) flashcards.push({ nodeId: nid, front: `What is ${sentence(3)}?`, back: sentence(12) })
  })

  return { name: `Perf graph ${size}`, tags, folders, relationships, nodes, flashcards }
}
