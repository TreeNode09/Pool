<template>
  <div class="shell" :class="{ handoff: handoff, settled: buttonSettled, detecting: chrome.shell.detecting, leaving: chrome.shell.leaving, entering: chrome.shell.entering, snap: snapButton }">
    <div class="panel">
      <header class="top">
        <button
          type="button"
          class="back"
          :class="{ pressed: backPressed }"
          aria-label="返回"
          @pointerdown="onBackPointerDown"
          @pointermove="onBackPointerMove"
          @pointerup="clearBackPress"
          @pointercancel="clearBackPress"
          @pointerleave="clearBackPress"
          @click="onBack"
        >
          <svg viewBox="0 0 30 30" aria-hidden="true">
            <path d="M6 6l18 18M24 6L6 24" />
          </svg>
        </button>
        <p v-if="chrome.title.visible" class="title">调整选框</p>
      </header>

      <div class="stage">
        <div class="frame">
          <img
            v-if="photo"
            v-show="!frozen"
            class="preview contain"
            :src="photo.url"
            alt=""
          />
          <video
            v-else
            v-show="!frozen"
            ref="videoEl"
            class="preview"
            autoplay
            muted
            playsinline
            disablepictureinpicture
          ></video>
          <canvas v-show="frozen && !rotateCovering" ref="stillEl" class="preview still inset"></canvas>
          <div ref="dimEl" class="dim"></div>
          <canvas
            v-show="!rotateCovering"
            ref="overlayEl"
            class="overlay"
            :class="{ editable: chrome.overlay.editable }"
            @pointerdown="onOverlayPointerDown"
            @pointermove="onOverlayPointerMove"
            @pointerup="onOverlayPointerUp"
            @pointercancel="onOverlayPointerUp"
          ></canvas>
          <canvas v-show="rotateCovering" ref="rotatePreviewEl" class="rotate-preview"></canvas>
          <canvas v-show="magnifierVisible" ref="magnifierEl" class="magnifier"></canvas>
          <div v-if="flashKey" :key="flashKey" class="flash"></div>
          <p v-if="errorText" class="notice">{{ errorText }}</p>
        </div>
      </div>

      <aside v-if="debug && timingMarks.length" class="timing">
        <p v-for="mark in timingMarks" :key="`${mark.label}-${mark.elapsed}`">
          {{ mark.label }} {{ mark.elapsed.toFixed(1) }}ms
          <span v-if="mark.step">+{{ mark.step.toFixed(1) }}</span>
        </p>
      </aside>

      <footer class="bottom">
        <IconLabelButton
          v-if="chrome.album.visible"
          class="album"
          label="打开"
          :icon="albumIcon"
          :disabled="!chrome.album.enabled"
          @click="pickAlbum"
        />
        <IconLabelButton
          v-if="chrome.restore.visible"
          class="restore"
          label="重置"
          :icon="refreshIcon"
          :disabled="!chrome.restore.enabled"
          @click="restoreTable"
        />
        <IconLabelButton
          v-if="chrome.rotate.visible"
          class="rotate"
          label="旋转"
          :icon="rotateIcon"
          :disabled="!chrome.rotate.enabled"
          @click="rotateTable"
        />
        <input ref="fileEl" class="file" type="file" accept="image/*" @change="onAlbumFile" />
        <button
          ref="shutterEl"
          type="button"
          class="shutter"
          :class="{ snap: snapButton, invalid: boxInvalid && chrome.overlay.editable, rotating, dragging }"
          :data-mode="shutterMode"
          :aria-label="buttonLabel"
          :disabled="!chrome.shutter.enabled"
          @click="onShutter"
        >
          <div class="shutter-ring" aria-hidden="true"></div>
          <span ref="shutterCoreEl" :key="flashKey" class="shutter-core" :class="{ 'is-pressed': shutterPressed }"></span>
          <svg class="shutter-check" viewBox="0 0 30 30" aria-hidden="true">
            <path d="M8 15h14M16 9l6 6-6 6" />
          </svg>
          <svg class="shutter-retry" viewBox="0 0 30 30" aria-hidden="true">
            <path d="M21.5 18.1a7.2 7.2 0 1 1-0.3-6.9" />
            <path d="M22.2 6.6v5.4h-5.4" />
          </svg>
        </button>
      </footer>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { cameraErrorText, openCamera } from '../camera.js'
import { cancelDetectWork, locateTable, recognize, startDetectWorker } from '../detect/worker-client.js'
import { isBallDetecting, resolveBackAction } from '../capture-nav.js'
import { CHROME_FADE_MS, deriveCaptureChrome } from '../capture-chrome.js'
import {
  clampPoint,
  cornersFromSides,
  fullImageSides,
  isConvexQuad,
  moveCorner,
  rotateSidesCCW,
  settleCorners,
  sidesFromCorners,
} from '../detect/quad-edit.js'
import { fitLongEdge, fittedPhotoRect, PHOTO_INSET } from '../render/photo-layout.js'
import IconLabelButton from '../components/IconLabelButton.vue'
import { usePressDarken } from '../press.js'

const props = defineProps({
  stream: { type: Object, default: null },
  photo: { type: Object, default: null },
  handoff: { type: Boolean, default: false },
  debug: { type: Boolean, default: false },
  resultReady: { type: Boolean, default: true },
})
const emit = defineEmits(['back', 'photo', 'result', 'cancel', 'settled'])

const TARGET_RATIO = 3 / 4
const {
  pressed: backPressed,
  onPointerDown: onBackPointerDown,
  onPointerMove: onBackPointerMove,
  clearPress: clearBackPress,
} = usePressDarken()

const videoEl = ref(null)
const stillEl = ref(null)
const rotatePreviewEl = ref(null)
const dimEl = ref(null)
const overlayEl = ref(null)
const magnifierEl = ref(null)
const shutterEl = ref(null)
const shutterCoreEl = ref(null)
const fileEl = ref(null)
const picking = ref(false)
const ready = ref(false)
const buttonSettled = ref(false)
const snapButton = ref(false)
const errorText = ref('')
const flashKey = ref(0)
const shutterPressed = ref(false)
const frozen = ref(false)
const phase = ref(props.photo ? 'finding' : 'live')
const detectedSides = ref(null)
const timingMarks = ref([])
const boxInvalid = ref(false)
const magnifierVisible = ref(false)
const rotating = ref(false)
const rotateCovering = ref(false)
const dragging = ref(false)
const entering = ref(false)
const EDGE_COLOR = '#fff'
const INVALID_COLOR = '#ff4d4d'
const HANDLE_RADIUS = 28

