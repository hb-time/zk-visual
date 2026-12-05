<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { AnimatePresence, Motion } from 'motion-v'

import { zkApi } from '@/api/client'
import { computeDirectoryLayout, computeRelationLayout } from '@/engine/layout'
import { ZkSceneEngine } from '@/engine/ZkSceneEngine'
import type { ShapeKey } from '@/engine/morphGeometry'
import type {
  GraphNode,
  MorphShape,
  NotebookGraph,
  NotebookOption,
  NoteDetail,
  RelationSubgraph,
  ViewMode,
} from '@/types/graph'

import TopHudBar from '@/components/TopHudBar.vue'
import BottomDock from '@/components/BottomDock.vue'
import NodeInspectorDrawer from '@/components/NodeInspectorDrawer.vue'
import CreateRelationModal from '@/components/CreateRelationModal.vue'

const stageRef = ref<HTMLElement | null>(null)
const overlayRef = ref<HTMLCanvasElement | null>(null)

let engine: ZkSceneEngine | null = null
let lastBoundsRadius = 26

// Core state
const graph = ref<NotebookGraph | null>(null)
const notebooks = ref<NotebookOption[]>([])
const mode = ref<ViewMode>('directory')
const loading = ref(false)
const errorBanner = ref<string | null>(null)
const toastMessage = ref<string | null>(null)
let toastTimer: number | undefined

// Directory Mode state
const collapsedDirs = ref<Set<string>>(new Set())

// Relation Mode state
const focalNoteId = ref<string | null>(null)
const expandedRelationIds = ref<string[]>([])
const relationSubgraph = ref<RelationSubgraph | null>(null)

// Selection, Hover, Search, Morph & Link Creation state
const selectedNode = ref<GraphNode | null>(null)
const hoveredNode = ref<GraphNode | null>(null)
const noteDetail = ref<NoteDetail | null>(null)
const searchQuery = ref('')
const globalMorphShape = ref<MorphShape>('auto')

const linkModeActive = ref(false)
const linkSourceId = ref<string | null>(null)
const linkModalOpen = ref(false)
const linkModalSource = ref<string | null>(null)
const linkModalTarget = ref<string | null>(null)
const creatingLink = ref(false)

const focalTitle = computed(() => {
  if (!focalNoteId.value || !graph.value) return null
  return graph.value.noteNodes.find((n) => n.id === focalNoteId.value)?.title ?? null
})

const selectedRelationView = computed(() => {
  if (!selectedNode.value || !relationSubgraph.value) return null
  return relationSubgraph.value.nodes.find((v) => v.node.id === selectedNode.value?.id) ?? null
})

const hasExpandableSecondary = computed(() => {
  if (!relationSubgraph.value) return false
  return relationSubgraph.value.nodes.some((v) => v.hop > 0 && v.expandableCount > 0)
})

const expandedSecondaryCount = computed(() => {
  if (!focalNoteId.value) return 0
  return expandedRelationIds.value.filter((id) => id !== focalNoteId.value).length
})

const linkSourceTitle = computed(() => {
  if (!linkSourceId.value || !graph.value) return null
  return graph.value.noteNodes.find((n) => n.id === linkSourceId.value)?.title ?? null
})

function showToast(message: string) {
  toastMessage.value = message
  if (toastTimer) window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    toastMessage.value = null
  }, 3200)
}

function applyDirectoryScene(fitCamera = false) {
  if (!engine || !graph.value) return
  engine.setCollapsedDirs(collapsedDirs.value)
  const layout = computeDirectoryLayout(graph.value, collapsedDirs.value)
  lastBoundsRadius = layout.boundsRadius
  engine.applyLayout('directory', layout, { fitCamera })
}

async function applyRelationScene(
  centerId: string,
  expandedIds: string[],
  options: { fitCamera?: boolean; focusNodeId?: string } = {},
) {
  if (!engine || !graph.value) return
  const subgraph = await zkApi.getRelationSubgraph(centerId, expandedIds)
  relationSubgraph.value = subgraph
  focalNoteId.value = centerId
  expandedRelationIds.value = subgraph.expandedIds

  const prevPos = engine.getCurrentPositions()
  const layout = computeRelationLayout(subgraph, prevPos)
  lastBoundsRadius = layout.boundsRadius
  engine.applyLayout('relation', layout, options)
}

