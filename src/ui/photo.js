import { centerCrop, fitLongEdge } from './layout.js'

function createCanvas(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('无法读取图片')
  return { canvas, ctx }
}

export function captureFrame(video) {
  const width = video?.videoWidth || 0
  const height = video?.videoHeight || 0
  if (width < 2 || height < 2) return null
  const { sx, sy, sw, sh } = centerCrop(width, height)
  const { canvas, ctx } = createCanvas(Math.round(sw), Math.round(sh))
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
  return canvas
}

export async function readPhoto(file) {
  const url = URL.createObjectURL(file)
  try {
    const image = await new Promise((resolve, reject) => {
      const element = new Image()
      element.onload = () => resolve(element)
      element.onerror = () => reject(new Error('无法读取图片'))
      element.src = url
    })
    if (image.naturalWidth < 2 || image.naturalHeight < 2) throw new Error('无法读取图片')
    const { width, height } = fitLongEdge(image.naturalWidth, image.naturalHeight)
    const { canvas, ctx } = createCanvas(width, height)
    ctx.drawImage(image, 0, 0, width, height)
    return canvas
  } catch {
    throw new Error('无法读取图片')
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function rotatePhotoCCW(source) {
  const { canvas, ctx } = createCanvas(source.height, source.width)
  ctx.translate(0, canvas.height)
  ctx.rotate(-Math.PI / 2)
  ctx.drawImage(source, 0, 0)
  return canvas
}
