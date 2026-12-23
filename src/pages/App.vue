<template>
  <HomeView v-if="page === 'home'" v-model:debug="debug" @start="openCapture" @photo="openPhoto" />
  <CaptureView
    v-if="page === 'capture' || page === 'result'"
    :class="{ 'capture-front': page === 'result' }"
    :stream="captureStream"
    :photo="photo"
    :handoff="page === 'result'"
    :debug="debug"
    @back="closeCapture"
    @result="openResult"
    @cancel="cancelResult"
  />
  <ResultView v-if="page === 'result'" class="result-layer" :shot="shot" @back="backToCapture" />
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
const photo = shallowRef(null)
const shot = shallowRef(null)

function releasePhoto() {
  const url = photo.value?.url
  if (url) URL.revokeObjectURL(url)
  photo.value = null
}

function openCapture(stream) {
  releasePhoto()
  captureStream.value = stream
  page.value = 'capture'
}

function openPhoto(next) {
  releasePhoto()
  captureStream.value = null
  photo.value = next
  page.value = 'capture'
}

function closeCapture() {
  page.value = 'home'
  captureStream.value = null
  shot.value = null
  releasePhoto()
}

function openResult(payload) {
  shot.value = payload
  page.value = 'result'
}

function backToCapture() {
  shot.value = null
  page.value = 'capture'
}

function cancelResult() {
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

.result-layer {
  position: fixed;
  inset: 0;
  z-index: 1;
}

.capture-front {
  position: fixed;
  inset: 0;
  z-index: 2;
  pointer-events: none;
}

.landscape {
  display: none;
}

@media (orientation: landscape) and (pointer: coarse) {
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
