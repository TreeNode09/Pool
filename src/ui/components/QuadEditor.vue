<template>
  <canvas
    v-show="control.visible"
    ref="canvasEl"
    class="quad"
    :class="{ editable: control.editable }"
    :data-motion="control.motion"
    @pointerdown="onDown"
    @pointermove="onMove"
    @pointerup="onUp"
    @pointercancel="onUp"
  ></canvas>
  <Magnifier :photo="photo" :corners="corners" :focus="control.magnifier ? focus : null" :color="color" />
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { PHOTO_INSET, photoRect } from '../layout.js'
import { clampPoint, moveCorner, settleCorners } from '../quad.js'
import Magnifier from './Magnifier.vue'

const props = defineProps({
  photo: { type: Object, default: null },
  corners: { type: Array, default: null },
  control: { type: Object, required: true },
})
const emit = defineEmits(['start', 'change', 'end'])

const HIT_RADIUS = 28
const DRAG_THRESHOLD = 3
const DIM = 'rgba(0, 0, 0, 0.45)'

const canvasEl = ref(null)
const focus = shallowRef(null)
const color = computed(() => (props.control.invalid ? '#ff4d4d' : '#fff'))
let drag = null
let observer = null

watch(
  () => [props.photo, props.corners, props.control.visible, props.control.handles, color.value],
  paint,
  { flush: 'post' },
)
watch(() => props.control.magnifier, (active) => {
  if (!active) clearDrag()
})

onMounted(() => {
  observer = new ResizeObserver(paint)
  observer.observe(canvasEl.value.parentElement)
  paint()
})

onBeforeUnmount(() => observer?.disconnect())

function measure() {
  const frame = canvasEl.value.parentElement
  const width = frame.clientWidth
  const height = frame.clientHeight
  const ratio = window.devicePixelRatio || 1
  const rect = photoRect(props.photo.width, props.photo.height, width, height, PHOTO_INSET)
  return { width, height, ratio, rect, sx: rect.width / props.photo.width, sy: rect.height / props.photo.height }
}

function toView(view, [x, y]) {
  return [view.rect.x + x * view.sx, view.rect.y + y * view.sy]
}

function toImage(view, [x, y]) {
  return clampPoint([(x - view.rect.x) / view.sx, (y - view.rect.y) / view.sy], props.photo.width, props.photo.height)
}

function trace(ctx, points) {
  ctx.beginPath()
  points.forEach(([x, y], index) => (index === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)))
  ctx.closePath()
}

// 只在内容或尺寸变化时重绘。
function paint() {
  const canvas = canvasEl.value
  if (!canvas || !props.control.visible || !props.photo || !props.corners) return
  const view = measure()
  const width = Math.max(1, Math.round(view.width * view.ratio))
  const height = Math.max(1, Math.round(view.height * view.ratio))
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const points = props.corners.map((point) => toView(view, point).map((value) => value * view.ratio))
  const shortSide = Math.min(width, height)
  ctx.clearRect(0, 0, width, height)
  ctx.save()
  ctx.fillStyle = DIM
  ctx.fillRect(0, 0, width, height)
  ctx.globalCompositeOperation = 'destination-out'
  ctx.fillStyle = '#000'
  trace(ctx, points)
  ctx.fill()
  ctx.globalCompositeOperation = 'source-over'
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.strokeStyle = color.value
  ctx.lineWidth = Math.max(2, shortSide * 0.004)
  trace(ctx, points)
  ctx.stroke()

  if (props.control.handles) {
    const radius = Math.max(8, shortSide * 0.014)
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)'
    ctx.shadowBlur = Math.max(6, radius * 0.7)
    ctx.shadowOffsetY = Math.max(1, radius * 0.15)
    ctx.fillStyle = '#fff'
    for (const [x, y] of points) {
      ctx.beginPath()
      ctx.arc(x, y, radius, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.restore()
}

function pointer(event) {
  const rect = canvasEl.value.getBoundingClientRect()
  return [event.clientX - rect.left, event.clientY - rect.top]
}

function onDown(event) {
  if (drag || !props.control.editable || !props.corners || !props.photo) return
  const view = measure()
  const at = pointer(event)
  let index = -1
  let best = HIT_RADIUS
  props.corners.forEach((corner, i) => {
    const [x, y] = toView(view, corner)
    const distance = Math.hypot(x - at[0], y - at[1])
    if (distance <= best) {
      best = distance
      index = i
    }
  })
  if (index < 0) return
  drag = {
    id: event.pointerId,
    index,
    view,
    at,
    origin: toImage(view, at),
    start: props.corners,
    current: null,
  }
  try {
    canvasEl.value.setPointerCapture?.(event.pointerId)
  } catch {
    // 合成事件没有可捕获的指针。
  }
  emit('start')
}

function follow(event) {
  const at = pointer(event)
  if (!drag.current && Math.hypot(at[0] - drag.at[0], at[1] - drag.at[1]) < DRAG_THRESHOLD) return
  const [x, y] = toImage(drag.view, at)
  const corner = drag.start[drag.index]
  const next = clampPoint(
    [corner[0] + x - drag.origin[0], corner[1] + y - drag.origin[1]],
    props.photo.width,
    props.photo.height,
  )
  drag.current = moveCorner(drag.start, drag.index, next)
  focus.value = { index: drag.index, x: at[0], y: at[1], frameWidth: drag.view.width }
  emit('change', drag.current)
}

function onMove(event) {
  if (drag && event.pointerId === drag.id) follow(event)
}

function onUp(event) {
  if (!drag || event.pointerId !== drag.id) return
  if (drag.current) follow(event)
  const settled = drag.current ? settleCorners(drag.current) : null
  clearDrag()
  emit('end', settled)
}

function clearDrag() {
  if (drag && canvasEl.value?.hasPointerCapture?.(drag.id)) canvasEl.value.releasePointerCapture(drag.id)
  drag = null
  focus.value = null
}
</script>

<style scoped>
.quad {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.quad.editable {
  pointer-events: auto;
  touch-action: none;
}
</style>