const chrome = computed(() => deriveCaptureChrome({
  phase: phase.value,
  dragging: dragging.value,
  rotating: rotating.value,
  entering: entering.value,
  boxInvalid: boxInvalid.value,
  handoff: props.handoff,
  ready: ready.value,
  cameraError: !!errorText.value,
  photo: !!props.photo,
  hasTable: !!detectedSides.value?.length,
  picking: picking.value,
}))
const shutterMode = computed(() => {
  if (phase.value === 'finishing' || phase.value === 'collapsing') return phase.value
  if (phase.value === 'working' || phase.value === 'finding') return phase.value === 'working' ? 'working' : 'finding'
  if (phase.value === 'review') return 'confirm'
  if (phase.value === 'failed') return tableSides || props.photo ? 'retry' : 'ready'
  if (!ready.value || errorText.value) return 'unavailable'
  return 'ready'
})
const buttonLabel = computed(() => {
  if (phase.value === 'working' || phase.value === 'finishing' || phase.value === 'collapsing') return '正在识别'
  if (phase.value === 'finding') return '正在检测台面'
  if (phase.value === 'review') return '确认'
  if (phase.value === 'failed') return tableSides || props.photo ? '重试' : '重拍'
  return '拍照'
})
const albumIcon = `${import.meta.env.BASE_URL}icons/album.svg`
const refreshIcon = `${import.meta.env.BASE_URL}icons/refresh.svg`
const rotateIcon = `${import.meta.env.BASE_URL}icons/rotate.svg`

let stream = null
let cameraToken = 0
let alive = true
let overlayFrame = 0
let overlayObserver = null
let shownSides = null
let shotToken = 0
let motionToken = 0
let shotCanvas = null
let tableSides = null
let originalSides = null
let dragCorner = -1
let dragMoved = false
let dragOrigin = null
let presence = 0
let presenceFrom = 0
let presenceTo = 0
let presenceStarted = 0
const pauseReasons = new Set()
const FOCUS_MS = CHROME_FADE_MS
const DIM_AMOUNT = 0.45
const NOTICE_MS = 600
const START_MS = 450
const FIND_MS = 60
const PRESS_MS = 180
const EXPAND_MS = 150
const COLLAPSE_MS = 450
const ROTATE_MS = 350
let noticeTimer = 0
let pressTimer = 0
let snapToken = 0
let finishResultWait = null
let revealTimer = 0
let enteringTimer = 0

watch(() => props.handoff, (handoff, wasHandoff) => {
  if (!wasHandoff || handoff) return
  if (isBallDetecting(phase.value)) {
    cancelDetect(false)
    return
  }
  snapButton.value = true
  buttonSettled.value = false
  releaseSnapAfterPaint()
})

onMounted(() => {
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('pagehide', onPageHide)
  window.addEventListener('pageshow', onPageShow)
  if (document.hidden) pauseReasons.add('hidden')

  if (props.photo) {
    ready.value = pauseReasons.size === 0
    if (ready.value) preparePhoto()
  } else if (pauseReasons.size > 0) {
    stopStream(props.stream)
  } else if (props.stream) {
    bindStream(props.stream, ++cameraToken)
  } else {
    startCamera()
  }

  import('./ResultView.vue')
  const frame = overlayEl.value?.parentElement
  overlayObserver = new ResizeObserver(() => {
    projectTable()
    paintOverlay(performance.now())
  })
  if (frame) overlayObserver.observe(frame)
  overlayFrame = requestAnimationFrame(tickOverlay)
})

onBeforeUnmount(() => {
  alive = false
  document.removeEventListener('visibilitychange', onVisibility)
  window.removeEventListener('pagehide', onPageHide)
  window.removeEventListener('pageshow', onPageShow)
  cancelAnimationFrame(overlayFrame)
  overlayObserver?.disconnect()
  clearNoticeTimer()
  window.clearTimeout(revealTimer)
  revealTimer = 0
  clearEntering()
  clearShutterPress()
  snapToken += 1
  resetCoreMotion()
  cancelDetectWork()
  stopCamera()
})

async function startCamera() {
  const token = ++cameraToken
  errorText.value = ''
  try {
    const next = await openCamera()
    if (!alive || token !== cameraToken || pauseReasons.size > 0) {
      stopStream(next)
      return
    }
    await bindStream(next, token)
  } catch (error) {
    if (!alive || token !== cameraToken) return
    stopCamera()
    ready.value = false
    errorText.value = cameraErrorText(error)
  }
}

async function bindStream(next, token) {
  const video = videoEl.value
  if (!video) {
    stopStream(next)
    return
  }
  stream = next
  video.muted = true
  video.playsInline = true
  video.srcObject = next
  try {
    await video.play()
  } catch (error) {
    if (!alive || token !== cameraToken) return
    stopCamera()
    ready.value = false
    errorText.value = cameraErrorText(error)
    return
  }
  if (!alive || token !== cameraToken || pauseReasons.size > 0) {
    stopCamera()
    return
  }
  ready.value = true
}

function onVisibility() {
  if (document.hidden) pause('hidden')
  else unpause('hidden')
}

function onPageHide() {
  pause('hidden')
}

function onPageShow() {
  if (!document.hidden) unpause('hidden')
}

function pause(reason) {
  const wasRunning = pauseReasons.size === 0
  pauseReasons.add(reason)
  if (!wasRunning) return
  if (phase.value === 'live') errorText.value = ''
  if (props.photo) {
    ready.value = false
    return
  }
  if (phase.value === 'live') stopCamera()
}

function unpause(reason) {
  if (!pauseReasons.delete(reason) || pauseReasons.size > 0) return
  if (!alive) return
  if (props.photo) {
    ready.value = true
    if (phase.value === 'finding' && !tableSides) preparePhoto()
    return
  }
  if (phase.value === 'live') startCamera()
}