async function enterRelationMode(noteId: string) {
  if (!graph.value) return
  const note = graph.value.noteNodes.find((n) => n.id === noteId)
  if (!note) return

  mode.value = 'relation'
  selectedNode.value = note
  engine?.setSelectedNodeId(note.id)
  void fetchNoteDetail(note.id)
  await applyRelationScene(note.id, [note.id], { fitCamera: true })
  showToast(`已进入关联节点模式：${note.title}`)
}

async function handleSwitchMode(targetMode: ViewMode) {
  if (targetMode === mode.value) return
  if (targetMode === 'directory') {
    mode.value = 'directory'
    applyDirectoryScene(true)
    showToast('已切换回目录节点主视角')
    return
  }

  // Switch to relation mode: pick selected note, previous focal note, or highest-degree note
  if (!graph.value || graph.value.noteNodes.length === 0) return
  let candidate =
    (selectedNode.value?.kind === 'note' ? selectedNode.value.id : null) ??
    focalNoteId.value ??
    null
  if (!candidate) {
    const sorted = [...graph.value.noteNodes].sort(
      (a, b) => b.inDegree + b.outDegree - (a.inDegree + a.outDegree),
    )
    candidate = sorted[0]?.id ?? null
  }
  if (candidate) {
    await enterRelationMode(candidate)
  }
}

async function toggleExpandSecondary(nodeId: string) {
  if (mode.value !== 'relation' || !focalNoteId.value) return
  if (nodeId === focalNoteId.value) return

  const view = relationSubgraph.value?.nodes.find((v) => v.node.id === nodeId)
  const currentlyExpanded = expandedRelationIds.value.includes(nodeId)

  let nextExpanded: string[]
  if (currentlyExpanded) {
    nextExpanded = expandedRelationIds.value.filter((id) => id !== nodeId)
    showToast(`已收起次级分支：${view?.node.title ?? ''}`)
  } else {
    nextExpanded = [...expandedRelationIds.value, nodeId]
    showToast(`正在展开次级关联节点：${view?.node.title ?? ''}`)
  }

  await applyRelationScene(focalNoteId.value, nextExpanded, { fitCamera: false })
  engine?.triggerNodePulse(nodeId, 1.35)
}

async function expandAllSecondary() {
  if (mode.value !== 'relation' || !focalNoteId.value || !relationSubgraph.value) return
  const frontierIds = relationSubgraph.value.nodes
    .filter((v) => v.hop > 0 && v.expandableCount > 0)
    .map((v) => v.node.id)
  if (frontierIds.length === 0) return

  const merged = Array.from(new Set([...expandedRelationIds.value, ...frontierIds]))
  await applyRelationScene(focalNoteId.value, merged, { fitCamera: true })
  showToast(`已展开 ${frontierIds.length} 个次级关联节点分支`)
}

async function collapseAllSecondary() {
  if (mode.value !== 'relation' || !focalNoteId.value) return
  await applyRelationScene(focalNoteId.value, [focalNoteId.value], { fitCamera: true })
  showToast('已重置为一级关联视图')
}

function toggleCollapseDirectory(dirId: string) {
  const next = new Set(collapsedDirs.value)
  if (next.has(dirId)) {
    next.delete(dirId)
  } else {
    next.add(dirId)
  }
  collapsedDirs.value = next
  applyDirectoryScene(false)
}

async function fetchNoteDetail(noteId: string) {
  try {
    noteDetail.value = await zkApi.getNoteDetail(noteId)
  } catch {
    noteDetail.value = null
  }
}

function handleSelectNode(node: GraphNode | null) {
  selectedNode.value = node
  engine?.setSelectedNodeId(node?.id ?? null)

  if (linkModeActive.value && node?.kind === 'note' && !linkSourceId.value) {
    linkSourceId.value = node.id
    engine?.setLinkMode(true, node.id)
  }

  if (node?.kind === 'note') {
    void fetchNoteDetail(node.id)
  } else {
    noteDetail.value = null
  }
}

async function handleDoubleClickNode(node: GraphNode) {
  if (mode.value === 'directory') {
    if (node.kind === 'note') {
      await enterRelationMode(node.id)
    } else if (node.kind === 'directory') {
      toggleCollapseDirectory(node.id)
    }
    return
  }

  // Relation mode double-click: expand secondary relations if available, otherwise re-center
  if (node.kind === 'note') {
    const view = relationSubgraph.value?.nodes.find((v) => v.node.id === node.id)
    if (view && view.hop > 0 && view.expandableCount > 0) {
      await toggleExpandSecondary(node.id)
    } else if (node.id !== focalNoteId.value) {
      await enterRelationMode(node.id)
    }
  }
}

