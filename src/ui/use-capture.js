import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { deriveView } from '../flow/view.js'
import { locateTable, recognizeBalls } from '../runtime/detector.js'
import { createTask, isCancelled } from '../runtime/task.js'
import { MOTION } from './motion.js'
import { captureFrame, readPhoto, rotatePhotoCCW } from './photo.js'
import { cloneCorners, isConvexQuad, rotateCornersCCW } from './quad.js'

// 把流程状态和摄像头、识别、动画串起来。
// parts: { camera, video, shutter, scene, rotate(task, from, to) }
export function useCapture(store, parts, { debug }) {
  const photo = shallowRef(null)
  const corners = shallowRef(null)
  const notice = ref('')
  const flash = ref(false)
  const timing = shallowRef([])
  const loadingPhoto = ref(false)
  const expanded = ref(false)
  const fade = ref(0)
  let original = null
  let task = null
  let noticeTask = null

  const view = computed(() => deriveView(store.flow.value, {
    cameraReady: parts.camera.ready.value,
    loadingPhoto: loadingPhoto.value,
    expanded: expanded.value,
  }))
  const message = computed(() => notice.value || (store.flow.value.state === 'camera' ? parts.camera.error.value : ''))

  // 开始新的一组异步工作，上一组随之作废。
  function begin(work, onError) {
    stop()
    const current = createTask()
    task = current
    Promise.resolve()
      .then(() => {
        current.check()
        return work(current)
      })
      .catch((error) => {
        if (current.cancelled || isCancelled(error)) return
        console.error(error)
        onError?.(error)
      })
    return current
  }

  function stop() {
    task?.cancel()
    task = null
  }

  function clearNotice() {
    noticeTask?.cancel()
    noticeTask = null
    notice.value = ''
  }

  function showNotice(text) {
    clearNotice()
    notice.value = text
    noticeTask = createTask()
    noticeTask.delay(MOTION.notice).then(() => {
      notice.value = ''
    }, () => {})
  }

  function setCorners(next) {
    corners.value = next
    store.setValid(isConvexQuad(next))
  }

  function toCamera() {
    stop()
    clearNotice()
    photo.value = null
    corners.value = null
    original = null
    flash.value = false
    timing.value = []
    parts.camera.resume()
  }

  function toAdjust() {
    stop()
    clearNotice()
    parts.scene().clear()
    expanded.value = false
    fade.value = 0
  }

  function locate(canvas, fromCamera) {
    if (!store.send('shoot')) return
    clearNotice()
    photo.value = canvas
    flash.value = fromCamera
    parts.camera.suspend(fromCamera)
    begin(async (current) => {
      if (fromCamera) parts.shutter().press(current).catch(() => {})
      await current.nextPaint()
      const found = await current.wait(locateTable(canvas, { signal: current.signal }))
      original = cloneCorners(found)
      corners.value = cloneCorners(found)
      store.send('located', { valid: isConvexQuad(found) })
      await current.delay(MOTION.fade)
      store.send('entered')
    }, (error) => {
      store.send('locateFailed')
      toCamera()
      showNotice(error instanceof Error && error.message ? error.message : '台面检测失败')
    })
  }

  function detect() {
    if (!store.send('detect')) return
    clearNotice()
    timing.value = []
    begin(async (current) => {
      const shutter = parts.shutter()
      const scene = parts.scene()
      const pending = current.wait(recognizeBalls(photo.value, corners.value, {
        signal: current.signal,
        onTiming: debug() ? (marks) => {
          if (!current.cancelled) timing.value = marks
        } : undefined,
      }))
      pending.catch(() => {})
      await shutter.shrink(current)
      const result = await pending
      if (!result.ok) {
        failDetect(result.message)
        return
      }
      await current.wait(scene.prepare(result))
      store.send('detected')
      await shutter.expand(current)
      expanded.value = true
      await current.wait(Promise.all([shutter.collapse(current), scene.reveal()]))
      store.send('revealed')
    }, () => failDetect('识别失败'))
  }

  function failDetect(text) {
    store.send('detectFailed')
    toAdjust()
    showNotice(text)
  }

  onMounted(() => {
    parts.camera.resume()
    parts.scene().preload()
  })
  onBeforeUnmount(() => {
    stop()
    clearNotice()
  })

  return {
    view,
    photo,
    corners,
    message,
    flash,
    timing,
    fade,

    shutter() {
      if (!view.value.shutter.enabled) return
      if (store.flow.value.state !== 'camera') {
        detect()
        return
      }
      try {
        const canvas = captureFrame(parts.video())
        if (canvas) locate(canvas, true)
      } catch (error) {
        console.error(error)
        showNotice('无法读取图片')
      }
    },

    pick(file) {
      if (!file || !view.value.album.enabled) return
      clearNotice()
      loadingPhoto.value = true
      begin(async (current) => {
        current.onCancel(() => {
          loadingPhoto.value = false
        })
        const canvas = await current.wait(readPhoto(file))
        loadingPhoto.value = false
        locate(canvas, false)
      }, (error) => {
        loadingPhoto.value = false
        showNotice(error.message)
      })
    },

    back() {
      if (!store.send('back')) return
      const { state } = store.flow.value
      if (state === 'camera') toCamera()
      else if (state === 'adjust') toAdjust()
      else stop()
    },

    reset() {
      if (view.value.reset.enabled) setCorners(cloneCorners(original))
    },

    rotate() {
      if (!store.send('rotate')) return
      const source = photo.value
      begin(async (current) => {
        const rotated = rotatePhotoCCW(source)
        await nextTick()
        current.check()
        await parts.rotate(current, source, rotated)
        current.check()
        photo.value = rotated
        original = rotateCornersCCW(original, source.width)
        setCorners(rotateCornersCCW(corners.value, source.width))
        store.send('rotated')
        stop()
      }, () => {
        stop()
        store.send('rotated')
      })
    },

    dragStart() {
      store.send('drag')
    },
    dragMove(next) {
      if (store.flow.value.state === 'dragging') setCorners(next)
    },
    dragEnd(next) {
      if (store.flow.value.state !== 'dragging') return
      if (next) setCorners(next)
      store.send('release')
    },
  }
}
