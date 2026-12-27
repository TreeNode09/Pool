import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../load/runtime-assets.js', () => ({
  loadRuntimeAssets: () => Promise.resolve({
    opencvJs: '',
    opencvWasm: new ArrayBuffer(8),
    ortWasm: new ArrayBuffer(8),
    model: new ArrayBuffer(8),
  }),
}))

class FakeWorker {
  constructor() {
    this.posted = []
    FakeWorker.instance = this
  }

  postMessage(payload) {
    this.posted.push(payload)
    if (payload.type === 'init') {
      queueMicrotask(() => this.onmessage?.({ data: { id: payload.id, type: 'ready' } }))
    }
  }
}

describe('worker-client cancel', () => {
  beforeEach(() => {
    vi.resetModules()
    FakeWorker.instance = null
    vi.stubGlobal('Worker', FakeWorker)
    HTMLCanvasElement.prototype.getContext = () => ({
      getImageData: () => ({ data: new Uint8ClampedArray(16) }),
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('posts a cancel message and rejects the running recognition', async () => {
    const { startDetectWorker, recognize, cancelDetectWork } = await import('../detect/worker-client.js')
    await startDetectWorker()
    const initMessage = FakeWorker.instance.posted.find((message) => message.type === 'init')
    expect(initMessage.opencvWasm).toBeInstanceOf(ArrayBuffer)
    expect(initMessage.ortWasm).toBeInstanceOf(ArrayBuffer)
    expect(initMessage.model).toBeInstanceOf(ArrayBuffer)
    const canvas = document.createElement('canvas')
    canvas.width = 2
    canvas.height = 2
    const pending = recognize(canvas, undefined, [])
    await vi.waitFor(() => {
      expect(FakeWorker.instance.posted.some((message) => message.type === 'recognize')).toBe(true)
    })

    cancelDetectWork()
    const recognizeMessage = FakeWorker.instance.posted.find((message) => message.type === 'recognize')
    FakeWorker.instance.onmessage({ data: { id: recognizeMessage.id, type: 'cancelled' } })

    await expect(pending).rejects.toMatchObject({ cancelled: true })
    expect(FakeWorker.instance.posted.some((message) => message.type === 'cancel')).toBe(true)
  })
})
