import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { serveTasks } from '../runtime/worker-host.js'

const releaseAssets = vi.fn()
vi.mock('../runtime/assets.js', () => ({
  loadAssets: () => Promise.resolve({
    opencvJs: new ArrayBuffer(8),
    opencvWasm: new ArrayBuffer(8),
    ortWasm: new ArrayBuffer(8),
    model: new ArrayBuffer(8),
  }),
  releaseAssets: () => releaseAssets(),
}))

class FakeWorker {
  static all = []

  constructor() {
    this.posted = []
    this.terminated = false
    FakeWorker.all.push(this)
  }

  postMessage(payload, transfer) {
    this.posted.push(payload)
    if (payload.type === 'init') {
      this.transferred = transfer
      queueMicrotask(() => this.reply({ id: payload.id, type: 'result' }))
    }
  }

  reply(data) {
    this.onmessage?.({ data })
  }

  terminate() {
    this.terminated = true
  }

  last(type) {
    return this.posted.filter((message) => message.type === type).at(-1)
  }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('detector client', () => {
  let canvas
  let client

  beforeEach(async () => {
    vi.resetModules()
    releaseAssets.mockClear()
    FakeWorker.all = []
    vi.stubGlobal('Worker', FakeWorker)
    HTMLCanvasElement.prototype.getContext = () => ({
      getImageData: () => ({ data: new Uint8ClampedArray(16) }),
    })
    canvas = document.createElement('canvas')
    canvas.width = 2
    canvas.height = 2
    client = await import('../runtime/detector.js')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('hands the downloaded bytes to the worker and releases them', async () => {
    await client.startDetector()
    const worker = FakeWorker.all[0]
    const init = worker.last('init')
    expect(worker.transferred).toEqual([init.opencvJs, init.opencvWasm, init.ortWasm, init.model])
    expect(releaseAssets).toHaveBeenCalledTimes(1)
  })

  it('forwards timing and returns the result', async () => {
    const onTiming = vi.fn()
    const pending = client.recognizeBalls(canvas, [[0, 0]], { onTiming })
    await flush()
    const worker = FakeWorker.all[0]
    const { id, corners, debug } = worker.last('recognize')
    expect(corners).toEqual([[0, 0]])
    expect(debug).toBe(true)
    worker.reply({ id, type: 'progress', data: ['mark'] })
    worker.reply({ id, type: 'result', result: { ok: true } })
    await expect(pending).resolves.toEqual({ ok: true })
    expect(onTiming).toHaveBeenCalledWith(['mark'])
  })

  it('rejects immediately on cancel without waiting for the worker', async () => {
    await client.startDetector()
    const controller = new AbortController()
    const pending = client.locateTable(canvas, { signal: controller.signal })
    await flush()
    const worker = FakeWorker.all[0]
    const { id } = worker.last('locate')
    controller.abort()
    await expect(pending).rejects.toMatchObject({ cancelled: true })
    expect(worker.last('cancel')).toEqual({ id, type: 'cancel' })
    worker.reply({ id, type: 'result', result: [] })
  })

  it('does not post a task cancelled while the worker starts', async () => {
    const controller = new AbortController()
    const pending = client.locateTable(canvas, { signal: controller.signal })
    controller.abort()
    await expect(pending).rejects.toMatchObject({ cancelled: true })
    await flush()
    expect(FakeWorker.all[0].last('locate')).toBeUndefined()
  })

  it('rebuilds the worker after a crash', async () => {
    await client.startDetector()
    const pending = client.locateTable(canvas)
    await flush()
    FakeWorker.all[0].onerror({ message: 'boom' })
    await expect(pending).rejects.toThrow('boom')
    expect(FakeWorker.all[0].terminated).toBe(true)

    const again = client.locateTable(canvas)
    await flush()
    const worker = FakeWorker.all[1]
    worker.reply({ id: worker.last('locate').id, type: 'result', result: 'ok' })
    await expect(again).resolves.toBe('ok')
  })
})

describe('worker task queue', () => {
  function host(handlers) {
    const replies = []
    const scope = { postMessage: (message) => replies.push(message) }
    serveTasks({ init: async () => {}, handlers, scope })
    return { replies, post: (data) => scope.onmessage({ data }) }
  }

  it('skips a queued task that was cancelled', async () => {
    let release
    const second = vi.fn()
    const { replies, post } = host({
      first: () => new Promise((resolve) => { release = resolve }),
      second,
    })
    post({ id: 1, type: 'first' })
    post({ id: 2, type: 'second' })
    await flush()
    post({ id: 2, type: 'cancel' })
    release('done')
    await flush()
    expect(second).not.toHaveBeenCalled()
    expect(replies).toEqual([{ id: 1, type: 'result', result: 'done' }])
  })

  it('tells a running task it was cancelled and drops its output', async () => {
    let release
    let seen
    const { replies, post } = host({
      work: async (_, { cancelled, progress }) => {
        await new Promise((resolve) => { release = resolve })
        seen = cancelled()
        progress('x')
        return 'late'
      },
      fail: () => { throw new Error('坏了') },
    })
    post({ id: 1, type: 'work' })
    await flush()
    post({ id: 1, type: 'cancel' })
    release()
    post({ id: 2, type: 'fail' })
    await flush()
    expect(seen).toBe(true)
    expect(replies).toEqual([{ id: 2, type: 'error', message: '坏了' }])
  })
})
