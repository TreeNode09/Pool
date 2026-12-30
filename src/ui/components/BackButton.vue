<template>
  <button type="button" class="back" :class="{ pressed }" aria-label="返回" v-on="handlers">
    <svg viewBox="0 0 30 30" aria-hidden="true">
      <path d="M6 6l18 18M24 6L6 24" />
    </svg>
  </button>
</template>

<script setup>
import { usePressDarken } from '../press.js'

const { pressed, handlers } = usePressDarken()
</script>

<style scoped>
.back {
  width: 2.75rem;
  height: 2.75rem;
  display: grid;
  place-items: center;
  border: 0;
  padding: 0;
  background: transparent;
  color: var(--white);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.back.pressed {
  opacity: 0.7;
}

.back svg {
  width: 1.5rem;
  height: 1.5rem;
}

.back path {
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
}
</style>
