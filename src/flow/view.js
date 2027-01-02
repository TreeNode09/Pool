// 根据流程状态推导每个控件的显示、可点和外观。组件只照着显示。
//
// look：bright 亮着且一定可点；dim 变灰；busy 正在播放动画或等待；gone 淡出。
// motion：进入当前状态时用的过渡。none 表示立即切换。

const EDITING = new Set(['entering', 'adjust', 'dragging', 'rotating'])
const BUSY = new Set(['detecting', 'revealing'])

function button(visible, look = 'bright', motion = 'none') {
  if (!visible) return { visible: false, enabled: false, look: 'gone', motion: 'none' }
  return { visible: true, enabled: look === 'bright', look, motion }
}

// context.cameraReady：摄像头画面已就绪。
// context.loadingPhoto：正在读取相册图片。
// context.expanded：完成动画里快门内圈已经膨胀到最大。
export function deriveView(flow, context = {}) {
  const { state, valid, retry } = flow
  const cameraReady = !!context.cameraReady
  const leaving = state === 'revealing' && !!context.expanded
  const editing = EDITING.has(state)
  const busy = BUSY.has(state)
  const hasQuad = editing || busy
  const entering = state === 'entering'

  let side = button(false)
  if (state === 'adjust') side = button(true)
  else if (entering) side = button(true, 'busy', 'fade-in')
  else if (editing) side = button(true, 'dim')
  else if (leaving) side = button(true, 'gone', 'fade-out')
  else if (busy) side = button(true, 'dim', 'fade')

  const editMode = retry ? 'retry' : 'confirm'
  const editIcon = retry ? 'retry' : 'arrow'
  const editLabel = retry ? '重试' : '确认'

  let shutter
  if (state === 'camera') {
    shutter = {
      ...button(true, cameraReady && !context.loadingPhoto ? 'bright' : 'dim'),
      mode: cameraReady ? 'ready' : 'unavailable',
      icon: null,
      label: '拍照',
    }
  } else if (state === 'locating') {
    shutter = { ...button(true, 'busy'), mode: 'locating', icon: null, label: '正在检测台面' }
  } else if (editing) {
    const look = entering ? 'busy' : state === 'adjust' && valid ? 'bright' : 'dim'
    shutter = {
      ...button(true, look, entering ? 'fade-in' : 'none'),
      mode: editMode,
      icon: editIcon,
      label: editLabel,
    }
  } else if (busy) {
    const mode = state === 'detecting' ? 'detecting' : leaving ? 'collapsing' : 'expanding'
    shutter = {
      ...button(true, 'busy', 'fade'),
      mode,
      icon: editIcon,
      iconHidden: true,
      label: '正在识别',
    }
  } else {
    shutter = { ...button(false), mode: 'hidden', icon: null, label: '' }
  }

  return {
    back: button(state !== 'home'),
    image: state === 'camera' ? 'live' : state === 'locating' || hasQuad ? 'still' : 'none',
    title: {
      visible: hasQuad,
      faded: busy,
      text: '调整选框',
      motion: entering ? 'fade-in' : busy ? 'fade' : 'none',
    },
    hint: button(hasQuad, entering || busy ? (entering ? 'busy' : 'dim') : 'bright', entering ? 'fade-in' : busy ? 'fade' : 'none'),
    album: button(state === 'camera', context.loadingPhoto ? 'dim' : 'bright'),
    reset: side,
    rotate: side,
    shutter,
    quad: {
      visible: hasQuad,
      editable: state === 'adjust' || state === 'dragging',
      handles: entering || state === 'adjust',
      magnifier: state === 'dragging',
      invalid: hasQuad && !valid,
      motion: entering ? 'fade-in' : 'none',
    },
    scene: {
      visible: state === 'revealing' || state === 'result',
      interactive: state === 'result',
    },
    result: { visible: state === 'revealing' || state === 'result' },
  }
}

export function viewButtons(view) {
  return [view.back, view.album, view.reset, view.rotate, view.shutter, view.hint]
}
