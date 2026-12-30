<template>
  <div class="capture" :style="motionVars" :data-state="store.flow.value.state">
    <div class="panel">
      <header class="top">
        <BackButton @click="capture.back()" />
        <p
          v-if="view.title.visible"
          class="title"
          :class="{ faded: view.title.faded }"
          :data-motion="view.title.motion"
        >{{ view.title.text }}</p>
      </header>

      <div class="stage">
        <div ref="frameEl" class="frame" :class="{ gone: view.image === 'none' }">
          <video
            v-show="view.image === 'live'"
            ref="videoEl"
            class="live"
            autoplay
            muted
            playsinline
            disablepictureinpicture
          ></video>
          <div ref="shotEl" class="shot" :style="{ opacity: 1 - fade }">
            <canvas v-show="photo" ref="stillEl" class="still"></canvas>
            <QuadEditor
              :photo="photo"
              :corners="corners"
              :control="view.quad"
              @start="capture.dragStart"
              @change="capture.dragMove"
              @end="capture.dragEnd"
            />
          </div>
          <div v-if="flash" class="flash"></div>
          <p v-if="message" class="notice">{{ message }}</p>
        </div>
      </div>

      <footer class="bottom">
        <IconLabelButton v-if="view.album.visible" class="album left" label="打开" :icon="albumIcon" :control="view.album" @click="fileEl.click()" />
        <IconLabelButton v-if="view.reset.visible" class="reset left" label="重置" :icon="resetIcon" :control="view.reset" @click="capture.reset()" />
        <IconLabelButton v-if="view.rotate.visible" class="rotate right" label="旋转" :icon="rotateIcon" :control="view.rotate" @click="capture.rotate()" />
        <input ref="fileEl" class="file" type="file" accept="image/*" @change="onFile" />
        <ShutterButton v-show="view.shutter.visible" ref="shutterEl" :control="view.shutter" @click="capture.shutter()" />
      </footer>
    </div>

    <TableScene ref="sceneEl" :control="view.scene" :frame="frameRect" @move="fade = $event" />
    <ResultOverlay :visible="view.result.visible" />

    <aside v-if="debug && timing.length" class="timing">
      <p v-for="mark in timing" :key="mark.label">
        {{ mark.label }} {{ mark.elapsed.toFixed(1) }}ms
        <span v-if="mark.step">+{{ mark.step.toFixed(1) }}</span>
      </p>
    </aside>
  </div>
</template>

<script setup>
import { ref, watch } from 'vue'
import BackButton from './components/BackButton.vue'
import IconLabelButton from './components/IconLabelButton.vue'
import QuadEditor from './components/QuadEditor.vue'
import ResultOverlay from './components/ResultOverlay.vue'
import ShutterButton from './components/ShutterButton.vue'
import TableScene from './components/TableScene.vue'
import albumIcon from './icons/album.svg?raw'
import resetIcon from './icons/refresh.svg?raw'
import rotateIcon from './icons/rotate.svg?raw'
import { photoRect } from './layout.js'
import { MOTION, motionVars } from './motion.js'
import { useCamera } from './use-camera.js'
import { useCapture } from './use-capture.js'

const props = defineProps({
  store: { type: Object, required: true },
  debug: { type: Boolean, default: false },
})

const frameEl = ref(null)
const videoEl = ref(null)
const shotEl = ref(null)
const stillEl = ref(null)
const fileEl = ref(null)
const shutterEl = ref(null)
const sceneEl = ref(null)

const capture = useCapture(props.store, {
  camera: useCamera(videoEl),
  video: () => videoEl.value,
  shutter: () => shutterEl.value,
  scene: () => sceneEl.value,
  rotate,
}, { debug: () => props.debug })
const { view, photo, corners, message, flash, timing, fade } = capture

watch(photo, (source) => {
  const still = stillEl.value
  if (!source || !still) return
  still.width = source.width
  still.height = source.height
  still.getContext('2d')?.drawImage(source, 0, 0)
}, { flush: 'post' })

function frameRect() {
  return frameEl.value.getBoundingClientRect()
}

function rotate(task, from, to) {
  const { clientWidth: width, clientHeight: height } = frameEl.value
  const before = photoRect(from.width, from.height, width, height)
  const after = photoRect(to.width, to.height, width, height)
  const scale = before.height > 0 ? after.width / before.height : 1
  return task.animate(shotEl.value, [
    { transform: 'rotate(0deg) scale(1)' },
    { transform: `rotate(-90deg) scale(${scale})` },
  ], MOTION.rotate)
}

function onFile(event) {
  const input = event.target
  const file = input.files?.[0]
  input.value = ''
  capture.pick(file)
}
</script>

<style scoped>
.capture {
  --shutter-size: clamp(4rem, 18vw, 5.25rem);
  position: relative;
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

/* 返回按钮始终在三维场景之上，位置不变。 */
.top {
  position: relative;
  z-index: 4;
  flex: none;
  display: flex;
  align-items: center;
  height: 2.75rem;
  padding: 0 0.5rem;
  pointer-events: none;
}

.top .back {
  pointer-events: auto;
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
}

.title.faded {
  opacity: 0;
}

.stage {
  flex: 1;
  min-height: 0;
  display: grid;
  place-items: center;
  container-type: size;
}

.frame {
  position: relative;
  width: min(100cqw, calc(100cqh * 3 / 4));
  aspect-ratio: 3 / 4;
  overflow: hidden;
  background: var(--black);
}

.frame.gone {
  visibility: hidden;
}

.live,
.shot {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
}

.live {
  object-fit: cover;
  background: var(--black);
}

.still {
  position: absolute;
  inset: 18px;
  display: block;
  width: calc(100% - 36px);
  height: calc(100% - 36px);
  object-fit: contain;
  background: var(--black);
}

.flash {
  position: absolute;
  inset: 0;
  background: var(--white);
  pointer-events: none;
  animation: flash var(--motion-flash) ease-out forwards;
}

.notice {
  position: absolute;
  inset: 0;
  z-index: 3;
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
  z-index: 4;
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 5.25rem;
  padding: 0.35rem 0 0.6rem;
  pointer-events: none;
}

.bottom button:not(:disabled) {
  pointer-events: auto;
}

.left,
.right {
  position: absolute;
  transform: translateX(-50%);
}

.left {
  left: 20%;
}

.right {
  left: 80%;
}

.file {
  display: none;
}

/* 过渡只在进入需要动画的状态时存在，其余切换立即生效。 */
.capture :deep([data-motion='fade-in']) {
  animation: fade-in var(--motion-fade) ease backwards;
}

.capture :deep(.quad[data-motion='fade-in']) {
  animation-timing-function: cubic-bezier(0.33, 1, 0.68, 1);
}

.capture :deep([data-motion='fade']) {
  transition: opacity var(--motion-fade) ease;
}

.capture :deep([data-motion='fade-out']) {
  transition: opacity var(--motion-fade) ease-in;
}

.timing {
  position: fixed;
  top: 3.2rem;
  right: 0.6rem;
  z-index: 5;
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

@keyframes flash {
  from {
    opacity: 0.9;
  }
  to {
    opacity: 0;
  }
}

@keyframes fade-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
</style>
