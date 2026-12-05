<script setup lang="ts">
import { AnimatePresence, Motion } from 'motion-v'
import {
  ArrowDownLeft,
  ArrowUpRight,
  Box,
  Circle,
  Diamond,
  Expand,
  FolderClosed,
  FolderOpen,
  Link2,
  Minimize2,
  Network,
  Sparkle,
  Target,
  X,
} from 'lucide-vue-next'
import type { GraphNode, NoteDetail, RelationNodeView, ViewMode } from '@/types/graph'
import type { ShapeKey } from '@/engine/morphGeometry'

defineProps<{
  selectedNode: GraphNode | null
  noteDetail: NoteDetail | null
  relationView: RelationNodeView | null
  mode: ViewMode
  isCollapsedDir: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'enter-relation', noteId: string): void
  (e: 'toggle-expand-secondary', noteId: string): void
  (e: 'toggle-collapse-dir', dirId: string): void
  (e: 'open-create-relation', sourceId: string): void
  (e: 'morph-single', payload: { nodeId: string; shape: ShapeKey }): void
  (e: 'focus-note', noteId: string): void
}>()

const singleShapes: Array<{ id: ShapeKey; label: string; icon: unknown }> = [
  { id: 'orb', label: '球体', icon: Circle },
  { id: 'crystal', label: '棱晶', icon: Diamond },
  { id: 'star', label: '星芒', icon: Sparkle },
  { id: 'hypercube', label: '立方', icon: Box },
]
</script>

