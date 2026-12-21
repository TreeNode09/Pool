import { TABLE_BEDS } from '../render/pose.js'
import { BALL_ON_WIDTH, TABLE_ASPECT } from './balls.js'

const bed = TABLE_BEDS.find((item) => item.id === 'snooker')

// 斯诺克这一份。以后换花式台球再加一份配置和另一个 onnx，recognize 不绑摄像头。
export const SNOOKER = {
  id: 'snooker',
  classes: ['r', 'y', 'g', 'c', 'b', 'p', 'k', 'w'],
  colors: ['#d0122d', '#f0c400', '#0d7a3f', '#6b4226', '#1d4e9e', '#e7a4b8', '#141414', '#f4f4f4'],
  length: bed.length,
  width: bed.width,
  modelUrl: `${import.meta.env.BASE_URL}models/snooker.onnx`,
  peakScore: 0.8,
  tableAspect: TABLE_ASPECT,
  ballOnWidth: BALL_ON_WIDTH,
}
