export const CAMERA_WIDTH = 720
export const CAMERA_HEIGHT = 1080
export const CAMERA_FRAME_RATE = 30

function cameraConstraints(limitFrameRate) {
  const video = {
    facingMode: { exact: 'environment' },
    width: { exact: CAMERA_WIDTH },
    height: { exact: CAMERA_HEIGHT },
  }
  if (limitFrameRate) video.frameRate = { ideal: CAMERA_FRAME_RATE, max: CAMERA_FRAME_RATE }
  return { audio: false, video }
}

export function openCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    const error = new Error('无法使用摄像头')
    error.name = 'NotSupportedError'
    return Promise.reject(error)
  }
  return navigator.mediaDevices.getUserMedia(cameraConstraints(true)).catch((error) => {
    if (error?.name === 'OverconstrainedError' && error.constraint === 'frameRate') {
      return navigator.mediaDevices.getUserMedia(cameraConstraints(false))
    }
    throw error
  })
}

export function cameraErrorText(error) {
  const name = error?.name
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') return '需要摄像头权限'
  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
    if (error.constraint === 'facingMode') return '没有可用的后置摄像头'
    return `摄像头不支持 ${CAMERA_WIDTH}×${CAMERA_HEIGHT}`
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return '没有可用的后置摄像头'
  return '无法使用摄像头'
}
