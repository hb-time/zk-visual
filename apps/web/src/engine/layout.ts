import * as THREE from 'three'
import type { GraphEdge, GraphNode, NotebookGraph, RelationSubgraph } from '@/types/graph'

export interface NodeLayoutTarget {
  id: string
  node: GraphNode
  position: THREE.Vector3
  scale: number
  visible: boolean
  hop?: number
  expanded?: boolean
  expandableCount?: number
  totalNeighbors?: number
  spawnFrom?: THREE.Vector3
}

export interface LayoutResult {
  nodes: Map<string, NodeLayoutTarget>
  edges: GraphEdge[]
  boundsRadius: number
}

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))

/**
 * Directory Node Mode (主视角):
 * Arranges the entire zk vault as a majestic 3D orbital galaxy tree:
 * Root Citadel at center -> Top-level directories in primary orbit ->
 * Subdirectories cascading outward -> Notes orbiting cleanly around their parent folder.
 */
export function computeDirectoryLayout(
  graph: NotebookGraph,
  collapsedDirs: Set<string>,
): LayoutResult {
  const nodesMap = new Map<string, NodeLayoutTarget>()
  const byId = new Map<string, GraphNode>()
  const childrenByParent = new Map<string, GraphNode[]>()

  for (const n of graph.directoryNodes) {
    byId.set(n.id, n)
    if (n.parentId) {
      const list = childrenByParent.get(n.parentId) ?? []
      list.push(n)
      childrenByParent.set(n.parentId, list)
    }
  }

  for (const list of childrenByParent.values()) {
    list.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1
      return a.title.localeCompare(b.title, 'zh-CN')
    })
  }

  // Compute subtree weight for balanced angular spacing
  const weightCache = new Map<string, number>()
  function getWeight(id: string): number {
    const cached = weightCache.get(id)
    if (cached !== undefined) return cached
    const children = childrenByParent.get(id) ?? []
    if (children.length === 0) {
      weightCache.set(id, 1)
      return 1
    }
    const sum = children.reduce((acc, c) => acc + getWeight(c.id), 0)
    const w = Math.max(1.5, sum)
    weightCache.set(id, w)
    return w
  }

  const root = byId.get('root')
  if (!root) {
    return { nodes: nodesMap, edges: [], boundsRadius: 20 }
  }

  const rootPos = new THREE.Vector3(0, 4.2, 0)
  nodesMap.set(root.id, {
    id: root.id,
    node: root,
    position: rootPos,
    scale: 1.65,
    visible: true,
  })

  function placeChildren(
    parentId: string,
    parentPos: THREE.Vector3,
    sectorStart: number,
    sectorSpan: number,
    parentAngle: number,
    depth: number,
    hiddenByAncestor: boolean,
    collapseAnchor: THREE.Vector3,
  ) {
    const children = childrenByParent.get(parentId) ?? []
    if (children.length === 0) return

    const dirChildren = children.filter((c) => c.kind === 'directory')
    const noteChildren = children.filter((c) => c.kind === 'note')

    const isParentCollapsed = collapsedDirs.has(parentId)
    const nextHidden = hiddenByAncestor || isParentCollapsed
    const nextAnchor = hiddenByAncestor ? collapseAnchor : parentPos

    // Place subdirectory hubs across radial sectors
    if (dirChildren.length > 0) {
      const totalWeight = dirChildren.reduce((acc, d) => acc + getWeight(d.id), 0)
      let cursor = sectorStart

      for (let i = 0; i < dirChildren.length; i++) {
        const dir = dirChildren[i]
        const w = getWeight(dir.id)
        const span = Math.max(0.32, (w / Math.max(1, totalWeight)) * sectorSpan)
        const midAngle = cursor + span * 0.5
        cursor += span

        let pos: THREE.Vector3
        if (depth === 1) {
          const radius = 14.5 + Math.min(7, dirChildren.length * 0.7)
          const yWave = Math.sin(midAngle * 2.0) * 2.4 + 0.8
          pos = new THREE.Vector3(Math.cos(midAngle) * radius, yWave, Math.sin(midAngle) * radius)
        } else {
          const spreadAngle =
            dirChildren.length === 1
              ? parentAngle
              : parentAngle + ((i / (dirChildren.length - 1)) - 0.5) * Math.min(1.5, sectorSpan * 0.9)
          const stepRadius = 10.5
          pos = new THREE.Vector3(
            parentPos.x + Math.cos(spreadAngle) * stepRadius,
            parentPos.y - 2.6 + Math.sin(i * 1.7) * 1.4,
            parentPos.z + Math.sin(spreadAngle) * stepRadius,
          )
        }

        const effectivePos = nextHidden ? nextAnchor.clone() : pos
        nodesMap.set(dir.id, {
          id: dir.id,
          node: dir,
          position: effectivePos,
          scale: Math.max(0.95, 1.32 - (depth - 1) * 0.14),
          visible: !nextHidden,
          spawnFrom: parentPos.clone(),
        })

        placeChildren(
          dir.id,
          pos,
          midAngle - span * 0.48,
          span * 0.96,
          midAngle,
          depth + 1,
          nextHidden,
          nextHidden ? nextAnchor : pos,
        )
      }
    }

    // Place notes in tilted orbital micro-constellations around their parent directory
    if (noteChildren.length > 0) {
      const count = noteChildren.length
      const baseRadius = depth === 1 ? 7.5 : 4.2 + Math.min(4.8, Math.sqrt(count) * 1.45)

      for (let i = 0; i < count; i++) {
        const note = noteChildren[i]
        const ringIndex = Math.floor(i / 8)
        const idxInRing = i % 8
        const itemsInRing = Math.min(8, count - ringIndex * 8)

        const angle =
          parentAngle +
          (idxInRing / Math.max(1, itemsInRing)) * Math.PI * 2 +
          ringIndex * GOLDEN_ANGLE
        const r = baseRadius + ringIndex * 2.85
        const tiltY = Math.sin(angle * 1.5 + ringIndex) * (1.5 + ringIndex * 0.55) - 1.1

        const pos = new THREE.Vector3(
          parentPos.x + Math.cos(angle) * r,
          parentPos.y + tiltY,
          parentPos.z + Math.sin(angle) * r,
        )

        const connectivity = note.inDegree + note.outDegree
        const scale = 0.68 + Math.min(0.45, connectivity * 0.08)

        nodesMap.set(note.id, {
          id: note.id,
          node: note,
          position: nextHidden ? nextAnchor.clone() : pos,
          scale,
          visible: !nextHidden,
          spawnFrom: parentPos.clone(),
        })
      }
    }
  }

  placeChildren('root', rootPos, 0, Math.PI * 2, 0, 1, false, rootPos)

  // Light collision-relaxation pass among visible nodes so no two nodes ever overlap
  relaxVisiblePositions(nodesMap, 3.1, 14)

  const visibleEdges = graph.directoryEdges.filter((e) => {
    const s = nodesMap.get(e.source)
    const t = nodesMap.get(e.target)
    return Boolean(s?.visible && t?.visible)
  })

  let maxDist = 18
  for (const n of nodesMap.values()) {
    if (n.visible) {
      maxDist = Math.max(maxDist, n.position.length())
    }
  }

  return {
    nodes: nodesMap,
    edges: visibleEdges,
    boundsRadius: maxDist,
  }
}