function tickOverlay(time) {
  if (!alive) return
  paintOverlay(time)
  overlayFrame = requestAnimationFrame(tickOverlay)
}

function frameSource() {
  const image = props.photo?.image
  if (image?.naturalWidth) return { image, width: image.naturalWidth, height: image.naturalHeight }
  const video = videoEl.value
  return { image: video, width: video?.videoWidth || 0, height: video?.videoHeight || 0 }
}

function photoDrawRect(overlay) {
  return fittedPhotoRect(
    shotCanvas.width,
    shotCanvas.height,
    overlay.width,
    overlay.height,
    PHOTO_INSET,
    overlay.clientWidth || overlay.width,
  )
}

function projectTable() {
  const overlay = overlayEl.value
  if (!overlay || overlay.width < 2 || overlay.height < 2 || !tableSides || !shotCanvas) {
    detectedSides.value = null
    return
  }
  const rect = photoDrawRect(overlay)
  const scaleX = rect.width / shotCanvas.width
  const scaleY = rect.height / shotCanvas.height
  detectedSides.value = tableSides.map((side) => ({
    start: [side.start[0] * scaleX + rect.x, side.start[1] * scaleY + rect.y],
    end: [side.end[0] * scaleX + rect.x, side.end[1] * scaleY + rect.y],
    kind: side.kind,
  }))
}

function nextPaint() {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(resolve)
    })
  })
}

function paintOverlay(time) {
  const canvas = overlayEl.value
  if (!canvas) return
  if (syncOverlaySize(canvas)) projectTable()
  drawSides(canvas, detectedSides.value, time)
}

function syncOverlaySize(canvas) {
  const frame = canvas.parentElement
  if (!frame) return
  const dpr = window.devicePixelRatio || 1
  const width = Math.max(1, Math.round(frame.clientWidth * dpr))
  const height = Math.max(1, Math.round(frame.clientHeight * dpr))
  if (canvas.width === width && canvas.height === height) return false
  canvas.width = width
  canvas.height = height
  return true
}

function drawSides(canvas, sides, time) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  if (sides?.length) shownSides = sides
  seekPresence(sides?.length ? 1 : 0, time)
  setDim(0)
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  if (!shownSides?.length || presence <= 0.001) {
    if (!sides?.length) shownSides = null
    return
  }
  const corners = shownSides.map((side) => side.start)
  const shortSide = Math.min(canvas.width, canvas.height)
  ctx.save()
  ctx.fillStyle = `rgba(0, 0, 0, ${presence * DIM_AMOUNT})`
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  if (corners.length === 4) {
    ctx.globalCompositeOperation = 'destination-out'
    ctx.fillStyle = '#000'
    traceQuad(ctx, corners)
    ctx.fill()
  }
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = presence
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.strokeStyle = boxInvalid.value ? INVALID_COLOR : EDGE_COLOR
  ctx.lineWidth = Math.max(2, shortSide * 0.004)
  for (const side of shownSides) {
    ctx.beginPath()
    ctx.moveTo(side.start[0], side.start[1])
    ctx.lineTo(side.end[0], side.end[1])
    ctx.stroke()
  }
  if (chrome.value.overlay.handlesVisible && dragCorner < 0 && detectedSides.value?.length) {
    drawHandles(ctx, canvas, detectedSides.value)
  }
  ctx.restore()
}

