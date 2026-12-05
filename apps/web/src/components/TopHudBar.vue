<script setup lang="ts">
import { ref } from 'vue'
import { Motion } from 'motion-v'
import {
  FolderPlus,
  FolderTree,
  Network,
  RefreshCw,
  Search,
  Sparkles,
  ArrowLeft,
  Database,
} from 'lucide-vue-next'
import type { GraphStats, NotebookOption, ViewMode } from '@/types/graph'

const props = defineProps<{
  mode: ViewMode
  notebookName: string
  notebooks: NotebookOption[]
  activeNotebookPath: string
  stats: GraphStats | null
  focalTitle: string | null
  expandedCount: number
  searchQuery: string
  loading: boolean
}>()

const emit = defineEmits<{
  (e: 'switch-mode', mode: ViewMode): void
  (e: 'switch-notebook', path: string): void
  (e: 'refresh'): void
  (e: 'update:searchQuery', value: string): void
  (e: 'search-submit'): void
}>()

const customPathOpen = ref(false)
const customPathInput = ref('')

function onNotebookChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  if (value && value !== props.activeNotebookPath) {
    emit('switch-notebook', value)
  }
}

function submitCustomNotebook() {
  const path = customPathInput.value.trim()
  if (!path) return
  emit('switch-notebook', path)
  customPathOpen.value = false
  customPathInput.value = ''
}
</script>

<template>
  <Motion
    tag="header"
    class="top-hud"
    :initial="{ y: -24, opacity: 0 }"
    :animate="{ y: 0, opacity: 1 }"
    :transition="{ type: 'spring', stiffness: 220, damping: 24 }"
  >
    <!-- Brand & Notebook Switcher -->
    <div class="hud-panel brand-cluster">
      <div class="brand-logo">
        <Sparkles :size="16" class="logo-icon" />
        <span class="brand-title">ZK·VISUAL</span>
        <span class="brand-tag mono">3D</span>
      </div>

      <div class="divider" />

      <div class="notebook-picker">
        <Database :size="14" class="picker-icon" />
        <select
          class="notebook-select"
          :value="activeNotebookPath"
          title="切换 zk 笔记库"
          @change="onNotebookChange"
        >
          <option v-for="nb in notebooks" :key="nb.path" :value="nb.path">
            {{ nb.name }}
          </option>
        </select>
      </div>

      <button
        class="icon-btn"
        title="打开自定义本地 zk 目录"
        @click="customPathOpen = !customPathOpen"
      >
        <FolderPlus :size="14" />
      </button>

      <button
        class="icon-btn"
        title="重新扫描 zk 笔记"
        :disabled="loading"
        @click="emit('refresh')"
      >
        <RefreshCw :size="14" :class="{ spinning: loading }" />
      </button>

      <div v-if="customPathOpen" class="custom-path-popover hud-panel">
        <input
          v-model="customPathInput"
          type="text"
          class="custom-path-input mono"
          placeholder="输入本地 zk 目录，如 ~/notes"
          @keydown.enter="submitCustomNotebook"
          @keydown.escape="customPathOpen = false"
        />
        <button class="hud-chip active" @click="submitCustomNotebook">打开</button>
      </div>
    </div>

    <!-- Center Mode Switcher & Relation Breadcrumb -->
    <div class="hud-panel mode-cluster">
      <button
        class="mode-btn"
        :class="{ active: mode === 'directory' }"
        @click="emit('switch-mode', 'directory')"
      >
        <FolderTree :size="15" />
        <span>目录节点模式</span>
        <span class="mode-sub">主视角</span>
      </button>

      <button
        class="mode-btn relation"
        :class="{ active: mode === 'relation' }"
        @click="emit('switch-mode', 'relation')"
      >
        <Network :size="15" />
        <span>关联节点模式</span>
        <span v-if="mode === 'relation' && focalTitle" class="focal-pill">
          {{ focalTitle.slice(0, 12) }}{{ focalTitle.length > 12 ? '…' : '' }}
        </span>
      </button>

      <button
        v-if="mode === 'relation'"
        class="back-btn"
        title="返回目录节点主视角 (Esc)"
        @click="emit('switch-mode', 'directory')"
      >
        <ArrowLeft :size="14" />
        <span>返回主视角</span>
      </button>
    </div>

    <!-- Search & Telemetry Stats -->
    <div class="hud-panel telemetry-cluster">
      <div class="search-box">
        <Search :size="14" class="search-icon" />
        <input
          type="text"
          class="search-input"
          placeholder="定位节点 / 标签..."
          :value="searchQuery"
          @input="emit('update:searchQuery', ($event.target as HTMLInputElement).value)"
          @keydown.enter="emit('search-submit')"
        />
      </div>

      <div v-if="stats" class="stats-row mono">
        <div class="stat-item" title="笔记总数">
          <span class="stat-val cyan">{{ stats.totalNotes }}</span>
          <span class="stat-lbl">NOTES</span>
        </div>
        <div class="stat-item" title="目录节点">
          <span class="stat-val violet">{{ stats.totalDirectories }}</span>
          <span class="stat-lbl">DIRS</span>
        </div>
        <div class="stat-item" title="双向关联边">
          <span class="stat-val amber">{{ stats.totalLinks }}</span>
          <span class="stat-lbl">LINKS</span>
        </div>
      </div>
    </div>
  </Motion>
