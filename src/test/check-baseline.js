// 在开发服务器的浏览器控制台里运行，用真实算法核对 baseline.json。
import { locateTable, recognizeBalls } from '../runtime/detector.js'
import { readPhoto } from '../ui/photo.js'
import baseline from './baseline.json'

export async function checkBaseline() {
  const report = {}
  for (const [name, expected] of Object.entries(baseline)) {
    const photo = await readPhoto(await (await fetch(`${import.meta.env.BASE_URL}test/${name}`)).blob())
    const table = await locateTable(photo)
    const { imageWidth, imageHeight, corners, balls, pose } = await recognizeBalls(photo, table)
    const actual = {
      imageWidth,
      imageHeight,
      table,
      corners,
      balls: balls.map(({ label, score, tableX, tableY }) => ({ label, score, tableX, tableY })),
      pose,
    }
    report[name] = Object.fromEntries(
      Object.keys(expected).map((key) => [key, JSON.stringify(actual[key]) === JSON.stringify(expected[key])]),
    )
  }
  return report
}