function drawHandles(ctx, canvas, sides) {
  const radius = Math.max(8, Math.min(canvas.width, canvas.height) * 0.014)
  ctx.save()
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)'
  ctx.shadowBlur = Math.max(6, radius * 0.7)
  ctx.shadowOffsetY = Math.max(1, radius * 0.15)
  ctx.fillStyle = EDGE_COLOR
  for (const side of sides) {
    ctx.beginPath()
    ctx.arc(side.start[0], side.start[1], radius, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

function seekPresence(target, time) {
  if (target !== presenceTo) {
    presenceFrom = presence
    presenceTo = target
    presenceStarted = time
  }
  const delta = presenceTo - presenceFrom
  if (delta === 0) {
    presence = presenceTo
    return
  }
  const progress = Math.min(1, Math.max(0, (time - presenceStarted) / FOCUS_MS))
  presence = presenceFrom + delta * easeOutCubic(progress)
}

function setDim(amount) {
  const el = dimEl.value
  if (!el) return
  el.style.opacity = String(Math.min(1, Math.max(0, amount)) * DIM_AMOUNT)
}

function easeOutCubic(amount) {
  return 1 - (1 - amount) ** 3
}

function traceQuad(ctx, corners) {
  ctx.beginPath()
  corners.forEach((point, index) => {
    if (index === 0) ctx.moveTo(point[0], point[1])
    else ctx.lineTo(point[0], point[1])
  })
  ctx.closePath()
}

function overlayPoint(event) {
  const overlay = overlayEl.value
  if (!overlay) return null
  const rect = overlay.getBoundingClientRect()
  if (rect.width < 1 || rect.height < 1) return null
  return {
    x: (event.clientX - rect.left) * (overlay.width / rect.width),
    y: (event.clientY - rect.top) * (overlay.height / rect.height),
    cssX: event.clientX - rect.left,
    cssY: event.clientY - rect.top,
  }
}

function imageFromOverlay(point) {
  const overlay = overlayEl.value
  if (!overlay || !shotCanvas || !point) return null
  const rect = photoDrawRect(overlay)
  return clampPoint([
    (point.x - rect.x) / (rect.width / shotCanvas.width),
    (point.y - rect.y) / (rect.height / shotCanvas.height),
  ], shotCanvas.width, shotCanvas.height)
}

function hitCorner(point) {
  if (!detectedSides.value?.length || !point) return -1
  const overlay = overlayEl.value
  const scale = overlay && overlay.clientWidth > 0 ? overlay.width / overlay.clientWidth : 1
  const limit = HANDLE_RADIUS * scale
  let best = -1
  let bestDistance = limit
  detectedSides.value.forEach((side, index) => {
    const distance = Math.hypot(side.start[0] - point.x, side.start[1] - point.y)
    if (distance <= bestDistance) {
      best = index
      bestDistance = distance
    }
  })
  return best
}

function refreshBoxValidity() {
  boxInvalid.value = !tableSides || !isConvexQuad(cornersFromSides(tableSides))
}

function cloneSides(sides) {
  return sides.map((side) => ({
    start: [side.start[0], side.start[1]],
    end: [side.end[0], side.end[1]],
    kind: side.kind,
  }))
}

function applyCorners(corners) {
  tableSides = sidesFromCorners(corners, tableSides)
  refreshBoxValidity()
  projectTable()
}

function restoreTable() {
  if (!chrome.value.restore.enabled || !originalSides) return
  clearDrag()
  tableSides = cloneSides(originalSides)
  refreshBoxValidity()
  projectTable()
}

function rotateCanvasCCW(source) {
  const canvas = document.createElement('canvas')
  canvas.width = source.height
  canvas.height = source.width
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.translate(0, canvas.height)
  ctx.rotate(-Math.PI / 2)
  ctx.drawImage(source, 0, 0)
  return canvas
}

function cssPhotoRect(imageWidth, imageHeight) {
  const overlay = overlayEl.value
  if (!overlay) return null
  const cssWidth = overlay.clientWidth || overlay.width
  const cssHeight = overlay.clientHeight || overlay.height
  return fittedPhotoRect(imageWidth, imageHeight, cssWidth, cssHeight, PHOTO_INSET, cssWidth)
}

function paintRotatePreview() {
  const preview = rotatePreviewEl.value
  const overlay = overlayEl.value
  const still = stillEl.value
  if (!preview || !overlay || !still || !shotCanvas) return
  preview.width = overlay.width
  preview.height = overlay.height
  const ctx = preview.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, preview.width, preview.height)
  const rect = photoDrawRect(overlay)
  ctx.drawImage(still, rect.x, rect.y, rect.width, rect.height)
  ctx.drawImage(overlay, 0, 0)
}

function clearRotatePreview() {
  const preview = rotatePreviewEl.value
  if (!preview) return
  preview.getAnimations?.().forEach((animation) => animation.cancel())
  preview.style.transform = ''
}

async function playRotateMotion(endScale) {
  const preview = rotatePreviewEl.value
  if (!preview?.animate) return
  const animation = preview.animate([
    { transform: 'rotate(0deg) scale(1)' },
    { transform: `rotate(-90deg) scale(${endScale})` },
  ], {
    duration: ROTATE_MS,
    easing: 'ease-in-out',
    fill: 'forwards',
  })
  await Promise.all([
    animation.finished.catch(() => {}),
    new Promise((resolve) => {
      window.setTimeout(resolve, ROTATE_MS)
    }),
  ])
  animation.cancel()
  preview.style.transform = ''
}

async function rotateTable() {
  if (!chrome.value.rotate.enabled || !shotCanvas || !tableSides) return
  const token = shotToken
  const width = shotCanvas.width
  const height = shotCanvas.height
  const rotated = rotateCanvasCCW(shotCanvas)
  if (!rotated) return
  clearDrag()
  snapButton.value = true
  rotating.value = true
  const from = cssPhotoRect(width, height)
  const to = cssPhotoRect(rotated.width, rotated.height)
  const endScale = from?.height > 0 && to ? to.width / from.height : 1
  await nextTick()
  paintOverlay(performance.now())
  paintRotatePreview()
  rotateCovering.value = true
  await nextTick()
  await playRotateMotion(endScale)
  if (!alive || token !== shotToken) {
    clearRotatePreview()
    rotateCovering.value = false
    rotating.value = false
    releaseSnapAfterPaint()
    return
  }
  shotCanvas = rotated
  tableSides = rotateSidesCCW(tableSides, width)
  if (originalSides) originalSides = rotateSidesCCW(originalSides, width)
  refreshBoxValidity()
  showStill(shotCanvas)
  clearRotatePreview()
  rotateCovering.value = false
  await nextTick()
  projectTable()
  paintOverlay(performance.now())
  rotating.value = false
  releaseSnapAfterPaint()
}

function onOverlayPointerDown(event) {
  if (!chrome.value.overlay.editable || !tableSides) return
  const point = overlayPoint(event)
  const index = hitCorner(point)
  if (index < 0) return
  const imagePoint = imageFromOverlay(point)
  const corner = cornersFromSides(tableSides)[index]
  if (!imagePoint || !corner) return
  dragCorner = index
  dragMoved = false
  dragging.value = true
  dragOrigin = {
    pointer: imagePoint,
    corner: [corner[0], corner[1]],
    cssX: point.cssX,
    cssY: point.cssY,
  }
  overlayEl.value?.setPointerCapture?.(event.pointerId)
}

function onOverlayPointerMove(event) {
  if (dragCorner < 0) return
  updateDrag(overlayPoint(event))
}

function onOverlayPointerUp(event) {
  if (dragCorner < 0) return
  if (dragMoved) {
    updateDrag(overlayPoint(event))
    applyCorners(settleCorners(cornersFromSides(tableSides)))
  }
  clearDrag()
  overlayEl.value?.releasePointerCapture?.(event.pointerId)
}

function clearDrag() {
  dragCorner = -1
  dragMoved = false
  dragOrigin = null
  dragging.value = false
  magnifierVisible.value = false
}

function beginEntering() {
  clearEntering()
  entering.value = true
  enteringTimer = window.setTimeout(() => {
    enteringTimer = 0
    entering.value = false
  }, CHROME_FADE_MS)
}

function clearEntering() {
  if (enteringTimer) {
    window.clearTimeout(enteringTimer)
    enteringTimer = 0
  }
  entering.value = false
}

function updateDrag(point) {
  const imagePoint = imageFromOverlay(point)
  if (!imagePoint || !point || dragCorner < 0 || !tableSides || !dragOrigin) return
  if (!dragMoved) {
    const travel = Math.hypot(point.cssX - dragOrigin.cssX, point.cssY - dragOrigin.cssY)
    if (travel < 3) return
    dragMoved = true
    magnifierVisible.value = true
  }
  const next = clampPoint([
    dragOrigin.corner[0] + (imagePoint[0] - dragOrigin.pointer[0]),
    dragOrigin.corner[1] + (imagePoint[1] - dragOrigin.pointer[1]),
  ], shotCanvas.width, shotCanvas.height)
  tableSides = moveCorner(tableSides, dragCorner, next)
  refreshBoxValidity()
  projectTable()
  paintMagnifier(next, point)
}

function paintMagnifier(imagePoint, overlayPointValue) {
  const canvas = magnifierEl.value
  const frame = overlayEl.value?.parentElement
  if (!canvas || !shotCanvas || !frame || !overlayPointValue) return
  const size = 112
  const zoom = 2.2
  canvas.width = size
  canvas.height = size
  const left = Math.min(frame.clientWidth - size - 8, Math.max(8, overlayPointValue.cssX - size / 2))
  const top = Math.max(8, overlayPointValue.cssY - size - 28)
  canvas.style.left = `${left}px`
  canvas.style.top = `${top}px`
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, size, size)
  ctx.save()
  ctx.beginPath()
  ctx.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2)
  ctx.clip()
  const source = size / zoom
  ctx.drawImage(
    shotCanvas,
    imagePoint[0] - source / 2,
    imagePoint[1] - source / 2,
    source,
    source,
    0,
    0,
    size,
    size,
  )
  drawMagnifierFrame(ctx, imagePoint, size, zoom)
  ctx.restore()
  ctx.beginPath()
  ctx.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2)
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = 3
  ctx.stroke()
}