function handleToggleLinkMode() {
  if (linkModeActive.value) {
    linkModeActive.value = false
    linkSourceId.value = null
    engine?.setLinkMode(false, null)
    return
  }
  linkModeActive.value = true
  const preSource = selectedNode.value?.kind === 'note' ? selectedNode.value.id : null
  linkSourceId.value = preSource
  engine?.setLinkMode(true, preSource)
  showToast(
    preSource
      ? '已锁定起点节点，请点击另一个笔记节点建立关联'
      : '连线模式开启：依次点击两个笔记节点即可建立关联',
  )
}

function handleOpenCreateRelationModal(sourceId: string, targetId: string | null = null) {
  linkModalSource.value = sourceId
  linkModalTarget.value = targetId
  linkModalOpen.value = true
}

async function handleConfirmCreateRelation(payload: {
  sourceId: string
  targetId: string
  label: string
}) {
  creatingLink.value = true
  try {
    const res = await zkApi.createRelation(payload.sourceId, payload.targetId, payload.label)
    graph.value = res.graph
    linkModalOpen.value = false
    linkModeActive.value = false
    linkSourceId.value = null
    engine?.setLinkMode(false, null)

    if (mode.value === 'relation' && focalNoteId.value) {
      await applyRelationScene(focalNoteId.value, expandedRelationIds.value, { fitCamera: false })
    } else {
      applyDirectoryScene(false)
    }

    engine?.triggerNodePulse(payload.sourceId, 1.5)
    engine?.triggerNodePulse(payload.targetId, 1.5)

    if (selectedNode.value?.kind === 'note') {
      void fetchNoteDetail(selectedNode.value.id)
    }

    showToast(
      res.alreadyExists
        ? '这两个节点之间已存在关联关系'
        : '已成功写入 [[wikilink]] 并建立 3D 节点关联！',
    )
  } catch (err) {
    showToast(err instanceof Error ? err.message : '创建关联失败')
  } finally {
    creatingLink.value = false
  }
}

async function handleFocusNote(noteId: string) {
  if (!graph.value) return
  const target = graph.value.noteNodes.find((n) => n.id === noteId)
  if (!target) return

  if (mode.value === 'relation') {
    const alreadyVisible = relationSubgraph.value?.nodes.some((v) => v.node.id === noteId)
    if (!alreadyVisible) {
      await enterRelationMode(noteId)
      return
    }
  }
  handleSelectNode(target)
  engine?.focusNode(noteId)
}

function handleSetGlobalMorph(shape: MorphShape) {
  globalMorphShape.value = shape
  if (shape === 'auto') {
    engine?.clearCustomNodeMorphs()
  }
  engine?.setGlobalMorphShape(shape)
}

function handleMorphSingle(payload: { nodeId: string; shape: ShapeKey }) {
  engine?.setNodeMorphShape(payload.nodeId, payload.shape)
}

async function loadInitialData() {
  loading.value = true
  errorBanner.value = null
  try {
    const [g, nbs] = await Promise.all([zkApi.getGraph(), zkApi.listNotebooks()])
    graph.value = g
    notebooks.value = nbs
    collapsedDirs.value = new Set()
    mode.value = 'directory'
    applyDirectoryScene(true)
  } catch (err) {
    errorBanner.value =
      err instanceof Error ? err.message : '无法连接 Rust Axum 后端服务，请确认 zk-server 已启动'
  } finally {
    loading.value = false
  }
}

async function handleRefresh() {
  loading.value = true
  try {
    graph.value = await zkApi.refreshGraph()
    if (mode.value === 'relation' && focalNoteId.value) {
      await applyRelationScene(focalNoteId.value, expandedRelationIds.value, { fitCamera: false })
    } else {
      applyDirectoryScene(false)
    }
    showToast('已重新扫描 zk 笔记图谱')
  } catch (err) {
    showToast(err instanceof Error ? err.message : '刷新失败')
  } finally {
    loading.value = false
  }
}

async function handleSwitchNotebook(path: string) {
  loading.value = true
  try {
    const g = await zkApi.switchNotebook(path)
    graph.value = g
    notebooks.value = await zkApi.listNotebooks()
    collapsedDirs.value = new Set()
    selectedNode.value = null
    noteDetail.value = null
    focalNoteId.value = null
    expandedRelationIds.value = []
    mode.value = 'directory'
    engine?.setSelectedNodeId(null)
    applyDirectoryScene(true)
    showToast(`已切换笔记库：${g.notebookName} (${g.stats.totalNotes} 篇笔记)`)
  } catch (err) {
    showToast(err instanceof Error ? err.message : '切换笔记库失败')
  } finally {
    loading.value = false
  }
}

