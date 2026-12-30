// 后台线程一侧的任务队列。取消按任务编号记录，排队中的任务也会被跳过。

export function serveTasks({ init, handlers, scope = self }) {
  const live = new Set()
  let queue = Promise.resolve()

  scope.onmessage = ({ data: message }) => {
    if (message.type === 'cancel') {
      live.delete(message.id)
      return
    }
    live.add(message.id)
    queue = queue.then(() => run(message))
  }

  async function run({ id, type, ...payload }) {
    const cancelled = () => !live.has(id)
    const reply = (body) => scope.postMessage({ id, ...body })
    try {
      if (type === 'init') {
        await init(payload)
        reply({ type: 'result' })
        return
      }
      if (cancelled()) return
      const handler = handlers[type]
      if (!handler) throw new Error('未知的识别任务')
      const result = await handler(payload, {
        cancelled,
        progress: (data) => {
          if (!cancelled()) reply({ type: 'progress', data })
        },
      })
      if (!cancelled()) reply({ type: 'result', result })
    } catch (error) {
      if (cancelled()) return
      reply({ type: 'error', message: error instanceof Error ? error.message : '识别失败' })
    } finally {
      live.delete(id)
    }
  }
}
