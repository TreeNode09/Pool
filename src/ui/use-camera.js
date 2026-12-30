import { onBeforeUnmount, onMounted, ref } from 'vue'
import { cameraErrorText, openCamera } from './camera.js'

const stopStream = (stream) => stream?.getTracks().forEach((track) => track.stop())

// 管理摄像头开关。切到后台时关闭，回到前台且仍需要时重开。
export function useCamera(videoEl) {
  const ready = ref(false)
  const error = ref('')
  let stream = null
  let session = null
  let wanted = false
  let hidden = document.hidden

  function stop() {
    session?.abort()
    session = null
    ready.value = false
    stopStream(stream)
    stream = null
    if (videoEl.value) videoEl.value.srcObject = null
  }

  async function start() {
    stop()
    error.value = ''
    if (hidden) return
    session = new AbortController()
    const { signal } = session
    try {
      const next = await openCamera()
      if (signal.aborted) {
        stopStream(next)
        return
      }
      stream = next
      const video = videoEl.value
      video.muted = true
      video.playsInline = true
      video.srcObject = next
      await video.play()
      if (!signal.aborted) ready.value = true
    } catch (cause) {
      if (signal.aborted) return
      stop()
      error.value = cameraErrorText(cause)
    }
  }

  // 需要取景时调用。摄像头还开着就直接沿用。
  function resume() {
    wanted = true
    if (!session) start()
  }

  // 离开取景。keep 为真时保留画面，方便马上回来重拍。
  function suspend(keep) {
    wanted = false
    if (!keep) stop()
  }

  function setHidden(value) {
    if (hidden === value) return
    hidden = value
    if (hidden) {
      stop()
      if (wanted) error.value = ''
    } else if (wanted) {
      start()
    }
  }

  const onVisibility = () => setHidden(document.hidden)
  const onHide = () => setHidden(true)

  onMounted(() => {
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onHide)
    window.addEventListener('pageshow', onVisibility)
  })
  onBeforeUnmount(() => {
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('pagehide', onHide)
    window.removeEventListener('pageshow', onVisibility)
    stop()
  })

  return { ready, error, resume, suspend }
}
