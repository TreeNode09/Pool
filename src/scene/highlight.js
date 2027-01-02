// 在屏幕上找离瞄准点最近、且落在捕捉范围内的球。
// balls 是 { x, y, radius }，单位 CSS 像素。range 是瞄准点到球心的最大距离。
export function nearestBall(balls, aimX, aimY, range) {
  let best = -1
  let bestDistance = Infinity
  balls.forEach((ball, index) => {
    const distance = Math.hypot(ball.x - aimX, ball.y - aimY)
    const limit = Math.max(range, ball.radius * 1.35)
    if (distance <= limit && distance < bestDistance) {
      best = index
      bestDistance = distance
    }
  })
  return best
}
