import { locateTable, recognizeBalls } from '../detect/index.js'
import { loadModel } from '../detect/model.js'
import { loadOpencv } from './opencv.js'
import { serveTasks } from './worker-host.js'

function pixels({ width, height, buffer }) {
  return { width, height, data: new Uint8Array(buffer) }
}

serveTasks({
  init: (assets) => Promise.all([
    loadOpencv(assets.opencvJs, assets.opencvWasm),
    loadModel(assets.model, assets.ortWasm),
  ]),
  handlers: {
    locate: (message, { cancelled }) => locateTable(pixels(message), { cancelled }),
    recognize: (message, { cancelled, progress }) => recognizeBalls(pixels(message), message.corners, {
      cancelled,
      onTiming: message.debug ? progress : undefined,
    }),
  },
})