/**
 * Relation Node Mode (关联节点模式):
 * Centers the focal note at origin (0, 0, 0), places hop-1 direct associations in a
 * glowing primary orbital ring, and fans out secondary / multi-hop expanded nodes
 * outward from their parent neighbor with smooth 3D relaxation.
 */
export function computeRelationLayout(
  subgraph: RelationSubgraph,
  previousPositions: Map<string, THREE.Vector3>,
): LayoutResult {
  const nodesMap = new Map<string, NodeLayoutTarget>()
  const adj = new Map<string, string[]>()

  for (const edge of subgraph.edges) {
    const sList = adj.get(edge.source) ?? []
    sList.push(edge.target)
    adj.set(edge.source, sList)

    const tList = adj.get(edge.target) ?? []
    tList.push(edge.source)
    adj.set(edge.target, tList)
  }

  const hopById = new Map<string, number>()
  const byHop = new Map<number, typeof subgraph.nodes>()
  for (const view of subgraph.nodes) {
    hopById.set(view.node.id, view.hop)
    const arr = byHop.get(view.hop) ?? []
    arr.push(view)
    byHop.set(view.hop, arr)
  }

  const centerPos = new THREE.Vector3(0, 0, 0)
  const placedPos = new Map<string, THREE.Vector3>()

  // Hop 0: Center focal node
  const hop0 = byHop.get(0) ?? []
  for (const view of hop0) {
    placedPos.set(view.node.id, centerPos.clone())
    nodesMap.set(view.node.id, {
      id: view.node.id,
      node: view.node,
      position: centerPos.clone(),
      scale: 1.55,
      visible: true,
      hop: 0,
      expanded: true,
      expandableCount: view.expandableCount,
      totalNeighbors: view.totalNeighbors,
      spawnFrom: previousPositions.get(view.node.id)?.clone() ?? centerPos.clone(),
    })
  }

  // Hop 1: Primary direct orbital constellation
  const hop1 = byHop.get(1) ?? []
  const r1 = 11.5 + Math.min(5.5, hop1.length * 0.45)
  for (let i = 0; i < hop1.length; i++) {
    const view = hop1[i]
    const angle = (i / Math.max(1, hop1.length)) * Math.PI * 2 - Math.PI / 2
    const y = Math.sin(angle * 2.0) * 2.4
    const pos = new THREE.Vector3(Math.cos(angle) * r1, y, Math.sin(angle) * r1)
    placedPos.set(view.node.id, pos)

    const scale = view.expanded
      ? 1.15
      : 0.92 + Math.min(0.28, view.totalNeighbors * 0.05)

    nodesMap.set(view.node.id, {
      id: view.node.id,
      node: view.node,
      position: pos,
      scale,
      visible: true,
      hop: 1,
      expanded: view.expanded,
      expandableCount: view.expandableCount,
      totalNeighbors: view.totalNeighbors,
      spawnFrom: previousPositions.get(view.node.id)?.clone() ?? centerPos.clone(),
    })
  }

  // Hop 2+: Secondary & deeper expanded association rings fanned from parent neighbor
  const maxHop = Math.max(1, ...Array.from(byHop.keys()))
  for (let hop = 2; hop <= maxHop; hop++) {
    const group = byHop.get(hop) ?? []
    // Group secondary nodes by their primary lower-hop parent so they fan out cleanly
    const byParent = new Map<string, typeof group>()
    for (const view of group) {
      const neighbors = adj.get(view.node.id) ?? []
      const parentId =
        neighbors.find((nb) => (hopById.get(nb) ?? 99) === hop - 1) ?? subgraph.centerId
      const list = byParent.get(parentId) ?? []
      list.push(view)
      byParent.set(parentId, list)
    }

    for (const [parentId, children] of byParent.entries()) {
      const pPos = placedPos.get(parentId) ?? centerPos
      const baseAngle = Math.atan2(pPos.z, pPos.x)
      const stepDist = 9.2 + Math.min(3.0, children.length * 0.45)
      const arcSpread = Math.min(Math.PI * 0.82, Math.max(0.55, children.length * 0.46))

      for (let i = 0; i < children.length; i++) {
        const view = children[i]
        const t = children.length === 1 ? 0 : i / (children.length - 1) - 0.5
        const angle = baseAngle + t * arcSpread
        const yOffset = Math.cos(i * 1.9 + hop) * 2.6 + (hop % 2 === 0 ? 1.0 : -1.0)
        const pos = new THREE.Vector3(
          pPos.x + Math.cos(angle) * stepDist,
          pPos.y + yOffset,
          pPos.z + Math.sin(angle) * stepDist,
        )
        placedPos.set(view.node.id, pos)

        const scale = Math.max(0.76, 0.96 - (hop - 1) * 0.08 + (view.expanded ? 0.16 : 0))
        nodesMap.set(view.node.id, {
          id: view.node.id,
          node: view.node,
          position: pos,
          scale,
          visible: true,
          hop,
          expanded: view.expanded,
          expandableCount: view.expandableCount,
          totalNeighbors: view.totalNeighbors,
          spawnFrom: previousPositions.get(view.node.id)?.clone() ?? pPos.clone(),
        })
      }
    }
  }

  // Keep focal node pinned at origin while gently relaxing outer nodes
  relaxVisiblePositions(nodesMap, 4.8, 22, subgraph.centerId)

  let maxDist = 15
  for (const n of nodesMap.values()) {
    maxDist = Math.max(maxDist, n.position.length())
  }

  return {
    nodes: nodesMap,
    edges: subgraph.edges,
    boundsRadius: maxDist,
  }
}

function relaxVisiblePositions(
  nodesMap: Map<string, NodeLayoutTarget>,
  minDistance: number,
  iterations: number,
  pinnedId?: string,
) {
  const list = Array.from(nodesMap.values()).filter((n) => n.visible)
  const delta = new THREE.Vector3()

  for (let iter = 0; iter < iterations; iter++) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i]
        const b = list[j]
        delta.subVectors(b.position, a.position)
        const dist = delta.length()
        if (dist < minDistance) {
          if (dist < 0.001) {
            delta.set(Math.cos(i + j), 0.25, Math.sin(i + j)).normalize()
          } else {
            delta.divideScalar(dist)
          }
          const push = (minDistance - dist) * 0.32
          if (a.id !== pinnedId && a.id !== 'root') {
            a.position.addScaledVector(delta, -push)
          }
          if (b.id !== pinnedId && b.id !== 'root') {
            b.position.addScaledVector(delta, push)
          }
        }
      }
    }
  }
}
