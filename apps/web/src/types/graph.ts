export type NodeKind = 'root' | 'directory' | 'note'

export type RelationKind = 'hierarchy' | 'wikilink' | 'markdown_link'

export type ViewMode = 'directory' | 'relation'

export type MorphShape = 'auto' | 'orb' | 'crystal' | 'star' | 'hypercube'

export interface GraphNode {
  id: string
  kind: NodeKind
  title: string
  path: string
  parentId: string | null
  depth: number
  tags: string[]
  wordCount: number
  excerpt: string
  inDegree: number
  outDegree: number
  childCount: number
  modifiedAt: string | null
}

export interface GraphEdge {
  id: string
  source: string
  target: string
  kind: RelationKind
  label: string | null
}

export interface GraphStats {
  totalNotes: number
  totalDirectories: number
  totalLinks: number
  totalTags: number
}

export interface NotebookGraph {
  notebookDir: string
  notebookName: string
  generatedAt: string
  stats: GraphStats
  directoryNodes: GraphNode[]
  directoryEdges: GraphEdge[]
  noteNodes: GraphNode[]
  relationEdges: GraphEdge[]
}

export interface RelationNodeView {
  node: GraphNode
  hop: number
  expanded: boolean
  expandableCount: number
  totalNeighbors: number
}

export interface RelationSubgraph {
  centerId: string
  expandedIds: string[]
  nodes: RelationNodeView[]
  edges: GraphEdge[]
}

export interface NoteDetail {
  node: GraphNode
  rawContent: string
  outgoing: GraphNode[]
  incoming: GraphNode[]
}

export interface CreateRelationResponse {
  created: boolean
  alreadyExists: boolean
  edge: GraphEdge
  graph: NotebookGraph
}

export interface NotebookOption {
  name: string
  path: string
  active: boolean
}
