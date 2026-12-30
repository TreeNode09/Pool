import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTask, isCancelled } from '../runtime/task.js'

describe('cancellable task', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('passes results through while active', async () => {
    const task = createTask()
    await expect(task.wait(Promise.resolve(3))).resolves.toBe(3)
  })

  it('rejects waits and timers as soon as it is cancelled', async () => {
    vi.useFakeTimers()
    const task = createTask()
    const waiting = task.wait(new Promise(() => {}))
    const timer = task.delay(1000)
    task.cancel()
    expect(vi.getTimerCount()).toBe(0)
    await expect(waiting).rejects.toMatchObject({ cancelled: true })
    await expect(timer).rejects.toMatchObject({ cancelled: true })
    expect(() => task.check()).toThrow()
  })

  it('drops a result that arrives after cancelling', async () => {
    const task = createTask()
    const waiting = task.wait(Promise.resolve('late'))
    task.cancel()
    expect(isCancelled(await waiting.catch((error) => error))).toBe(true)
  })

  it('cancels its animations', async () => {
    const task = createTask()
    const animation = { finished: Promise.resolve(), cancel: vi.fn() }
    const element = { animate: vi.fn(() => animation) }
    await task.animate(element, [], 1)
    expect(animation.cancel).not.toHaveBeenCalled()
    task.cancel()
    expect(animation.cancel).toHaveBeenCalledTimes(1)
  })
})
