<template>
  <div class="capture" :style="motionVars" :data-state="store.flow.value.state">
    <div class="panel">
      <header class="top">
        <BackButton @click="capture.back()" />
        <p
          v-if="view.title.visible || showResultTitle"
          class="title"
          :class="{ faded: view.title.faded && !showResultTitle, 'result-title': showResultTitle }"
          :data-motion="showResultTitle ? resultMotion : view.title.motion"
        >{{ showResultTitle ? '球桌' : view.title.text }}</p>
        <button
          v-if="view.hint.visible"
          type="button"
          class="hint"
          :class="{ pressed: hintPressed, faded: view.title.faded }"
          :data-motion="view.hint.motion"
          aria-label="对齐说明"
          :disabled="!view.hint.enabled"
          v-on="hintHandlers"
          @click="hintOpen = !hintOpen"
        >
          <span class="hint-icon" aria-hidden="true" v-html="infoIcon"></span>
        </button>
        <button
          v-if="showResultChrome"
          type="button"
          class="share"
          aria-label="分享"
          :disabled="!resultReady"
          :data-motion="resultMotion"
        >
          <span aria-hidden="true" v-html="shareIcon"></span>
        </button>
        <button
          v-else-if="fullscreen && store.flow.value.state === 'result'"
          type="button"
          class="exit-full"
          aria-label="退出全屏"
          @click="exitFullscreen"
        >
          <span aria-hidden="true" v-html="offIcon"></span>
        </button>
        <button
          v-if="showResultChrome"
          type="button"
          class="result-full"
          :class="{ dim: panning }"
          aria-label="全屏"
          :disabled="!resultReady || panning"
          :data-motion="resultMotion"
          @click="enterFullscreen"
        >
          <span aria-hidden="true" v-html="fullIcon"></span>
        </button>
      </header>
      <p v-if="hintOpen && view.hint.visible" class="hint-tip">请尽量将框线对齐木边与台呢交界线</p>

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

    <TableScene ref="sceneEl" :control="view.scene" :frame="frameRect" @move="fade = $event" @view="viewName = $event" @highlight="highlight = $event" />
    <ResultOverlay :visible="resultUiVisible" :shaded="!fullscreen">
      <template #bottom>
        <div v-if="!fullscreen" class="result-bar" :data-motion="resultMotion">
          <div class="result-view-slot">
            <button
              v-if="panning"
              type="button"
              class="result-lock"
              :class="{ pressed: lockPressed }"
              aria-label="锁定"
              :disabled="!lockReady"
              v-on="lockHandlers"
              @click="lockSelected"
            >
              <span class="lock-icon" :class="{ ready: lockReady }" aria-hidden="true" v-html="lockViewIcon"></span>
              <span class="lock-label" :class="{ ready: lockReady }">锁定</span>
            </button>
            <IconLabelButton
              v-else
              class="result-view"
              :label="viewLabel"
              :icon="viewIcon"
              :accent="viewName !== 'custom'"
              :control="resultViewButton"
              @click="cycleView"
            />
          </div>
          <IconLabelButton class="result-pan" label="平移" :icon="panIcon" :accent="panning" :control="resultButton" @click="togglePan" />
        </div>
      </template>
    </ResultOverlay>
    <aside v-if="debug && timing.length" class="timing">
      <p v-for="mark in timing" :key="mark.label">
        {{ mark.label }} {{ mark.elapsed.toFixed(1) }}ms
        <span v-if="mark.step">+{{ mark.step.toFixed(1) }}</span>
      </p>
    </aside>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import BackButton from './components/BackButton.vue'
