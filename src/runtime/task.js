// 一组可以整体取消的异步工作：后台任务、等待、计时器和动画。

export function cancelError() {
  const error = new Error('已取消')
  error.name = 'AbortError'
  error.cancelled = true
  return error
}

export function isCancelled(error) {
  return !!error?.cancelled
}

export function createTask() {
  const controller = new AbortController()
  const { signal } = controller

  function check() {
    if (signal.aborted) throw cancelError()
  }

  // 取消时立即拒绝；之后才到的结果被丢弃。
  function wait(promise) {
    return new Promise((resolve, reject) => {
      const onAbort = () => reject(cancelError())
      if (signal.aborted) onAbort()
      else signal.addEventListener('abort', onAbort, { once: true })
      Promise.resolve(promise).then(
        (value) => {
          signal.removeEventListener('abort', onAbort)
          if (signal.aborted) onAbort()
          else resolve(value)
        },
        (error) => {
          signal.removeEventListener('abort', onAbort)
          reject(signal.aborted ? cancelError() : error)
        },
      )
    })
  }

  function delay(ms) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(cancelError())
        return
      }
      const onAbort = () => {
        clearTimeout(id)
        reject(cancelError())
      }
      const id = setTimeout(() => {
        signal.removeEventListener('abort', onAbort)
        resolve()
      }, ms)
      signal.addEventListener('abort', onAbort, { once: true })
    })
  }

  function nextPaint() {
    return wait(new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    }))
  }

  // 播放 Web Animations。动画停在最后一帧，直到这一组被取消。
  async function animate(element, frames, duration, easing = 'ease-in-out') {
    check()
    const animation = element?.animate?.(frames, { duration, easing, fill: 'forwards' })
    if (animation) {
      animation.finished?.catch(() => {})
      onCancel(() => animation.cancel())
    }
    await delay(duration)
    return animation
  }

  function onCancel(callback) {
    if (signal.aborted) callback()
    else signal.addEventListener('abort', callback, { once: true })
  }

  return {
    signal,
    get cancelled() {
      return signal.aborted
    },
    cancel() {
      controller.abort()
    },
    check,
    wait,
    delay,
    nextPaint,
    animate,
    onCancel,
  }
}
