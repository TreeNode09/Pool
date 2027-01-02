// 所有动画和提示的时长，单位毫秒。
export const MOTION = {
  flash: 180, // 拍照闪白
  press: 180, // 拍照时快门内圈收缩再恢复
  fade: 300, // 控件淡入淡出
  rotate: 350,
  shrink: 450, // 开始检测，内圈缩成白点
  breathe: 1200, // 外圈呼吸一个周期
  expand: 150, // 内圈膨胀变绿
  collapse: 450, // 内圈收缩消失
  scanHold: 80,
  scan: 1100,
  move: 1100, // 照片淡出，镜头转到倾斜俯视角
  resultFadeDelay: 150, // 结果页控件比“与镜头同时结束”再晚一点开始淡入
  view: 400, // 结果页切换预设视角
  notice: 600,
}

// 交给 CSS 使用的同一组时长。
export const motionVars = Object.fromEntries(
  Object.entries(MOTION).map(([name, ms]) => [`--motion-${name}`, `${ms}ms`]),
)