<template>
  <AnimatePresence>
    <Motion
      v-if="selectedNode"
      key="inspector"
      tag="aside"
      class="inspector-drawer hud-panel"
      :initial="{ x: 340, opacity: 0, scale: 0.96 }"
      :animate="{ x: 0, opacity: 1, scale: 1 }"
      :exit="{ x: 340, opacity: 0, scale: 0.96 }"
      :transition="{ type: 'spring', stiffness: 260, damping: 26 }"
    >
      <!-- Header -->
      <div class="drawer-header">
        <div class="badge-row mono">
          <span class="kind-badge" :class="selectedNode.kind">
            {{ selectedNode.kind === 'root' ? 'VAULT ROOT' : selectedNode.kind === 'directory' ? 'DIRECTORY' : 'ZK NOTE' }}
          </span>
          <span v-if="mode === 'relation' && relationView" class="hop-badge">
            {{ relationView.hop === 0 ? 'CENTER CORE' : `HOP ${relationView.hop}` }}
          </span>
        </div>
        <button class="close-btn" title="关闭面板" @click="emit('close')">
          <X :size="15" />
        </button>
      </div>

      <h2 class="node-title">{{ selectedNode.title }}</h2>
      <p class="node-path mono">/{{ selectedNode.path || 'vault-root' }}</p>

      <!-- Tags -->
      <div v-if="selectedNode.tags.length > 0" class="tag-list">
        <span v-for="tag in selectedNode.tags" :key="tag" class="tag-pill mono">#{{ tag }}</span>
      </div>

      <!-- Key Metrics -->
      <div class="metric-grid mono">
        <template v-if="selectedNode.kind === 'note'">
          <div class="metric-box">
            <span class="metric-val cyan">{{ selectedNode.outDegree }}</span>
            <span class="metric-lbl">出链</span>
          </div>
          <div class="metric-box">
            <span class="metric-val violet">{{ selectedNode.inDegree }}</span>
            <span class="metric-lbl">反链</span>
          </div>
          <div class="metric-box">
            <span class="metric-val">{{ selectedNode.wordCount }}</span>
            <span class="metric-lbl">字数</span>
          </div>
        </template>
        <template v-else>
          <div class="metric-box">
            <span class="metric-val cyan">{{ selectedNode.childCount }}</span>
            <span class="metric-lbl">子节点</span>
          </div>
          <div class="metric-box">
            <span class="metric-val violet">L{{ selectedNode.depth }}</span>
            <span class="metric-lbl">层级</span>
          </div>
        </template>
      </div>

      <!-- Primary Mode & Relation Actions -->
      <div class="action-stack">
        <template v-if="selectedNode.kind === 'note'">
          <button
            v-if="mode === 'directory'"
            class="primary-cta"
            @click="emit('enter-relation', selectedNode.id)"
          >
            <Network :size="15" />
            <span>进入关联节点模式</span>
          </button>

          <template v-else>
            <button
              v-if="relationView && relationView.hop > 0 && relationView.expandableCount > 0"
              class="primary-cta amber-cta"
              @click="emit('toggle-expand-secondary', selectedNode.id)"
            >
              <Expand :size="15" />
              <span>展开次级关联节点 (+{{ relationView.expandableCount }})</span>
            </button>

            <button
              v-else-if="relationView && relationView.hop > 0 && relationView.expanded"
              class="secondary-cta"
              @click="emit('toggle-expand-secondary', selectedNode.id)"
            >
              <Minimize2 :size="14" />
              <span>收起该节点次级分支</span>
            </button>

            <button
              v-if="relationView && relationView.hop > 0"
              class="secondary-cta"
              @click="emit('enter-relation', selectedNode.id)"
            >
              <Target :size="14" />
              <span>设为关联星图中心</span>
            </button>
          </template>

          <button class="secondary-cta" @click="emit('open-create-relation', selectedNode.id)">
            <Link2 :size="14" />
            <span>创建到此/其他节点的关联</span>
          </button>
        </template>

        <template v-else-if="selectedNode.kind === 'directory'">
          <button class="primary-cta" @click="emit('toggle-collapse-dir', selectedNode.id)">
            <FolderOpen v-if="isCollapsedDir" :size="15" />
            <FolderClosed v-else :size="15" />
            <span>{{ isCollapsedDir ? '展开目录子节点' : '收起目录子节点' }}</span>
          </button>
        </template>
      </div>

      <!-- Per-Node Morph Controller -->
      <div class="sub-block">
        <div class="sub-title mono">单节点实时变形</div>
        <div class="mini-morph-row">
          <button
            v-for="s in singleShapes"
            :key="s.id"
            class="mini-morph-btn"
            @click="emit('morph-single', { nodeId: selectedNode.id, shape: s.id })"
          >
            <component :is="s.icon" :size="13" />
            <span>{{ s.label }}</span>
          </button>
        </div>
      </div>

      <!-- Connected Notes List -->
      <div v-if="noteDetail && selectedNode.kind === 'note'" class="detail-scroll">
        <div v-if="noteDetail.outgoing.length > 0" class="sub-block">
          <div class="sub-title mono">
            <ArrowUpRight :size="12" />
            <span>出链关联 ({{ noteDetail.outgoing.length }})</span>
          </div>
          <div class="link-list">
            <button
              v-for="n in noteDetail.outgoing"
              :key="n.id"
              class="link-item"
              @click="emit('focus-note', n.id)"
            >
              <span class="dot cyan" />
              <span class="link-title">{{ n.title }}</span>
            </button>
          </div>
        </div>

        <div v-if="noteDetail.incoming.length > 0" class="sub-block">
          <div class="sub-title mono">
            <ArrowDownLeft :size="12" />
            <span>反向引用 ({{ noteDetail.incoming.length }})</span>
          </div>
          <div class="link-list">
            <button
              v-for="n in noteDetail.incoming"
              :key="n.id"
              class="link-item"
              @click="emit('focus-note', n.id)"
            >
              <span class="dot violet" />
              <span class="link-title">{{ n.title }}</span>
            </button>
          </div>
        </div>

        <div class="sub-block">
          <div class="sub-title mono">NOTE PREVIEW</div>
          <pre class="note-preview">{{ noteDetail.rawContent }}</pre>
        </div>
      </div>

      <div v-else-if="selectedNode.excerpt" class="sub-block">
        <div class="sub-title mono">SUMMARY</div>
        <p class="excerpt-text">{{ selectedNode.excerpt }}</p>
      </div>
    </Motion>
  </AnimatePresence>
</template>

<style scoped>
.inspector-drawer {
  position: fixed;
  top: 72px;
  right: 16px;
  bottom: 118px;
  width: 318px;
  z-index: 25;
  border-radius: 16px;
  padding: 15px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow: hidden;
}

.drawer-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.badge-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.kind-badge {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.1em;
  padding: 2px 8px;
  border-radius: 999px;
}

.kind-badge.note {
  background: rgba(56, 232, 255, 0.16);
  border: 1px solid rgba(56, 232, 255, 0.45);
  color: var(--accent-cyan);
}

.kind-badge.directory {
  background: rgba(168, 85, 247, 0.18);
  border: 1px solid rgba(168, 85, 247, 0.5);
  color: #d8b4fe;
}

