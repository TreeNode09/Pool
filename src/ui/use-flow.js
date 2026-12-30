import { shallowRef } from 'vue'
import { createFlow, transition, withValidity } from '../flow/machine.js'

// 整个应用共用的一份流程状态。
export function useFlow(initial = 'home') {
  const flow = shallowRef(createFlow(initial))
  return {
    flow,
    // 事件生效时返回 true。
    send(event, payload) {
      const next = transition(flow.value, event, payload)
      if (next === flow.value) return false
      flow.value = next
      return true
    },
    setValid(valid) {
      flow.value = withValidity(flow.value, valid)
    },
  }
}
