<template>
  <button
    type="button"
    class="icon-label"
    :class="{ pressed, accent }"
    :data-look="control.look"
    :data-motion="control.motion"
    :aria-label="label"
    :disabled="!control.enabled"
    v-on="handlers"
  >
    <span class="icon" aria-hidden="true" v-html="icon"></span>
    <span class="label">{{ label }}</span>
  </button>
</template>

<script setup>
import { usePressDarken } from '../press.js'

// icon 是打包进代码的 SVG 文本，control 来自 flow/view.js。
const props = defineProps({
  icon: { type: String, required: true },
  label: { type: String, required: true },
  control: { type: Object, required: true },
  accent: { type: Boolean, default: false },
})

const { pressed, handlers } = usePressDarken(() => !props.control.enabled)
</script>

<style scoped>
.icon-label {
  min-width: 2.75rem;
  min-height: 2.75rem;
  display: grid;
  place-items: center;
  gap: 0.25rem;
  box-sizing: border-box;
  border: 0;
  padding: 0;
  background: transparent;
  color: var(--white);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.icon,
.icon :deep(svg) {
  width: 1.5rem;
  height: 1.5rem;
  display: block;
}

.label {
  font-size: 0.8rem;
  line-height: 1;
  letter-spacing: 0.04em;
}

.icon-label:disabled {
  cursor: default;
}

.icon-label[data-look='dim'] {
  opacity: 0.45;
}

.icon-label[data-look='gone'] {
  opacity: 0;
}

.icon-label.pressed:not(:disabled) {
  opacity: 0.7;
}

.icon-label.accent,
.icon-label.accent :deep([stroke]),
.icon-label.accent :deep(svg *) {
  color: var(--main);
  stroke: var(--main) !important;
}
</style>