.kind-badge.root {
  background: rgba(251, 191, 36, 0.18);
  border: 1px solid rgba(251, 191, 36, 0.5);
  color: #fde68a;
}

.hop-badge {
  font-size: 10px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(251, 191, 36, 0.18);
  border: 1px solid rgba(251, 191, 36, 0.45);
  color: #fef08a;
}

.close-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.25);
  background: rgba(15, 23, 42, 0.7);
  color: var(--text-secondary);
  cursor: pointer;
}

.close-btn:hover {
  color: #ffffff;
  border-color: var(--accent-cyan);
}

.node-title {
  font-size: 17px;
  font-weight: 700;
  line-height: 1.3;
  color: #ffffff;
  word-break: break-word;
}

.node-path {
  font-size: 11px;
  color: var(--text-muted);
  word-break: break-all;
  margin-top: -6px;
}

.tag-list {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.tag-pill {
  font-size: 10.5px;
  padding: 2px 7px;
  border-radius: 6px;
  background: rgba(56, 232, 255, 0.1);
  border: 1px solid rgba(56, 232, 255, 0.24);
  color: #a5f3fc;
}

.metric-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}

.metric-box {
  background: rgba(6, 12, 28, 0.75);
  border: 1px solid rgba(148, 163, 184, 0.18);
  border-radius: 10px;
  padding: 7px 8px;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.metric-val {
  font-size: 15px;
  font-weight: 700;
}

.metric-val.cyan {
  color: var(--accent-cyan);
}

.metric-val.violet {
  color: #d8b4fe;
}

.metric-lbl {
  font-size: 10px;
  color: var(--text-muted);
}

.action-stack {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.primary-cta {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  padding: 9px 12px;
  border-radius: 11px;
  border: 1px solid rgba(56, 232, 255, 0.7);
  background: linear-gradient(135deg, rgba(14, 165, 233, 0.35), rgba(139, 92, 246, 0.35));
  color: #ffffff;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: transform 0.15s ease, box-shadow 0.2s ease;
}

.primary-cta:hover {
  transform: translateY(-1px);
  box-shadow: 0 0 24px rgba(56, 232, 255, 0.35);
}

.primary-cta.amber-cta {
  border-color: rgba(251, 191, 36, 0.8);
  background: linear-gradient(135deg, rgba(245, 158, 11, 0.38), rgba(234, 88, 12, 0.34));
}

.primary-cta.amber-cta:hover {
  box-shadow: 0 0 24px rgba(251, 191, 36, 0.38);
}

.secondary-cta {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 7px 10px;
  border-radius: 10px;
  border: 1px solid rgba(148, 163, 184, 0.25);
  background: rgba(12, 22, 46, 0.72);
  color: var(--text-primary);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.2s ease, background 0.2s ease;
}

.secondary-cta:hover {
  border-color: var(--accent-cyan);
  background: rgba(20, 36, 72, 0.88);
}

.sub-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sub-title {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--text-secondary);
}

.mini-morph-row {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 5px;
}

.mini-morph-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 6px 4px;
  border-radius: 9px;
  border: 1px solid rgba(56, 232, 255, 0.2);
  background: rgba(8, 16, 36, 0.78);
  color: var(--text-secondary);
  font-size: 10.5px;
  cursor: pointer;
  transition: all 0.18s ease;
}

.mini-morph-btn:hover {
  color: #ffffff;
  border-color: var(--accent-cyan);
  background: rgba(56, 232, 255, 0.16);
}

.detail-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-right: 4px;
}

.link-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.link-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 9px;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.15);
  background: rgba(8, 15, 34, 0.72);
  color: var(--text-primary);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.18s ease, background 0.18s ease;
}

.link-item:hover {
  border-color: var(--accent-cyan);
  background: rgba(18, 34, 68, 0.85);
}

.dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  flex-shrink: 0;
}

.dot.cyan {
  background: var(--accent-cyan);
  box-shadow: 0 0 8px var(--accent-cyan);
}

.dot.violet {
  background: #c084fc;
  box-shadow: 0 0 8px #c084fc;
}

.link-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.note-preview {
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 1.55;
  color: #cbd5e1;
  background: rgba(4, 9, 22, 0.85);
  border: 1px solid rgba(148, 163, 184, 0.16);
  border-radius: 10px;
  padding: 10px;
  white-space: pre-wrap;
  word-break: break-word;
  user-select: text;
}

.excerpt-text {
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-secondary);
}
</style>