import IconLabelButton from './components/IconLabelButton.vue'
import QuadEditor from './components/QuadEditor.vue'
import ResultOverlay from './components/ResultOverlay.vue'
import ShutterButton from './components/ShutterButton.vue'
import TableScene from './components/TableScene.vue'
import albumIcon from './icons/album.svg?raw'
import resetIcon from './icons/refresh.svg?raw'
import rotateIcon from './icons/rotate.svg?raw'
import infoIcon from './icons/info.svg?raw'
import viewIcon from './icons/view.svg?raw'
import toDragIcon from './icons/to-drag.svg?raw'
import draggingIcon from './icons/dragging.svg?raw'
import lockViewIcon from './icons/lock-view.svg?raw'
import shareIcon from './icons/share.svg?raw'
import fullIcon from './icons/full-screen.svg?raw'
import offIcon from './icons/off-screen.svg?raw'
import { photoRect } from './layout.js'
import { MOTION, motionVars } from './motion.js'
import { useCamera } from './use-camera.js'
import { usePressDarken } from './press.js'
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
const hintOpen = ref(false)
const viewName = ref('oblique')
const panning = ref(false)
const highlight = ref(-1)
const fullscreen = ref(false)
const resultMotion = ref('fade-in')
const resultReady = computed(() => props.store.flow.value.state === 'result')
// 结果页控件在镜头动画结束前开始淡入，并再延迟一小段。
const resultFadeAt = Math.max(0, 1 - (MOTION.fade - MOTION.resultFadeDelay) / MOTION.move)
const resultUiVisible = computed(() => {
  const state = props.store.flow.value.state
  if (state === 'result') return true
  return state === 'revealing' && fade.value + 1e-6 >= resultFadeAt
})
const showResultTitle = computed(() => resultUiVisible.value && !fullscreen.value)
const showResultChrome = showResultTitle
const viewLabel = computed(() => ({ oblique: '斜俯视', top: '正俯视', custom: '自定义', locked: '锁定' }[viewName.value]))
const panIcon = computed(() => (panning.value ? draggingIcon : toDragIcon))
// 拖动模式里瞄准到球时，锁定按钮才可用。
const lockReady = computed(() => panning.value && highlight.value >= 0)
const resultButton = computed(() => ({
  enabled: resultReady.value,
  look: 'bright',
  motion: 'none',
}))
const resultViewButton = computed(() => ({
  enabled: resultReady.value && !panning.value,
  look: !resultReady.value || !panning.value ? 'bright' : 'dim',
  motion: 'none',
}))
const { pressed: lockPressed, handlers: lockHandlers } = usePressDarken(() => !lockReady.value)

const capture = useCapture(props.store, {
  camera: useCamera(videoEl),
  video: () => videoEl.value,
  shutter: () => shutterEl.value,
  scene: () => sceneEl.value,
  rotate,
}, { debug: () => props.debug })
const { view, photo, corners, message, flash, timing, fade } = capture
const { pressed: hintPressed, handlers: hintHandlers } = usePressDarken(() => !view.value.hint.enabled)

watch(() => view.value.hint.visible, (visible) => {
  if (!visible) hintOpen.value = false
})

watch(() => props.store.flow.value.state, (state) => {
  if (state === 'result') return
  viewName.value = 'oblique'
  panning.value = false
  highlight.value = -1
  fullscreen.value = false
  resultMotion.value = 'fade-in'
})

function cycleView() {
  viewName.value = sceneEl.value.cycleView()
}

function togglePan() {
  panning.value = !panning.value
  if (!panning.value) highlight.value = -1
  sceneEl.value.setPan(panning.value)
}

function lockSelected() {
  if (!lockReady.value) return
  const next = sceneEl.value.lockBall()
  if (next !== 'locked') return
  viewName.value = next
  panning.value = false
  highlight.value = -1
}

function enterFullscreen() {
  if (!resultReady.value || panning.value) return
  fullscreen.value = true
}

function exitFullscreen() {
  resultMotion.value = 'none'
  fullscreen.value = false
}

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
  --panel-width: min(100dvw, calc(100dvh * 9 / 16));
  --panel-height: min(100dvh, calc(var(--panel-width) * 16 / 9));
  --panel-bottom-gap: calc((100dvh - var(--panel-height)) * 1.2 / 2.2);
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
  width: var(--panel-width);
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

.top .back,
.share,
.result-full,
.top .exit-full {
  pointer-events: auto;
}

.share,
.result-full,
.top .exit-full {
  width: 2.75rem;
  height: 2.75rem;
  display: grid;
  place-items: center;
  border: 0;
  padding: 0;
  background: transparent;
  color: var(--white);
  cursor: pointer;
}

