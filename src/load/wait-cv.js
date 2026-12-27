export function waitForCv(fail) {
  return new Promise((resolve, reject) => {
    let settled = false
    let hooked = false

    const settle = (error) => {
      if (settled) return
      settled = true
      clearInterval(pollId)
      if (error) reject(error)
      else resolve()
    }

    const inspect = () => {
      if (settled || hooked) return
      const cv = globalThis.cv
      if (!cv) return

      if (typeof cv.Mat === 'function') {
        settle()
        return
      }

      if (typeof cv.then === 'function') {
        hooked = true
        cv.then(() => settle(), (error) => {
          settle(error instanceof Error ? error : fail())
        })
        return
      }

      hooked = true
      const previous = cv.onRuntimeInitialized
      cv.onRuntimeInitialized = () => {
        if (typeof previous === 'function') previous()
        settle()
      }
    }

    const pollId = setInterval(inspect, 50)
    inspect()
  })
}