function drawMagnifierFrame(ctx, imagePoint, size, zoom) {
  if (!tableSides?.length) return
  ctx.strokeStyle = boxInvalid.value ? INVALID_COLOR : EDGE_COLOR
  ctx.lineWidth = 2
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.beginPath()
  tableSides.forEach((side, index) => {
    const startX = size / 2 + (side.start[0] - imagePoint[0]) * zoom
    const startY = size / 2 + (side.start[1] - imagePoint[1]) * zoom
    const endX = size / 2 + (side.end[0] - imagePoint[0]) * zoom
    const endY = size / 2 + (side.end[1] - imagePoint[1]) * zoom
    if (index === 0) ctx.moveTo(startX, startY)
    ctx.lineTo(endX, endY)
  })
  ctx.stroke()
}

function onBack() {
  const action = resolveBackAction({
    phase: phase.value,
    photo: !!props.photo,
    handoff: props.handoff,
  })
  if (action.type === 'cancel-detect') {
    cancelDetect(action.closeResult)
    return
  }
  if (action.type === 'leave') {
    cancelDetectWork()
    emit('back')
    return
  }
  retake()
}

function waitForResultReady(token) {
  if (props.resultReady || token !== shotToken) return Promise.resolve()
  return new Promise((resolve) => {
    const stop = watch(() => props.resultReady, (ready) => {
      if (!ready) return
      stop()
      finishResultWait = null
      resolve()
    })
    finishResultWait = () => {
      stop()
      finishResultWait = null
      resolve()
    }
  })
}

function cancelDetect(closeResult = true) {
  shotToken += 1
  motionToken += 1
  cancelDetectWork()
  snapButton.value = true
  resetCoreMotion()
  clearCoreStyle()
  clearRotatePreview()
  rotateCovering.value = false
  rotating.value = false
  phase.value = 'review'
  buttonSettled.value = false
  errorText.value = ''
  clearEntering()
  clearDrag()
  if (closeResult && props.handoff) emit('cancel')
  window.clearTimeout(revealTimer)
  revealTimer = 0
  finishResultWait?.()
  releaseSnapAfterPaint()
}

function releaseSnapAfterPaint() {
  const token = ++snapToken
  nextTick(() => {
    const shutter = shutterEl.value
    if (shutter) void shutter.offsetWidth
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (token !== snapToken) return
        snapButton.value = false
      })
    })
  })
}

function pickAlbum() {
  if (!chrome.value.album.enabled) return
  fileEl.value?.click()
}

function onAlbumFile(event) {
  const input = event.target
  const file = input.files?.[0]
  input.value = ''
  if (!file || picking.value) return
  picking.value = true
  errorText.value = ''
  const url = URL.createObjectURL(file)
  const image = new Image()
  image.onload = () => {
    picking.value = false
    if (!alive) {
      URL.revokeObjectURL(url)
      return
    }
    if (!image.naturalWidth || !image.naturalHeight) {
      URL.revokeObjectURL(url)
      errorText.value = '无法读取图片'
      return
    }
    emit('photo', { image, url })
  }
  image.onerror = () => {
    picking.value = false
    URL.revokeObjectURL(url)
    if (!alive) return
    errorText.value = '无法读取图片'
  }
  image.src = url
}

function onShutter() {
  if (!chrome.value.shutter.enabled) return
  if (phase.value === 'failed') {
    if (tableSides && shotCanvas) {
      confirmTable()
      return
    }
    if (props.photo) preparePhoto()
    else retake()
    return
  }
  if (phase.value === 'review') {
    confirmTable()
    return
  }
  capture()
}

async function preparePhoto() {
  const source = frameSource()
  if (!props.photo || source.width < 2 || source.height < 2 || !source.image) return
  const size = fitLongEdge(source.width, source.height)
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return
  ctx.drawImage(source.image, 0, 0, size.width, size.height)
  const token = ++shotToken
  shotCanvas = canvas
  tableSides = null
  originalSides = null
  detectedSides.value = null
  boxInvalid.value = false
  frozen.value = true
  phase.value = 'finding'
  errorText.value = ''
  clearNoticeTimer()
  await nextTick()
  showStill(canvas)
  await findTable(token)
}

async function capture() {
  const source = frameSource()
  if (phase.value !== 'live' || !ready.value || source.width < 2 || source.height < 2 || !source.image) return

  const crop = visibleCrop(source.width, source.height)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(crop.sw))
  canvas.height = Math.max(1, Math.round(crop.sh))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx || canvas.width < 2 || canvas.height < 2) return
  ctx.drawImage(source.image, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, canvas.width, canvas.height)
  const token = ++shotToken
  shotCanvas = canvas
  tableSides = null
  originalSides = null
  detectedSides.value = null
  boxInvalid.value = false
  frozen.value = true
  phase.value = 'finding'
  errorText.value = ''
  clearNoticeTimer()
  showStill(canvas)
  flashKey.value += 1
  playShutterPress()
  await findTable(token)
}