</template>

<style scoped>
.top-hud {
  position: fixed;
  top: 14px;
  left: 16px;
  right: 16px;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  pointer-events: none;
}

.top-hud > * {
  pointer-events: auto;
}

.brand-cluster {
  position: relative;
}

.custom-path-popover {
  position: absolute;
  top: calc(100% + 8px);
  left: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 12px;
  z-index: 30;
}

.custom-path-input {
  width: 240px;
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid rgba(56, 232, 255, 0.35);
  background: rgba(6, 12, 28, 0.92);
  color: var(--text-primary);
  font-size: 12px;
  outline: none;
}

.custom-path-input:focus {
  border-color: var(--accent-cyan);
}

.brand-cluster,
.mode-cluster,
.telemetry-cluster {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 12px;
  border-radius: 14px;
}

.brand-logo {
  display: flex;
  align-items: center;
  gap: 7px;
}

.logo-icon {
  color: var(--accent-cyan);
  filter: drop-shadow(0 0 8px rgba(56, 232, 255, 0.7));
}

.brand-title {
  font-weight: 800;
  font-size: 14px;
  letter-spacing: 0.12em;
  background: linear-gradient(90deg, #ffffff, #38e8ff);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}

.brand-tag {
  font-size: 10px;
  padding: 2px 5px;
  border-radius: 5px;
  background: rgba(56, 232, 255, 0.16);
  border: 1px solid rgba(56, 232, 255, 0.35);
  color: var(--accent-cyan);
}

.divider {
  width: 1px;
  height: 18px;
  background: rgba(148, 163, 184, 0.25);
}

.notebook-picker {
  display: flex;
  align-items: center;
  gap: 6px;
}

.picker-icon {
  color: var(--accent-violet);
}

.notebook-select {
  background: rgba(15, 23, 42, 0.85);
  color: var(--text-primary);
  border: 1px solid rgba(148, 163, 184, 0.25);
  border-radius: 8px;
  padding: 4px 8px;
  font-size: 12px;
  outline: none;
  cursor: pointer;
  max-width: 170px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.notebook-select:hover,
.notebook-select:focus {
  border-color: var(--accent-cyan);
}

.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.7);
  border: 1px solid rgba(56, 232, 255, 0.22);
  color: var(--text-secondary);
  cursor: pointer;
  transition: all 0.2s ease;
}

.icon-btn:hover {
  color: var(--accent-cyan);
  border-color: var(--accent-cyan);
}

.spinning {
  animation: spin 0.9s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.mode-cluster {
  padding: 4px;
  gap: 6px;
}

.mode-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 11px;
  border-radius: 10px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: all 0.22s ease;
}

.mode-btn:hover {
  color: var(--text-primary);
  background: rgba(56, 232, 255, 0.08);
}

.mode-btn.active {
  color: #ffffff;
  background: linear-gradient(135deg, rgba(56, 232, 255, 0.24), rgba(59, 130, 246, 0.22));
  border-color: rgba(56, 232, 255, 0.65);
  box-shadow: 0 0 18px rgba(56, 232, 255, 0.22);
}

.mode-btn.relation.active {
  background: linear-gradient(135deg, rgba(251, 191, 36, 0.24), rgba(168, 85, 247, 0.24));
  border-color: rgba(251, 191, 36, 0.7);
  box-shadow: 0 0 18px rgba(251, 191, 36, 0.25);
}

.mode-sub {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(56, 232, 255, 0.14);
  color: var(--accent-cyan);
}

.focal-pill {
  font-size: 10.5px;
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(251, 191, 36, 0.2);
  color: #fde68a;
  max-width: 110px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.back-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 10px;
  border-radius: 9px;
  border: 1px solid rgba(148, 163, 184, 0.25);
  background: rgba(15, 23, 42, 0.7);
  color: var(--text-secondary);
  font-size: 11.5px;
  white-space: nowrap;
  cursor: pointer;
  transition: all 0.2s ease;
}

.back-btn:hover {
  color: #ffffff;
  border-color: var(--accent-cyan);
}

.search-box {
  position: relative;
  display: flex;
  align-items: center;
}

.search-icon {
  position: absolute;
  left: 9px;
  color: var(--text-muted);
  pointer-events: none;
}

.search-input {
  width: 135px;
  padding: 6px 10px 6px 28px;
  border-radius: 9px;
  border: 1px solid rgba(56, 232, 255, 0.2);
  background: rgba(6, 12, 28, 0.85);
  color: var(--text-primary);
  font-size: 12px;
  outline: none;
  transition: width 0.22s ease, border-color 0.2s ease;
}

.search-input:focus {
  width: 180px;
  border-color: var(--accent-cyan);
}

.stats-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-left: 6px;
  border-left: 1px solid rgba(148, 163, 184, 0.2);
}

.stat-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  line-height: 1.05;
}

.stat-val {
  font-size: 13px;
  font-weight: 700;
}

.stat-val.cyan {
  color: var(--accent-cyan);
}

.stat-val.violet {
  color: #c084fc;
}

.stat-val.amber {
  color: var(--accent-amber);
}

.stat-lbl {
  font-size: 8.5px;
  letter-spacing: 0.08em;
  color: var(--text-muted);
}

@media (max-width: 1240px) {
  .stats-row,
  .mode-sub,
  .focal-pill {
    display: none;
  }
}
</style>
