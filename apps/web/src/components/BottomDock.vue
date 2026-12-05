<script setup lang="ts">
import { Motion } from 'motion-v'
import {
  Box,
  Circle,
  Compass,
  Diamond,
  Expand,
  Link2,
  RotateCcw,
  Sparkle,
  Wand2,
} from 'lucide-vue-next'
import type { MorphShape, ViewMode } from '@/types/graph'

defineProps<{
  mode: ViewMode
  globalMorphShape: MorphShape
  linkModeActive: boolean
  linkSourceTitle: string | null
  hasExpandableSecondary: boolean
  expandedSecondaryCount: number
}>()

const emit = defineEmits<{
  (e: 'set-morph', shape: MorphShape): void
  (e: 'toggle-link-mode'): void
  (e: 'expand-all-secondary'): void
  (e: 'collapse-secondary'): void
  (e: 'reset-camera'): void
}>()

const morphOptions: Array<{ id: MorphShape; label: string; icon: unknown }> = [
  { id: 'auto', label: '智能形态', icon: Wand2 },
  { id: 'orb', label: '能量球', icon: Circle },
  { id: 'crystal', label: '棱晶', icon: Diamond },
  { id: 'star', label: '星芒', icon: Sparkle },
  { id: 'hypercube', label: '超立方', icon: Box },
]
</script>

<template>
  <Motion
    tag="footer"
    class="bottom-dock-wrap"
    :initial="{ y: 32, opacity: 0 }"
    :animate="{ y: 0, opacity: 1 }"
    :transition="{ type: 'spring', stiffness: 210, damping: 24, delay: 0.08 }"
  >
    <!-- Live Link Mode Tactical Banner -->
    <div v-if="linkModeActive" class="link-banner hud-panel">
      <Link2 :size="14" class="banner-icon" />
      <span v-if="!linkSourceTitle">
        <strong>连线模式已激活</strong> — 点击任意起始笔记节点，再点击目标节点建立关联
      </span>
      <span v-else>
        起点已锁定：<strong>{{ linkSourceTitle }}</strong> — 请点击目标笔记节点完成连线（Esc 取消）
      </span>
    </div>

    <div class="bottom-dock hud-panel">
      <!-- Morph Forge -->
      <div class="dock-section">
        <span class="section-tag mono">MORPH</span>
        <div class="morph-group">
          <button
            v-for="opt in morphOptions"
            :key="opt.id"
            class="hud-chip morph-btn"
            :class="{ active: globalMorphShape === opt.id }"
            @click="emit('set-morph', opt.id)"
          >
            <component :is="opt.icon" :size="13" />
            <span>{{ opt.label }}</span>
          </button>
        </div>
      </div>

      <div class="dock-divider" />

      <!-- Tactical Actions -->
      <div class="dock-section">
        <button
          class="hud-chip amber"
          :class="{ active: linkModeActive }"
          title="在 3D 画布中点击两个笔记节点，直接写入 zk 双向关联"
          @click="emit('toggle-link-mode')"
        >
          <Link2 :size="14" />
          <span>{{ linkModeActive ? '取消连线' : '创建节点关联' }}</span>
        </button>

        <button
          v-if="mode === 'relation' && hasExpandableSecondary"
          class="hud-chip"
          title="展开当前所有可展开的次级关联节点"
          @click="emit('expand-all-secondary')"
        >
          <Expand :size="14" />
          <span>展开次级节点</span>
        </button>

        <button
          v-if="mode === 'relation' && expandedSecondaryCount > 0"
          class="hud-chip"
          title="收起所有次级关联节点，仅保留一级关联"
          @click="emit('collapse-secondary')"
        >
          <RotateCcw :size="13" />
          <span>重置次级 ({{ expandedSecondaryCount }})</span>
        </button>

        <button class="hud-chip" title="重置 3D 镜头视角 (R)" @click="emit('reset-camera')">
          <Compass :size="14" />
          <span>重置视角</span>
        </button>
      </div>
    </div>

    <div class="gesture-hint mono">
      <template v-if="mode === 'directory'">
        单击选中 · 双击笔记进入关联模式 · 双击目录折叠/展开 · 拖拽节点自由排布 · 滚轮缩放
      </template>
      <template v-else>
        点击橙色 [+N 展开] 徽章或双击邻居展开次级关联 · 拖拽节点重排 · Esc 返回目录主视角
      </template>
    </div>
  </Motion>
</template>

<style scoped>
.bottom-dock-wrap {
  position: fixed;
  bottom: 14px;
  left: 16px;
  right: 16px;
  z-index: 20;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  pointer-events: none;
}

.bottom-dock-wrap > * {
  pointer-events: auto;
}

.link-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 14px;
  border-radius: 999px;
  border-color: rgba(251, 191, 36, 0.72);
  color: #fef3c7;
  font-size: 12px;
  box-shadow: 0 0 24px rgba(251, 191, 36, 0.25);
}

.banner-icon {
  color: var(--accent-amber);
}

.bottom-dock {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-radius: 16px;
  flex-wrap: nowrap;
  justify-content: center;
  max-width: calc(100vw - 24px);
  overflow-x: auto;
}

.dock-section {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}

.section-tag {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.12em;
  color: var(--accent-cyan);
  opacity: 0.78;
  margin-right: 2px;
}

.morph-group {
  display: flex;
  align-items: center;
  gap: 4px;
}

.morph-btn {
  padding: 5px 9px;
  font-size: 11px;
  white-space: nowrap;
}

.bottom-dock :deep(.hud-chip) {
  padding: 5px 9px;
  font-size: 11.5px;
  white-space: nowrap;
}

.dock-divider {
  width: 1px;
  height: 22px;
  background: rgba(148, 163, 184, 0.25);
}

.gesture-hint {
  font-size: 11px;
  color: rgba(142, 166, 200, 0.78);
  text-shadow: 0 1px 6px rgba(0, 0, 0, 0.85);
  pointer-events: none;
  text-align: center;
}
</style>
