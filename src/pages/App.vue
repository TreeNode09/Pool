<template>
  <HomeView v-if="page === 'home'" v-model:debug="debug" @start="openCapture" />
  <CaptureView
    v-if="page === 'capture' || page === 'result'"
    :key="photo?.url || 'live'"
    :class="{ 'capture-front': page === 'result' }"
    :stream="captureStream"
    :photo="photo"
    :handoff="page === 'result'"
    :debug="debug"
    :result-ready="resultReady"
    @back="closeCapture"
    @photo="openPhoto"
    @result="openResult"
    @cancel="cancelResult"
    @settled="revealResult"
  />
  <ResultView
    v-if="page === 'result'"
    class="result-layer"
    :shot="shot"
    :reveal="resultReveal"
    @back="backToCapture"
    @ready="markResultReady"
  />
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
const resultReady = ref(false)
const resultReveal = ref(false)

function releasePhoto() {
  const url = photo.value?.url
  if (url) URL.revokeObjectURL(url)
  photo.value = null
}

function releaseStream() {
  captureStream.value?.getTracks().forEach((track) => track.stop())
  captureStream.value = null
}

function openCapture() {
  releasePhoto()
  releaseStream()
  page.value = 'capture'
}

function openPhoto(next) {
  releasePhoto()
  releaseStream()
  photo.value = next
  page.value = 'capture'
}

function closeCapture() {
  shot.value = null
  if (photo.value) {
    releasePhoto()
    releaseStream()
    page.value = 'capture'
    return
  }
  page.value = 'home'
  releaseStream()
  releasePhoto()
}

function openResult(payload) {
  resultReady.value = false
  resultReveal.value = false
  shot.value = payload
  page.value = 'result'
}

function markResultReady() {
  resultReady.value = true
}

function revealResult() {
  resultReveal.value = true
}

function backToCapture() {
  shot.value = null
  resultReady.value = false
  resultReveal.value = false
  page.value = 'capture'
}

function cancelResult() {
  shot.value = null
  resultReady.value = false
  resultReveal.value = false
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

</style>
