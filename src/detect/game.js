import { BALL_ON_WIDTH, TABLE_ASPECT } from './balls.js'

// 斯诺克这一份。以后换花式台球再加一份配置和另一个 onnx。
export const SNOOKER = {
  id: 'snooker',
  classes: ['r', 'y', 'g', 'c', 'b', 'p', 'k', 'w'],
  colors: ['#d0122d', '#f0c400', '#0d7a3f', '#6b4226', '#1d4e9e', '#e7a4b8', '#141414', '#f4f4f4'],
  length: 3570,
  width: 1780,
  peakScore: 0.8,
  tableAspect: TABLE_ASPECT,
  ballOnWidth: BALL_ON_WIDTH,
}