// Live search highlighting
watch(searchQuery, (q) => {
  const query = q.trim().toLowerCase()
  if (!query || !graph.value) {
    engine?.setSearchHighlights(new Set())
    return
  }
  const pool =
    mode.value === 'directory'
      ? graph.value.directoryNodes
      : (relationSubgraph.value?.nodes.map((v) => v.node) ?? [])
  const hits = new Set<string>()
  for (const n of pool) {
    if (
      n.title.toLowerCase().includes(query) ||
      n.path.toLowerCase().includes(query) ||
      n.tags.some((t) => t.toLowerCase().includes(query))
    ) {
      hits.add(n.id)
    }
  }
  engine?.setSearchHighlights(hits)
})

function handleSearchSubmit() {
  const query = searchQuery.value.trim().toLowerCase()
  if (!query || !graph.value) return
  const pool =
    mode.value === 'directory'
      ? graph.value.directoryNodes
      : (relationSubgraph.value?.nodes.map((v) => v.node) ?? [])
  const match = pool.find(
    (n) =>
      n.title.toLowerCase().includes(query) ||
      n.path.toLowerCase().includes(query) ||
      n.tags.some((t) => t.toLowerCase().includes(query)),
  )
  if (match) {
    handleSelectNode(match)
    engine?.focusNode(match.id)
  }
}

function onKeyDown(e: KeyboardEvent) {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
  if (e.key === 'Escape') {
    if (linkModalOpen.value) {
      linkModalOpen.value = false
    } else if (linkModeActive.value) {
      handleToggleLinkMode()
    } else if (mode.value === 'relation') {
      void handleSwitchMode('directory')
    } else if (selectedNode.value) {
      handleSelectNode(null)
    }
  } else if (e.key === 'r' || e.key === 'R') {
    engine?.resetCamera(lastBoundsRadius)
  }
}

onMounted(() => {
  if (stageRef.value && overlayRef.value) {
    engine = new ZkSceneEngine(stageRef.value, overlayRef.value, {
      onSelectNode: handleSelectNode,
      onHoverNode: (node) => {
        hoveredNode.value = node
      },
      onDoubleClickNode: (node) => {
        void handleDoubleClickNode(node)
      },
      onExpandBadgeClick: (nodeId) => {
        void toggleExpandSecondary(nodeId)
      },
      onLinkPairSelected: (src, tgt) => {
        handleOpenCreateRelationModal(src, tgt)
      },
    })
  }
  window.addEventListener('keydown', onKeyDown)
  void loadInitialData()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeyDown)
  if (toastTimer) window.clearTimeout(toastTimer)
  engine?.dispose()
  engine = null
})
</script>

