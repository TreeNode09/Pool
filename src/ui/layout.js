export const PHOTO_INSET = 18
export const MAX_PHOTO_LONG_EDGE = 2560
export const FRAME_RATIO = 3 / 4

export function fitLongEdge(width, height, maxLongEdge = MAX_PHOTO_LONG_EDGE) {
  const longEdge = Math.max(width, height)
  if (!(longEdge > maxLongEdge)) return { width, height }
  const scale = maxLongEdge / longEdge
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

// 静图在图像区里的位置：四周留白后等比居中。
export function photoRect(imageWidth, imageHeight, viewWidth, viewHeight, inset = PHOTO_INSET) {
  const innerWidth = Math.max(1, viewWidth - inset * 2)
  const innerHeight = Math.max(1, viewHeight - inset * 2)
  const scale = Math.min(innerWidth / imageWidth, innerHeight / imageHeight)
  const width = imageWidth * scale
  const height = imageHeight * scale
  return {
    x: inset + (innerWidth - width) / 2,
    y: inset + (innerHeight - height) / 2,
    width,
    height,
  }
}

// 摄像头画面中央 3:4 的那一块。
export function centerCrop(width, height, ratio = FRAME_RATIO) {
  if (width / height > ratio) {
    const sw = height * ratio
    return { sx: (width - sw) / 2, sy: 0, sw, sh: height }
  }
  const sh = width / ratio
  return { sx: 0, sy: (height - sh) / 2, sw: width, sh }
}
