<template>
  <button
    type="button"
    class="shutter"
    :data-mode="control.mode"
    :data-look="control.look"
    :aria-label="control.label"
    :disabled="!control.enabled"
  >
    <span class="shutter-ring" aria-hidden="true"></span>
    <span ref="coreEl" class="shutter-core" aria-hidden="true">
      <span ref="tintEl" class="shutter-tint"></span>
    </span>
    <svg
      class="shutter-icon shutter-arrow"
      :class="{ shown: shows('arrow') }"
      :data-motion="shows('arrow') ? control.motion : 'none'"
      viewBox="0 0 30 30"
      aria-hidden="true"
    >
      <path d="M8 15h14M16 9l6 6-6 6" />
    </svg>
    <svg
      class="shutter-icon shutter-retry"
      :class="{ shown: shows('retry') }"
      :data-motion="shows('retry') ? control.motion : 'none'"
      viewBox="0 0 30 30"
      aria-hidden="true"
    >
      <path d="M21.5 18.1a7.2 7.2 0 1 1-0.3-6.9" />
      <path d="M22.2 6.6v5.4h-5.4" />
    </svg>
  </button>
</template>

<script setup>
import { ref } from 'vue'
import { MOTION } from '../motion.js'

const props = defineProps({
  control: { type: Object, required: true },
})

// 内圈固定为外圈的 112%，所有大小变化都用 transform 缩放。
const FULL = 82 / 112
const DOT = 0.25
const scale = (value) => ({ transform: `scale(${value})` })

const coreEl = ref(null)
const tintEl = ref(null)

function shows(icon) {
  return props.control.icon === icon && !props.control.iconHidden
}

defineExpose({
  async press(task) {
    const animation = await task.animate(coreEl.value, [
      scale(FULL),
      { ...scale(FULL * 0.92), offset: 0.3 },
      scale(FULL),
    ], MOTION.press)
    animation?.cancel()
  },
  shrink(task) {
    return task.animate(coreEl.value, [scale(FULL), scale(DOT)], MOTION.shrink)
  },
  expand(task) {
    return Promise.all([
      task.animate(coreEl.value, [scale(DOT), scale(1)], MOTION.expand),
      task.animate(tintEl.value, [{ opacity: 0 }, { opacity: 1 }], MOTION.expand),
    ])
  },
  collapse(task) {
    return task.animate(coreEl.value, [scale(1), scale(0)], MOTION.collapse, 'ease-in')
  },
})
</script>

<style scoped>
.shutter {
  position: relative;
  width: var(--shutter-size);
  height: var(--shutter-size);
  min-width: 44px;
  min-height: 44px;
  display: grid;
  place-items: center;
  box-sizing: border-box;
  border: 0;
  border-radius: 50%;
  padding: 0;
  background: transparent;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.shutter:disabled {
  cursor: default;
}

.shutter-ring {
  position: absolute;
  inset: 0;
  box-sizing: border-box;
  border-radius: 50%;
  border: 4px solid var(--main);
  pointer-events: none;
}

.shutter-core {
  position: absolute;
  inset: -6%;
  border-radius: 50%;
  background: var(--white);
  transform: scale(0.732143);
  pointer-events: none;
}

.shutter-tint {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: var(--main);
  opacity: 0;
}

.shutter[data-look='dim'] .shutter-ring {
  border-color: rgb(84 197 39 / 40%);
}

.shutter[data-look='dim'] .shutter-core {
  background: var(--white-disabled);
}

.shutter[data-mode='detecting'] .shutter-ring {
  animation: shutter-breathe var(--motion-breathe) ease-in-out infinite;
  will-change: opacity;
}

.shutter[data-mode='detecting'] .shutter-core {
  transform: scale(0.25);
}

.shutter[data-mode='expanding'] .shutter-core {
  transform: scale(1);
  will-change: transform;
}

.shutter[data-mode='collapsing'] .shutter-core {
  transform: scale(0);
  will-change: transform;
}

.shutter[data-mode='expanding'] .shutter-tint,
.shutter[data-mode='collapsing'] .shutter-tint {
  opacity: 1;
}

.shutter[data-mode='collapsing'] .shutter-ring {
  opacity: 0;
}

.shutter-icon {
  position: absolute;
  width: 54%;
  height: 54%;
  opacity: 0;
  pointer-events: none;
}

.shutter-icon.shown {
  opacity: 1;
}

.shutter-icon path {
  fill: none;
  stroke: var(--black);
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

@keyframes shutter-breathe {
  0%,
  100% {
    opacity: 0.28;
  }
  50% {
    opacity: 1;
  }
}
</style>