.share,
.top .exit-full {
  margin-left: auto;
}

.share :deep(svg),
.result-full :deep(svg),
.top .exit-full :deep(svg) {
  width: 1.5rem;
  height: 1.5rem;
  display: block;
}

.result-full {
  position: absolute;
  top: 100%;
  right: 0.5rem;
}

.share:disabled,
.result-full:disabled {
  cursor: default;
}

.result-full.dim {
  opacity: 0.45;
  cursor: default;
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

.title.faded,
.hint.faded {
  opacity: 0;
}

.hint {
  position: absolute;
  top: 53%;
  left: calc(50% + 1.55rem);
  width: 2.75rem;
  height: 2.75rem;
  display: grid;
  place-items: center;
  transform: translateY(-50%);
  border: 0;
  padding: 0;
  background: transparent;
  color: var(--white);
  cursor: pointer;
  pointer-events: auto;
  -webkit-tap-highlight-color: transparent;
}

.hint:disabled {
  cursor: default;
}

.hint.pressed:not(:disabled) {
  opacity: 0.7;
}

.hint-icon,
.hint-icon :deep(svg) {
  width: 1rem;
  height: 1rem;
  display: block;
}

.hint-tip {
  position: absolute;
  z-index: 4;
  left: 50%;
  top: 2rem;
  width: min(16rem, calc(100% - 2rem));
  margin: 0;
  padding: 0.55rem 0.75rem;
  transform: translateX(-50%);
  border-radius: 0.4rem;
  background: rgb(0 0 0 / 78%);
  color: var(--white);
  font-size: 0.85rem;
  line-height: 1.45;
  text-align: center;
  pointer-events: none;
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

.result-bar {
  position: relative;
  width: var(--panel-width);
  min-height: 5.25rem;
  margin-inline: auto;
  padding: 0.35rem 0 0.6rem;
  display: flex;
  align-items: center;
}

/* 视角按钮和锁定按钮共用 20% 处。平移时换成锁定。图标比其他按钮大，底边仍对齐。 */
.result-view-slot {
  --view-icon-size: 1.875rem;
  position: absolute;
  left: 20%;
  height: 2.75rem;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  transform: translateX(-50%);
}

.result-view :deep(.icon),
.result-view :deep(.icon svg),
.lock-icon,
.lock-icon :deep(svg) {
  width: var(--view-icon-size);
  height: var(--view-icon-size);
}

/* 标签对准 view.svg 里的摄像机，不对准整张 30×30 画布。 */
.result-view :deep(.icon),
.lock-icon {
  transform: translateX(calc((0.5 - 18.0645 / 30) * var(--view-icon-size)));
}

.result-lock {
  min-width: 2.75rem;
  min-height: 2.75rem;
  display: grid;
  place-items: center;
  gap: 0.25rem;
  box-sizing: border-box;
  border: 0;
  padding: 0;
  background: transparent;
  color: var(--white);
  cursor: pointer;
}

.result-lock:disabled {
  cursor: default;
}

.result-lock.pressed:not(:disabled) {
  opacity: 0.7;
}

.lock-icon,
.lock-icon :deep(svg) {
  display: block;
}

/* 平移按钮在最小高度里垂直居中，较大的视角图标底边要落到同一条线上。 */
.result-view :deep(.icon),
.lock-icon {
  margin-bottom: calc((2.75rem - 1.5rem - 0.25rem - 0.8rem) / 2);
}

/* 锁定图标里，相机部分始终是禁用外观；准星随锁定是否可用变化。 */
.lock-icon :deep(svg > g:first-child),
.lock-icon :deep(svg > g:nth-child(2)) {
  opacity: 0.45;
}

.lock-icon.ready :deep(svg > g:nth-child(2)),
.lock-label.ready {
  opacity: 1;
}

.lock-label {
  font-size: 0.8rem;
  line-height: 1;
  letter-spacing: 0.04em;
  opacity: 0.45;
}

.result-pan {
  position: absolute;
  left: 80%;
  transform: translateX(-50%);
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
