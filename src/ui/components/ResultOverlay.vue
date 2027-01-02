<template>
  <div v-if="visible" class="result-overlay" :class="{ shaded }">
    <div class="result-top"><slot name="top" /></div>
    <div class="result-bottom"><slot name="bottom" /></div>
  </div>
</template>

<script setup>
// 三维画布上方的控件层。上下黑色渐变先预留，以后加标题和按钮时打开 shaded。
defineProps({
  visible: { type: Boolean, default: false },
  shaded: { type: Boolean, default: false },
})
</script>

<style scoped>
.result-overlay {
  position: absolute;
  inset: 0;
  z-index: 3;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  box-sizing: border-box;
  padding-bottom: var(--panel-bottom-gap, 0px);
  pointer-events: none;
}

.result-top,
.result-bottom {
  min-height: 6rem;
}

.result-bottom {
  display: flex;
  align-items: flex-end;
}

.result-top :slotted(*),
.result-bottom :slotted(*) {
  pointer-events: auto;
}

.shaded .result-top {
  background: linear-gradient(to bottom, rgb(0 0 0 / 70%), transparent);
}

.shaded .result-bottom {
  background: linear-gradient(to top, rgb(0 0 0 / 70%), transparent);
}
</style>