function playShutterPress() {
  shutterPressed.value = true
  window.clearTimeout(pressTimer)
  pressTimer = window.setTimeout(() => {
    pressTimer = 0
    shutterPressed.value = false
  }, PRESS_MS)
}

function clearShutterPress() {
  window.clearTimeout(pressTimer)
  pressTimer = 0
  shutterPressed.value = false
}

async function findTable(token) {
  await nextPaint()
  if (!alive || token !== shotToken || !shotCanvas) return
  if (!props.photo) {
    await playCoreMotion([
      { width: '82%', height: '82%', backgroundColor: '#ffffff' },
      { width: '76%', height: '76%', backgroundColor: '#ffffff' },
    ], FIND_MS)
    if (!alive || token !== shotToken || !shotCanvas) return
  }
  try {
    await startDetectWorker()
    if (!alive || token !== shotToken) return
    await waitForOverlay()
    if (!alive || token !== shotToken) return
    const sides = await locateTable(shotCanvas)
    if (!alive || token !== shotToken) return
    tableSides = cloneSides(sides || fullImageSides(shotCanvas.width, shotCanvas.height))
    originalSides = cloneSides(tableSides)
    refreshBoxValidity()
    projectTable()
    resetCoreMotion()
    clearCoreStyle()
    phase.value = 'review'
    beginEntering()
  } catch (error) {
    if (!alive || token !== shotToken || error?.cancelled) return
    console.error(error)
    failShot(token, error instanceof Error ? error.message : '台面检测失败')
  }
}

async function confirmTable() {
  if ((phase.value !== 'review' && phase.value !== 'failed') || !shotCanvas || !tableSides) return
  if (boxInvalid.value) return
  const token = shotToken
  phase.value = 'working'
  buttonSettled.value = false
  errorText.value = ''
  await nextTick()
  if (!alive || token !== shotToken) return
  try {
    timingMarks.value = []
    const pending = recognize(shotCanvas, undefined, tableSides, props.debug ? (marks) => {
      timingMarks.value = marks
    } : undefined)
    pending.catch(() => {})
    await playCoreMotion([
      { width: '82%', height: '82%', backgroundColor: '#ffffff' },
      { width: '28%', height: '28%', backgroundColor: '#ffffff' },
    ], START_MS)
    if (!alive || token !== shotToken) return
    const result = await pending
    if (!alive || token !== shotToken) return
    if (!result.ok) {
      failBallDetect(token, result.message)
      return
    }
    buttonSettled.value = false
    emit('result', { canvas: shotCanvas, result, frame: frameQuad() })
    await waitForResultReady(token)
    if (!alive || token !== shotToken) return
    await nextPaint()
    if (!alive || token !== shotToken) return
    holdCoreStyle({
      width: '112%',
      height: '112%',
      transform: 'scale(0.25)',
      backgroundColor: '#ffffff',
    })
    phase.value = 'finishing'
    await nextTick()
    if (!alive || token !== shotToken) return
    window.clearTimeout(revealTimer)
    revealTimer = window.setTimeout(() => {
      revealTimer = 0
      if (!alive || token !== shotToken) return
      emit('settled')
    }, EXPAND_MS)
    await Promise.all([
      playCoreMotion([
        { transform: 'scale(0.25)' },
        { transform: 'scale(1)' },
      ], EXPAND_MS, 'ease-in-out'),
      playCoreMotion([
        { backgroundColor: '#ffffff' },
        { backgroundColor: '#54C527' },
      ], EXPAND_MS, 'ease-in-out', false),
    ])
    if (!alive || token !== shotToken) return
    holdCoreStyle({ transform: 'scale(1)', backgroundColor: '#54C527' })
    phase.value = 'collapsing'
    await nextTick()
    if (!alive || token !== shotToken) return
    await playCoreMotion([
      { transform: 'scale(1)', backgroundColor: '#54C527' },
      { transform: 'scale(0)', backgroundColor: '#54C527' },
    ], COLLAPSE_MS, 'ease-in')
    if (!alive || token !== shotToken) return
    buttonSettled.value = true
    phase.value = 'review'
    resetCoreMotion()
    clearCoreStyle()
    emit('settled')
  } catch (error) {
    if (!alive || token !== shotToken || error?.cancelled) return
    console.error(error)
    failBallDetect(token, '识别失败')
  }
}

function playCoreMotion(frames, duration, easing = 'ease-in-out', reset = true) {
  const core = shutterCoreEl.value
  if (!core) return Promise.resolve()
  if (reset) resetCoreMotion()
  const animation = core.animate(frames, {
    duration,
    easing,
    fill: 'forwards',
  })
  const token = motionToken
  return Promise.all([
    animation.finished.catch(() => {}),
    new Promise((resolve) => {
      window.setTimeout(resolve, duration)
    }),
  ]).then(() => {
    if (token !== motionToken) return
  })
}

function resetCoreMotion() {
  shutterCoreEl.value?.getAnimations?.().forEach((animation) => animation.cancel())
}

function clearCoreStyle() {
  const core = shutterCoreEl.value
  if (!core) return
  core.style.width = ''
  core.style.height = ''
  core.style.backgroundColor = ''
  core.style.transform = ''
}

function holdCoreStyle(style) {
  const core = shutterCoreEl.value
  if (!core) return
  Object.assign(core.style, style)
  resetCoreMotion()
}

function failShot(token, message) {
  resetCoreMotion()
  clearCoreStyle()
  phase.value = 'failed'
  errorText.value = message
  clearNoticeTimer()
  noticeTimer = window.setTimeout(() => {
    noticeTimer = 0
    if (!alive || token !== shotToken) return
    errorText.value = ''
    if (!props.photo) retake()
  }, NOTICE_MS)
}

