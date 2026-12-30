<template>
  <canvas v-show="focus" ref="canvasEl" class="magnifier" :width="SIZE" :height="SIZE"></canvas>
</template>

<script setup>
import { ref, watch } from 'vue'

const props = defineProps({
  photo: { type: Object, default: null },
  corners: { type: Array, default: null },
  // { index, x, y, frameWidth }，x、y 是指针在图像区里的位置。
  focus: { type: Object, default: null },
  color: { type: String, default: '#fff' },
})

const SIZE = 112
const ZOOM = 2.2
const canvasEl = ref(null)

watch(() => [props.focus, props.corners, props.color], paint, { flush: 'post' })

function paint() {
  const canvas = canvasEl.value
  const { focus, photo, corners } = props
  if (!canvas || !focus || !photo || !corners) return
  const left = Math.min(focus.frameWidth - SIZE - 8, Math.max(8, focus.x - SIZE / 2))
  const top = Math.max(8, focus.y - SIZE - 28)
  canvas.style.transform = `translate(${left}px, ${top}px)`

  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const [cx, cy] = corners[focus.index]
  const half = SIZE / 2
  const circle = () => {
    ctx.beginPath()
    ctx.arc(half, half, half - 2, 0, Math.PI * 2)
  }
  ctx.clearRect(0, 0, SIZE, SIZE)
  ctx.save()
  circle()
  ctx.clip()
  const source = SIZE / ZOOM
  ctx.drawImage(photo, cx - source / 2, cy - source / 2, source, source, 0, 0, SIZE, SIZE)
  ctx.strokeStyle = props.color
  ctx.lineWidth = 2
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.beginPath()
  corners.forEach(([x, y], index) => {
    const px = half + (x - cx) * ZOOM
    const py = half + (y - cy) * ZOOM
    if (index === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  })
  ctx.closePath()
  ctx.stroke()
  ctx.restore()
  circle()
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = 3
  ctx.stroke()
}
</script>

<style scoped>
.magnifier {
  position: absolute;
  left: 0;
  top: 0;
  z-index: 3;
  width: 112px;
  height: 112px;
  pointer-events: none;
}
</style>
