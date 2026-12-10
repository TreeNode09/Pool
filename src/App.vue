<template>
  <HomeView v-if="page === 'home'" v-model:debug="debug" @start="openCapture" />
  <CaptureView v-else-if="page === 'capture'" :stream="captureStream" :debug="debug" @back="closeCapture" @result="openResult" />
  <ResultView v-else :shot="shot" @back="backToCapture" />
  <div class="landscape">请竖屏使用</div>
</template>

<script setup>
import { defineAsyncComponent, ref, shallowRef } from 'vue'
import HomeView from './HomeView.vue'
import CaptureView from './CaptureView.vue'

const ResultView = defineAsyncComponent(() => import('./ResultView.vue'))

const page = ref('home')
const debug = ref(false)
const captureStream = shallowRef(null)
const shot = shallowRef(null)

function openCapture(stream) {
  captureStream.value = stream
  page.value = 'capture'
}

function closeCapture() {
  page.value = 'home'
  captureStream.value = null
}

function openResult(payload) {
  shot.value = payload
  captureStream.value = null
  page.value = 'result'
}

function backToCapture() {
  shot.value = null
  page.value = 'capture'
}
</script>

<style>
:root {
  --main: #54C527;
  --white: #fff;
  --white-disabled: #fff6;
  --black: #000;
}
</style>

<style>
html,
body,
#app {
  margin: 0;
  height: 100%;
  background: #000;
}

html {
  color-scheme: dark;
}

body {
  overflow: hidden;
}

.landscape {
  display: none;
}

@media (orientation: landscape) {
  .landscape {
    position: fixed;
    inset: 0;
    z-index: 2;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--black);
    color: var(--white);
    font-family: system-ui, sans-serif;
    font-size: 1.05rem;
    font-weight: 650;
    line-height: 1.4;
  }
}
</style>