function failBallDetect(token, message) {
  resetCoreMotion()
  clearCoreStyle()
  phase.value = 'failed'
  errorText.value = message
  clearNoticeTimer()
  noticeTimer = window.setTimeout(() => {
    noticeTimer = 0
    if (!alive || token !== shotToken) return
    errorText.value = ''
  }, NOTICE_MS)
}

function clearNoticeTimer() {
  if (!noticeTimer) return
  window.clearTimeout(noticeTimer)
  noticeTimer = 0
}

async function waitForOverlay() {
  for (let step = 0; step < 30; step++) {
    const overlay = overlayEl.value
    if (overlay && overlay.clientWidth > 1 && overlay.clientHeight > 1) {
      syncOverlaySize(overlay)
      return
    }
    await nextPaint()
  }
}

function frameQuad() {
  const overlay = overlayEl.value
  if (!overlay || !shownSides?.length) return null
  const scale = overlay.clientWidth > 0 ? overlay.width / overlay.clientWidth : 1
  return shownSides.map((side) => ({
    start: [side.start[0] / scale, side.start[1] / scale],
    end: [side.end[0] / scale, side.end[1] / scale],
  }))
}

function showStill(source) {
  const still = stillEl.value
  if (!still) return
  still.width = source.width
  still.height = source.height
  still.getContext('2d')?.drawImage(source, 0, 0)
}

function retake() {
  shotToken += 1
  cancelDetectWork()
  shotCanvas = null
  tableSides = null
  originalSides = null
  rotating.value = false
  rotateCovering.value = false
  clearRotatePreview()
  frozen.value = false
  phase.value = 'live'
  errorText.value = ''
  detectedSides.value = null
  shownSides = null
  boxInvalid.value = false
  clearEntering()
  clearDrag()
  clearNoticeTimer()
  clearShutterPress()
  resetCoreMotion()
  clearCoreStyle()
}

function visibleCrop(videoWidth, videoHeight) {
  const videoRatio = videoWidth / videoHeight
  if (videoRatio > TARGET_RATIO) {
    const sh = videoHeight
    const sw = sh * TARGET_RATIO
    return { sx: (videoWidth - sw) / 2, sy: 0, sw, sh }
  }
  const sw = videoWidth
  const sh = sw / TARGET_RATIO
  return { sx: 0, sy: (videoHeight - sh) / 2, sw, sh }
}

function stopCamera() {
  cameraToken += 1
  ready.value = false
  stopStream(stream)
  stream = null
  const video = videoEl.value
  if (video) video.srcObject = null
}

function stopStream(target) {
  target?.getTracks().forEach((track) => track.stop())
}
</script>

<style scoped>
.shell.handoff {
  background: transparent;
}

.shell.handoff .back,
.shell.handoff .stage {
  visibility: hidden;
}

.shell.handoff.settled .bottom {
  visibility: hidden;
}

.timing {
  position: fixed;
  top: 3.2rem;
  right: 0.6rem;
  z-index: 4;
  max-width: 11rem;
  padding: 0.45rem 0.55rem;
  border-radius: 0.4rem;
  background: rgb(0 0 0 / 72%);
  color: #fff;
  font: 11px/1.35 ui-monospace, monospace;
  pointer-events: none;
}

.timing p {
  margin: 0;
}

.timing span {
  color: #9f9;
}

.shell {
  box-sizing: border-box;
  height: 100dvh;
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto minmax(0, 1.2fr);
  justify-items: center;
  background: var(--black);
  color: var(--white);
  overflow: hidden;
  font-family: system-ui, sans-serif;
}

