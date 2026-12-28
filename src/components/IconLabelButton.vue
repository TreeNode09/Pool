<template>
  <button
    type="button"
    class="icon-label"
    :class="{ pressed }"
    :aria-label="label"
    :disabled="disabled"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="clearPress"
    @pointercancel="clearPress"
    @pointerleave="clearPress"
  >
    <img :src="icon" alt="" />
    <span>{{ label }}</span>
  </button>
</template>

<script setup>
import { usePressDarken } from '../press.js'

const props = defineProps({
  icon: { type: String, required: true },
  label: { type: String, required: true },
  disabled: { type: Boolean, default: false },
})

const { pressed, onPointerDown, onPointerMove, clearPress } = usePressDarken(() => props.disabled)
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

.icon-label img {
  width: 1.5rem;
  height: 1.5rem;
  display: block;
}

.icon-label span {
  font-size: 0.8rem;
  line-height: 1;
  letter-spacing: 0.04em;
}

.icon-label:disabled {
  cursor: default;
  opacity: 0.45;
}

.icon-label.pressed:not(:disabled) {
  opacity: 0.7;
}
</style>
