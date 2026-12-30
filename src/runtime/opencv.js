// 在后台线程里用已下载的字节启动 OpenCV。
// 返回的 Promise 不携带 cv：cv 自带 then，直接 resolve 会无限展开。
export async function loadOpencv(scriptBytes, wasmBytes) {
  const base = import.meta.env.BASE_URL
  const fail = () => new Error('OpenCV.js 加载失败')
  const module = {
    wasmBinary: wasmBytes,
    locateFile: (file) => `${base}${file}`,
  }
  globalThis.Module = module
  try {
    new Function(new TextDecoder().decode(scriptBytes))()
  } catch {
    throw fail()
  }
  await waitForCv(fail)
  delete module.wasmBinary
  if (globalThis.cv) delete globalThis.cv.wasmBinary
  delete globalThis.Module
}

function waitForCv(fail) {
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
      const cv = globalThis.cv
      if (settled || hooked || !cv) return
      if (typeof cv.Mat === 'function') {
        settle()
      } else if (typeof cv.then === 'function') {
        hooked = true
        clearInterval(pollId)
        cv.then(() => settle(), (error) => settle(error instanceof Error ? error : fail()))
      } else {
        hooked = true
        clearInterval(pollId)
        const previous = cv.onRuntimeInitialized
        cv.onRuntimeInitialized = () => {
          if (typeof previous === 'function') previous()
          settle()
        }
      }
    }
    const pollId = setInterval(inspect, 50)
    inspect()
  })
}