.panel {
  grid-row: 2;
  box-sizing: border-box;
  width: min(100dvw, calc(100dvh * 9 / 16));
  aspect-ratio: 9 / 16;
  max-height: 100dvh;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.top {
  position: relative;
  flex: none;
  display: flex;
  align-items: center;
  height: 2.75rem;
  padding: 0 0.5rem;
}

.title {
  position: absolute;
  left: 50%;
  margin: 0;
  transform: translateX(-50%);
  font-size: 1rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  pointer-events: none;
  transition: opacity 300ms ease;
}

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

.stage {
  flex: 1;
  min-height: 0;
  display: grid;
  place-items: center;
  container-type: size;
}

.frame {
  --photo-inset: 18px;
  position: relative;
  width: min(100cqw, calc(100cqh * 3 / 4));
  aspect-ratio: 3 / 4;
  overflow: hidden;
  background: var(--black);
}

.rotate-preview {
  position: absolute;
  inset: 0;
  z-index: 2;
  display: block;
  width: 100%;
  height: 100%;
  transform-origin: center center;
  pointer-events: none;
}

.preview,
.overlay {
  display: block;
  width: 100%;
  height: 100%;
}

.preview {
  object-fit: cover;
  background: var(--black);
}

.preview.contain {
  object-fit: contain;
}

.still {
  position: absolute;
  inset: 0;
}

.still.inset {
  inset: var(--photo-inset);
  width: calc(100% - 2 * var(--photo-inset));
  height: calc(100% - 2 * var(--photo-inset));
  object-fit: contain;
}

.dim {
  position: absolute;
  inset: 0;
  background: var(--black);
  opacity: 0;
  pointer-events: none;
}

.overlay {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.overlay.editable {
  pointer-events: auto;
  touch-action: none;
}

.magnifier {
  position: absolute;
  z-index: 3;
  width: 112px;
  height: 112px;
  pointer-events: none;
}

.flash {
  position: absolute;
  inset: 0;
  background: var(--white);
  pointer-events: none;
  animation: shutter-flash 180ms ease-out forwards;
}

.notice {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0;
  padding: 1rem;
  text-align: center;
  font-size: 0.95rem;
  font-weight: 600;
  line-height: 1.5;
  text-shadow: 0 1px 8px #000;
}

.bottom {
  position: relative;
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 5.25rem;
  padding: 0.35rem 0 0.6rem;
}

.album,
.restore {
  position: absolute;
  left: 20%;
  transform: translateX(-50%);
}

.rotate {
  position: absolute;
  left: 80%;
  transform: translateX(-50%);
}

.shell.detecting .restore,
.shell.detecting .rotate {
  transition: opacity 300ms ease;
}

.shell.detecting .title {
  opacity: 0;
}

.shell.entering .title,
.shell.entering .restore,
.shell.entering .rotate,
.shell.entering .shutter-check {
  animation: chrome-enter 300ms ease forwards;
}

.shell.entering .restore:disabled,
.shell.entering .rotate:disabled {
  opacity: 1;
}

.shell.entering .shutter-check {
  transition: none;
}

.shell.leaving .title,
.shell.leaving .restore,
.shell.leaving .rotate {
  opacity: 0;
  transition: opacity 300ms ease-in;
}

.shell.snap .title,
.shell.snap .restore,
.shell.snap .rotate {
  transition: none;
}

.file {
  display: none;
}

.shell.handoff .album,
.shell.handoff .file {
  visibility: hidden;
}

.shell.handoff.settled .title,
.shell.handoff.settled .restore,
.shell.handoff.settled .rotate {
  visibility: hidden;
}

.shutter {
  position: relative;
  width: clamp(4rem, 18vw, 5.25rem);
  height: clamp(4rem, 18vw, 5.25rem);
  min-width: 44px;
  min-height: 44px;
  display: grid;
  place-items: center;
  box-sizing: border-box;
  border: 0;
  border-radius: 50%;
  padding: 0;
  background: transparent;
  cursor: default;
  -webkit-tap-highlight-color: transparent;
}

.shutter[data-mode='ready'],
.shutter[data-mode='confirm'],
.shutter[data-mode='retry'] {
  cursor: pointer;
}

.shutter.snap,
.shutter.snap .shutter-ring,
.shutter.snap .shutter-core,
.shutter.snap .shutter-check,
.shutter.snap .shutter-retry {
  transition: none !important;
  animation: none !important;
}

.shutter-ring {
  position: absolute;
  inset: 0;
  box-sizing: border-box;
  border-radius: 50%;
  border: 4px solid var(--main);
  pointer-events: none;
  transition: border-color 180ms ease-in-out;
}

.shutter[data-mode='unavailable'] .shutter-ring,
.shutter.invalid .shutter-ring,
.shutter.rotating .shutter-ring,
.shutter.dragging .shutter-ring {
  border-color: rgb(84 197 39 / 40%);
  transition: none;
}

.shutter[data-mode='working'] .shutter-ring {
  animation: shutter-breathe 1.2s ease-in-out infinite;
  will-change: opacity;
}

.shutter[data-mode='finishing'] .shutter-ring {
  animation: none;
  opacity: 1;
}

.shutter[data-mode='collapsing'] .shutter-ring {
  animation: none;
  opacity: 0;
}

.shutter[data-mode='working']:disabled,
.shutter[data-mode='finding']:disabled,
.shutter[data-mode='finishing']:disabled,
.shutter[data-mode='collapsing']:disabled {
  opacity: 1;
}

.shutter-core {
  position: relative;
  width: 82%;
  height: 82%;
  border-radius: 50%;
  background: var(--white);
  transform-origin: center;
  transition: background-color 180ms ease-in-out, width 180ms ease-in-out, height 180ms ease-in-out;
}

.shutter[data-mode='working'] .shutter-core {
  background: var(--white);
  transition: none;
  animation: none;
}

.shutter[data-mode='finding'] .shutter-core {
  background: var(--white);
  transition: none;
  animation: none;
}

.shutter[data-mode='finishing'] .shutter-core,
.shutter[data-mode='collapsing'] .shutter-core {
  width: 112%;
  height: 112%;
  transition: none;
  animation: none;
  will-change: transform;
}

.shutter[data-mode='finishing'] .shutter-core {
  background: var(--white);
  transform: scale(0.25);
}

.shutter[data-mode='collapsing'] .shutter-core {
  background: var(--main);
  transform: scale(1);
}

.shutter[data-mode='unavailable'] .shutter-core,
.shutter.invalid .shutter-core,
.shutter.rotating .shutter-core,
.shutter.dragging .shutter-core {
  background: var(--white-disabled);
}

.shutter[data-mode='confirm'] .shutter-core,
.shutter[data-mode='retry'] .shutter-core {
  background: var(--white);
}

.shutter[data-mode='confirm'] .shutter-ring,
.shutter[data-mode='confirm'] .shutter-core,
.shutter[data-mode='retry'] .shutter-ring {
  transition: none;
}

.shutter.invalid[data-mode='confirm'] .shutter-core,
.shutter.rotating[data-mode='confirm'] .shutter-core,
.shutter.rotating[data-mode='retry'] .shutter-core,
.shutter.dragging[data-mode='confirm'] .shutter-core,
.shutter.dragging[data-mode='retry'] .shutter-core {
  background: var(--white-disabled);
}

.shutter[data-mode='retry'] .shutter-core {
  transition: none;
}

.shutter-check,
.shutter-retry {
  position: absolute;
  width: 54%;
  height: 54%;
  opacity: 0;
  pointer-events: none;
  transition: opacity 180ms ease-in-out;
}

.shutter[data-mode='confirm'] .shutter-check,
.shutter[data-mode='retry'] .shutter-retry {
  opacity: 1;
}

.shutter[data-mode='working'] .shutter-check,
.shutter[data-mode='finishing'] .shutter-check,
.shutter[data-mode='collapsing'] .shutter-check,
.shutter[data-mode='working'] .shutter-retry,
.shutter[data-mode='finishing'] .shutter-retry,
.shutter[data-mode='collapsing'] .shutter-retry {
  opacity: 0;
}

.shutter-check path,
.shutter-retry path {
  fill: none;
  stroke: var(--black);
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.shutter-core.is-pressed {
  animation: shutter-core-press 180ms ease-in-out;
}

.shutter:disabled {
  cursor: default;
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

@keyframes shutter-flash {
  from {
    opacity: 0.9;
  }
  to {
    opacity: 0;
  }
}

@keyframes chrome-enter {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes shutter-core-press {
  0% {
    width: 82%;
    height: 82%;
  }
  15% {
    width: 78%;
    height: 78%;
  }
  100% {
    width: 82%;
    height: 82%;
  }
}

</style>
