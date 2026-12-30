// 流程状态表。只描述“在某状态下发生某事，进入哪个状态”，不碰界面和异步任务。
// 注释里的编号对应 python/status.csv。

export const STATES = [
  'home', // A.2 首页
  'camera', // B.1 拍照/上传、B.2 相机不可用
  'locating', // 找台面
  'entering', // 调整控件淡入
  'adjust', // C.1 检测框展示、C.2 非法四边形、C.5 检测报错重试
  'dragging', // C.3 调整检测框
  'rotating', // C.4 旋转图像
  'detecting', // D.1 算法执行
  'revealing', // 完成动画
  'result', // D.2 互动模型
]

export const TRANSITIONS = {
  home: { start: 'camera' },
  camera: { shoot: 'locating', back: 'home' },
  locating: { located: 'entering', locateFailed: 'camera', back: 'camera' },
  entering: { entered: 'adjust', back: 'camera' },
  adjust: { drag: 'dragging', rotate: 'rotating', detect: 'detecting', back: 'camera' },
  dragging: { release: 'adjust', back: 'camera' },
  rotating: { rotated: 'adjust', back: 'camera' },
  detecting: { detected: 'revealing', detectFailed: 'adjust', back: 'adjust' },
  revealing: { revealed: 'result', back: 'adjust' },
  result: { back: 'adjust' },
}

// valid：检测框是否合法。retry：是否处于重试。
export function createFlow(state = 'home') {
  return { state, valid: true, retry: false }
}

export function canTransition(flow, event) {
  if (!TRANSITIONS[flow.state]?.[event]) return false
  return event !== 'detect' || flow.valid
}

// 不合法的事件原样返回传入的对象，调用方可以据此判断事件是否生效。
export function transition(flow, event, payload = {}) {
  if (!canTransition(flow, event)) return flow
  const state = TRANSITIONS[flow.state][event]
  if (state === 'home' || state === 'camera' || state === 'locating') return createFlow(state)

  let { valid, retry } = flow
  if (typeof payload.valid === 'boolean') valid = payload.valid
  if (event === 'detectFailed') retry = true
  // 检测期间保留 retry，让原来的图标淡出；成功或中途返回后恢复成普通确认。
  if (event === 'detected' || event === 'back') retry = false
  return { state, valid, retry }
}

export function withValidity(flow, valid) {
  return flow.valid === valid ? flow : { ...flow, valid }
}

// 当前状态在 status.csv 里的编号，过渡状态没有编号。
export function statusCode(flow, { cameraFailed = false } = {}) {
  switch (flow.state) {
    case 'home': return 'A.2'
    case 'camera': return cameraFailed ? 'B.2' : 'B.1'
    case 'adjust': return !flow.valid ? 'C.2' : flow.retry ? 'C.5' : 'C.1'
    case 'dragging': return 'C.3'
    case 'rotating': return 'C.4'
    case 'detecting': return 'D.1'
    case 'result': return 'D.2'
    default: return ''
  }
}
