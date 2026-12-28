export const CHROME_FADE_MS = 300

const MOTION_NONE = 'none'

function control({ visible = false, bright = false, motion = MOTION_NONE } = {}) {
  const looksBright = !!visible && !!bright && motion === MOTION_NONE
  return {
    visible: !!visible,
    bright: looksBright,
    enabled: looksBright,
    motion: visible ? motion : MOTION_NONE,
  }
}

function reviewChromeVisible(phase, hasTable) {
  if (!hasTable) return false
  return phase === 'review'
    || phase === 'failed'
    || phase === 'working'
    || phase === 'finishing'
    || phase === 'collapsing'
}

function lockMotion({ phase, entering, dragging, rotating }) {
  if (phase === 'finding') return 'finding'
  if (entering) return 'fade-in'
  if (rotating) return 'rotate'
  if (dragging) return 'drag'
  if (phase === 'working' || phase === 'finishing') return 'working'
  if (phase === 'collapsing') return 'fade-out'
  return MOTION_NONE
}

export function deriveCaptureChrome(input = {}) {
  const phase = input.phase || 'live'
  const dragging = !!input.dragging
  const rotating = !!input.rotating
  const entering = !!input.entering
  const boxInvalid = !!input.boxInvalid
  const handoff = !!input.handoff
  const ready = !!input.ready
  const cameraError = !!input.cameraError
  const photo = !!input.photo
  const hasTable = !!input.hasTable
  const picking = !!input.picking

  const motion = lockMotion({ phase, entering, dragging, rotating })
  const idle = motion === MOTION_NONE
  const chromeVisible = reviewChromeVisible(phase, hasTable)
  const reviewLike = phase === 'review' || phase === 'failed'
  const detecting = phase === 'working' || phase === 'finishing'
  const leaving = phase === 'collapsing' || (handoff && !detecting)

  const albumVisible = phase === 'live' && !photo
  const album = control({
    visible: albumVisible,
    bright: albumVisible && !handoff && !picking,
    motion: MOTION_NONE,
  })

  const restoreBright = chromeVisible && reviewLike && idle && !handoff
  const restore = control({
    visible: chromeVisible,
    bright: restoreBright,
    motion: chromeVisible ? motion : MOTION_NONE,
  })
  const rotate = control({
    visible: chromeVisible,
    bright: restoreBright,
    motion: chromeVisible ? motion : MOTION_NONE,
  })

  let shutterBright = false
  let shutterMotion = motion
  if (phase === 'live') {
    shutterBright = ready && !cameraError
    shutterMotion = MOTION_NONE
  } else if (phase === 'review') {
    shutterBright = idle && !handoff && !boxInvalid
  } else if (phase === 'failed') {
    shutterBright = idle && !handoff && (!hasTable || !boxInvalid)
  }

  const shutter = control({
    visible: true,
    bright: shutterBright,
    motion: shutterMotion,
  })

  const titleVisible = chromeVisible
  const titleMotion = titleVisible
    ? (detecting || leaving ? (leaving ? 'fade-out' : 'working') : motion)
    : MOTION_NONE

  const overlayVisible = chromeVisible
  const overlayEditable = overlayVisible && reviewLike && !handoff && !entering && !rotating
  const handlesVisible = overlayVisible && !dragging && !rotating && (entering || overlayEditable)

  return {
    motion,
    album,
    restore,
    rotate,
    shutter,
    title: {
      visible: titleVisible,
      motion: titleMotion,
    },
    overlay: {
      visible: overlayVisible,
      editable: overlayEditable,
      handlesVisible,
      motion: overlayVisible ? motion : MOTION_NONE,
    },
    shell: {
      detecting,
      leaving,
      entering: !!entering && phase === 'review',
    },
  }
}

export function chromeButtons(chrome) {
  return [chrome.album, chrome.restore, chrome.rotate, chrome.shutter]
}
