<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { AnimatePresence, Motion } from 'motion-v'
import { Link2, Search, X } from 'lucide-vue-next'
import type { GraphNode } from '@/types/graph'

const props = defineProps<{
  open: boolean
  notes: GraphNode[]
  initialSourceId: string | null
  initialTargetId: string | null
  submitting: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'confirm', payload: { sourceId: string; targetId: string; label: string }): void
}>()

const sourceId = ref('')
const targetId = ref('')
const label = ref('')
const filterText = ref('')

watch(
  () => [props.open, props.initialSourceId, props.initialTargetId] as const,
  ([isOpen, src, tgt]) => {
    if (isOpen) {
      sourceId.value = src ?? props.notes[0]?.id ?? ''
      targetId.value = tgt ?? ''
      label.value = ''
      filterText.value = ''
    }
  },
  { immediate: true },
)

const filteredTargets = computed(() => {
  const q = filterText.value.trim().toLowerCase()
  return props.notes.filter((n) => {
    if (n.id === sourceId.value) return false
    if (!q) return true
    return (
      n.title.toLowerCase().includes(q) ||
      n.path.toLowerCase().includes(q) ||
      n.tags.some((t) => t.toLowerCase().includes(q))
    )
  })
})

const canSubmit = computed(
  () => Boolean(sourceId.value && targetId.value && sourceId.value !== targetId.value && !props.submitting),
)

function handleSubmit() {
  if (!canSubmit.value) return
  emit('confirm', {
    sourceId: sourceId.value,
    targetId: targetId.value,
    label: label.value.trim(),
  })
}
</script>

<template>
  <AnimatePresence>
    <div v-if="open" class="modal-backdrop" @click.self="emit('close')">
      <Motion
        tag="div"
        class="modal-card hud-panel"
        :initial="{ scale: 0.9, opacity: 0, y: 18 }"
        :animate="{ scale: 1, opacity: 1, y: 0 }"
        :exit="{ scale: 0.92, opacity: 0, y: 12 }"
        :transition="{ type: 'spring', stiffness: 280, damping: 24 }"
      >
        <div class="modal-header">
          <div class="modal-title">
            <Link2 :size="16" class="title-icon" />
            <span>建立 zk 节点关联</span>
          </div>
          <button class="close-btn" @click="emit('close')">
            <X :size="15" />
          </button>
        </div>

        <p class="modal-desc">
          将在源笔记中写入标准 <code class="mono">[[wikilink]]</code> 并实时刷新 3D 关联星图。
        </p>

        <div class="field">
          <label class="field-label">源笔记节点 (Source)</label>
          <select v-model="sourceId" class="field-input">
            <option v-for="n in notes" :key="n.id" :value="n.id">
              {{ n.title }} ({{ n.path }})
            </option>
          </select>
        </div>

        <div class="field">
          <label class="field-label">目标笔记节点 (Target)</label>
          <div class="filter-wrap">
            <Search :size="13" class="filter-icon" />
            <input
              v-model="filterText"
              type="text"
              class="field-input with-icon"
              placeholder="筛选目标笔记..."
            />
          </div>
          <div class="target-list">
            <button
              v-for="n in filteredTargets"
              :key="n.id"
              type="button"
              class="target-option"
              :class="{ selected: targetId === n.id }"
              @click="targetId = n.id"
            >
              <span class="t-title">{{ n.title }}</span>
              <span class="t-path mono">{{ n.path }}</span>
            </button>
          </div>
        </div>

        <div class="field">
          <label class="field-label">关联别名 / 关系标注（可选）</label>
          <input
            v-model="label"
            type="text"
            class="field-input"
            placeholder="例如：底层架构 / 延伸阅读..."
          />
        </div>

        <div class="modal-actions">
          <button class="hud-chip" @click="emit('close')">取消</button>
          <button class="confirm-btn" :disabled="!canSubmit" @click="handleSubmit">
            <Link2 :size="14" />
            <span>{{ submitting ? '写入关联中...' : '确认建立关联' }}</span>
          </button>
        </div>
      </Motion>
    </div>
  </AnimatePresence>
</template>

<style scoped>
.modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 40;
  background: rgba(3, 6, 16, 0.72);
  backdrop-filter: blur(6px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.modal-card {
  width: 460px;
  max-width: 100%;
  border-radius: 18px;
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  border-color: rgba(251, 191, 36, 0.45);
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.modal-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 16px;
  font-weight: 700;
}

.title-icon {
  color: var(--accent-amber);
}

.close-btn {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.25);
  background: rgba(15, 23, 42, 0.75);
  color: var(--text-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.modal-desc {
  font-size: 12px;
  color: var(--text-secondary);
  line-height: 1.5;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.field-label {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-secondary);
}

.field-input {
  width: 100%;
  padding: 8px 10px;
  border-radius: 10px;
  border: 1px solid rgba(56, 232, 255, 0.24);
  background: rgba(6, 12, 28, 0.9);
  color: var(--text-primary);
  font-size: 12.5px;
  outline: none;
}

.field-input:focus {
  border-color: var(--accent-cyan);
}

.filter-wrap {
  position: relative;
  display: flex;
  align-items: center;
}

.filter-icon {
  position: absolute;
  left: 10px;
  color: var(--text-muted);
}

.field-input.with-icon {
  padding-left: 30px;
}

.target-list {
  max-height: 165px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 4px;
  border-radius: 10px;
  background: rgba(4, 9, 22, 0.75);
  border: 1px solid rgba(148, 163, 184, 0.16);
}

.target-option {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 7px 9px;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-primary);
  cursor: pointer;
  text-align: left;
}

.target-option:hover {
  background: rgba(56, 232, 255, 0.1);
}

.target-option.selected {
  background: rgba(251, 191, 36, 0.16);
  border-color: rgba(251, 191, 36, 0.7);
}

.t-title {
  font-size: 12.5px;
  font-weight: 600;
}

.t-path {
  font-size: 10.5px;
  color: var(--text-muted);
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
}

.confirm-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 16px;
  border-radius: 999px;
  border: 1px solid rgba(251, 191, 36, 0.8);
  background: linear-gradient(135deg, rgba(245, 158, 11, 0.4), rgba(168, 85, 247, 0.35));
  color: #ffffff;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
}

.confirm-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
</style>
