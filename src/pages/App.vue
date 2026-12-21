<template>
  <HomeView v-if="page === 'home'" @start="openCapture" @photo="openPhoto" />
  <CaptureView
    v-if="page === 'capture' || holdingCapture"
    :stream="captureStream"
    :photo="photo"
    @back="closeCapture"
    @result="openResult"
  />
  <ResultView v-if="page === 'result'" class="result-layer" :shot="shot" @back="backToCapture" @ready="releaseCapture" />
  <div class="landscape">请竖屏使用</div>
</template>

<script setup>
import { defineAsyncComponent, ref, shallowRef } from 'vue'
import HomeView from './HomeView.vue'
import CaptureView from './CaptureView.vue'

const ResultView = defineAsyncComponent(() => import('./ResultView.vue'))

const page = ref('home')
const captureStream = shallowRef(null)
const photo = shallowRef(null)
const shot = shallowRef(null)
const holdingCapture = ref(false)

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
  holdingCapture.value = false
  captureStream.value = null
  releasePhoto()
}

function openResult(payload) {
  shot.value = payload
  holdingCapture.value = true
  page.value = 'result'
}

function releaseCapture() {
  holdingCapture.value = false
  captureStream.value = null
}

function backToCapture() {
  shot.value = null
  holdingCapture.value = false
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
