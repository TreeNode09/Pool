export const PHOTO_INSET = 18
export const MAX_PHOTO_LONG_EDGE = 2560

export function fitLongEdge(width, height, maxLongEdge = MAX_PHOTO_LONG_EDGE) {
  const longEdge = Math.max(width, height)
  if (!(longEdge > maxLongEdge)) return { width, height }
  const scale = maxLongEdge / longEdge
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

export function containedRect(imageWidth, imageHeight, viewWidth, viewHeight) {
  const scale = Math.min(viewWidth / imageWidth, viewHeight / imageHeight)
  const width = imageWidth * scale
  const height = imageHeight * scale
  return {
    x: (viewWidth - width) / 2,
    y: (viewHeight - height) / 2,
    width,
    height,
  }
}

export function fittedPhotoRect(imageWidth, imageHeight, viewWidth, viewHeight, insetCss, cssWidth) {
  const scale = cssWidth > 0 ? viewWidth / cssWidth : 1
  const inset = Math.max(0, insetCss) * scale
  const innerWidth = Math.max(1, viewWidth - inset * 2)
  const innerHeight = Math.max(1, viewHeight - inset * 2)
  const fitted = containedRect(imageWidth, imageHeight, innerWidth, innerHeight)
  return {
    x: inset + fitted.x,
    y: inset + fitted.y,
    width: fitted.width,
    height: fitted.height,
  }
}