<template>
  <main class="viewport">
    <!-- Three.js WebGL Stage -->
    <div ref="stageRef" class="webgl-stage" />
    <!-- Synchronized 2D Canvas Tactical HUD Layer -->
    <canvas ref="overlayRef" class="tactical-overlay" />

    <!-- Top Game HUD -->
    <TopHudBar
      :mode="mode"
      :notebook-name="graph?.notebookName ?? 'Loading...'"
      :notebooks="notebooks"
      :active-notebook-path="graph?.notebookDir ?? ''"
      :stats="graph?.stats ?? null"
      :focal-title="focalTitle"
      :expanded-count="expandedSecondaryCount"
      :search-query="searchQuery"
      :loading="loading"
      @switch-mode="handleSwitchMode"
      @switch-notebook="handleSwitchNotebook"
      @refresh="handleRefresh"
      @update:search-query="searchQuery = $event"
      @search-submit="handleSearchSubmit"
    />

    <!-- Hover Telemetry Chip (Bottom-Left) -->
    <AnimatePresence>
      <Motion
        v-if="hoveredNode"
        key="hover-chip"
        tag="div"
        class="hover-telemetry hud-panel"
        :initial="{ opacity: 0, y: 12, scale: 0.96 }"
        :animate="{ opacity: 1, y: 0, scale: 1 }"
        :exit="{ opacity: 0, y: 10, scale: 0.96 }"
        :transition="{ type: 'spring', stiffness: 320, damping: 26 }"
      >
        <div class="ht-top mono">
          <span class="ht-kind">{{ hoveredNode.kind.toUpperCase() }}</span>
          <span v-if="hoveredNode.kind === 'note'" class="ht-links">
            {{ hoveredNode.outDegree }} OUT · {{ hoveredNode.inDegree }} IN
          </span>
          <span v-else class="ht-links">{{ hoveredNode.childCount }} ITEMS</span>
        </div>
        <div class="ht-title">{{ hoveredNode.title }}</div>
        <div class="ht-hint mono">
          {{
            hoveredNode.kind === 'note'
              ? mode === 'directory'
                ? '双击进入关联节点模式 →'
                : '双击展开次级关联 / 切换中心'
              : '双击折叠或展开目录星团'
          }}
        </div>
      </Motion>
    </AnimatePresence>

    <!-- Right Node Inspector Drawer -->
    <NodeInspectorDrawer
      :selected-node="selectedNode"
      :note-detail="noteDetail"
      :relation-view="selectedRelationView"
      :mode="mode"
      :is-collapsed-dir="Boolean(selectedNode && collapsedDirs.has(selectedNode.id))"
      @close="handleSelectNode(null)"
      @enter-relation="enterRelationMode"
      @toggle-expand-secondary="toggleExpandSecondary"
      @toggle-collapse-dir="toggleCollapseDirectory"
      @open-create-relation="handleOpenCreateRelationModal($event, null)"
      @morph-single="handleMorphSingle"
      @focus-note="handleFocusNote"
    />

    <!-- Bottom Tactical Dock -->
    <BottomDock
      :mode="mode"
      :global-morph-shape="globalMorphShape"
      :link-mode-active="linkModeActive"
      :link-source-title="linkSourceTitle"
      :has-expandable-secondary="hasExpandableSecondary"
      :expanded-secondary-count="expandedSecondaryCount"
      @set-morph="handleSetGlobalMorph"
      @toggle-link-mode="handleToggleLinkMode"
      @expand-all-secondary="expandAllSecondary"
      @collapse-secondary="collapseAllSecondary"
      @reset-camera="engine?.resetCamera(lastBoundsRadius)"
    />

    <!-- Create Relation Modal -->
    <CreateRelationModal
      :open="linkModalOpen"
      :notes="graph?.noteNodes ?? []"
      :initial-source-id="linkModalSource"
      :initial-target-id="linkModalTarget"
      :submitting="creatingLink"
      @close="linkModalOpen = false"
      @confirm="handleConfirmCreateRelation"
    />

    <!-- Toast Notification -->
    <AnimatePresence>
      <Motion
        v-if="toastMessage"
        key="toast"
        tag="div"
        class="toast-pill hud-panel"
        :initial="{ y: -16, opacity: 0, scale: 0.94 }"
        :animate="{ y: 0, opacity: 1, scale: 1 }"
        :exit="{ y: -14, opacity: 0, scale: 0.94 }"
        :transition="{ type: 'spring', stiffness: 300, damping: 24 }"
      >
        <span class="toast-dot" />
        <span>{{ toastMessage }}</span>
      </Motion>
    </AnimatePresence>

    <!-- Error Overlay -->
    <div v-if="errorBanner" class="error-overlay hud-panel">
      <h3>连接后端失败</h3>
      <p>{{ errorBanner }}</p>
      <button class="hud-chip active" @click="loadInitialData">重试连接</button>
    </div>
  </main>
</template>

<style scoped>
.viewport {
  position: relative;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
}

.webgl-stage {
  position: absolute;
  inset: 0;
  z-index: 1;
}

.tactical-overlay {
  position: absolute;
  inset: 0;
  z-index: 2;
  pointer-events: none;
}

.hover-telemetry {
  position: fixed;
  left: 16px;
  bottom: 92px;
  z-index: 18;
  width: 248px;
  padding: 11px 13px;
  border-radius: 13px;
  pointer-events: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.ht-top {
  display: flex;
  justify-content: space-between;
  font-size: 10px;
  letter-spacing: 0.08em;
}

.ht-kind {
  color: var(--accent-cyan);
  font-weight: 700;
}

.ht-links {
  color: var(--text-muted);
}

.ht-title {
  font-size: 13.5px;
  font-weight: 700;
  color: #ffffff;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ht-hint {
  font-size: 10.5px;
  color: var(--accent-amber);
}

.toast-pill {
  position: fixed;
  top: 72px;
  left: 16px;
  z-index: 35;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  border-color: rgba(56, 232, 255, 0.6);
  color: #ffffff;
  pointer-events: none;
}

.toast-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: var(--accent-cyan);
  box-shadow: 0 0 10px var(--accent-cyan);
}

.error-overlay {
  position: fixed;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  z-index: 50;
  padding: 24px;
  border-radius: 16px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  text-align: center;
  max-width: 380px;
}
</style>
