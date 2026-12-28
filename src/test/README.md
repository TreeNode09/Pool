# 测试说明

运行：

```bash
npm test
```

`capture-nav.test.js` 只检查返回键该走哪条路，不挂载页面。`capture-chrome.test.js` 检查拍照页控件是否亮着就能点。`CaptureView.test.js` 挂载拍照页，模拟点击和识别结果。`App.test.js` 挂载整页，检查首页进入拍照和结果页返回。`worker-client.test.js` 用假 Worker 检查取消消息。`runtime-assets.test.js` 检查运行时文件只下载一次，并报告字节进度。网络中断时会重试失败的文件，已经下完的文件不再重拉。`quad-edit.test.js` 检查检测框是否凸、会不会交叉。`photo-layout.test.js` 检查相册图长边缩放。`press.test.js` 检查按下变暗在指针离开后会取消。识别接口是模拟的，不跑真实模型。摄像头用假的视频流和固定分辨率代替。

## `capture-nav.test.js`

输入是当前阶段、是否相册图、结果页是否已经交接。输出是返回键动作：`leave` 离开当前页，`retake` 回到取景，`cancel-detect` 取消球检测并停在确认页。

| 用例 | 界面 | 状态 | 触发事件 | 预期响应 |
| --- | --- | --- | --- | --- |
| leaves the live camera for the home page | 拍照取景 | 实时取景，未拍照 | 按返回 | 离开拍照页，回到首页 |
| returns a camera review or table search to the live camera | 拍照确认 | 已拍到照片，正在看检测框 | 按返回 | 回到取景，方便重拍 |
| returns a camera review or table search to the live camera | 拍照检测台面 | 已拍到照片，正在找台面 | 按返回 | 回到取景 |
| returns a camera review or table search to the live camera | 拍照失败提示 | 已拍到照片，台面或球检测失败 | 按返回 | 回到取景 |
| leaves an album review or table search for the home page | 相册确认 | 已选图，正在看检测框 | 按返回 | 离开拍照页，回到首页 |
| leaves an album review or table search for the home page | 相册检测台面 | 已选图，正在找台面 | 按返回 | 离开拍照页，回到首页 |
| leaves an album review or table search for the home page | 相册未找到台面 | 已选图，台面检测失败 | 按返回 | 离开拍照页，回到首页 |
| cancels ball detection back to the confirm page for camera and album | 拍照确认 | 球检测进行中、完成动画中或收缩动画中 | 按返回 | 取消检测，停在确认页，不关结果页 |
| cancels ball detection back to the confirm page for camera and album | 相册确认 | 球检测进行中、完成动画中或收缩动画中 | 按返回 | 取消检测，停在确认页，不关结果页 |
| closes the result page when ball detection is interrupted after the handoff | 结果页交接 | 相册图，球检测进行中、完成动画中或收缩动画中，结果页已经开始交接 | 按返回 | 取消检测，关掉结果页，回到确认页 |

## `CaptureView.test.js`

相册用例从选图进入，拍照片例用假摄像头进入取景。两套都按各自界面顺序排列。

| 用例 | 界面 | 状态 | 触发事件 | 预期响应 |
| --- | --- | --- | --- | --- |
| returns an album table search to the home page and ignores a late table result | 相册检测台面 | 正在找台面，检测尚未返回 | 点返回，随后台面检测才继续 | 发出回到首页的事件，不显示相册按钮、标题、重置和旋转，通知 Worker 取消当前任务，晚到的台面结果不再改页面 |
| hides confirm chrome while an album table search is running | 相册检测台面 | 静图已显示，台面检测尚未返回 | 等待检测中 | 不显示“调整选框”、重置和旋转，快门不可用 |
| keeps confirm controls disabled until the confirm chrome fade-in finishes | 相册确认淡入 | 台面刚找到，确认控件正在一起淡入 | 淡入结束前点确认 | 快门、重置、旋转不可用，检测框还不能拖；淡入结束后这些控件可用 |
| opens the confirm page with a full-image box when an album photo has no table | 相册检测台面 | 静图上没有找到台面 | 台面检测结束 | 进入确认页，检测框是整图矩形，标题是“调整选框”，确认后球检测使用这四个角 |
| shows the table detection error when locating an album table throws | 相册检测台面 | 台面检测抛出异常 | 台面检测失败 | 显示“台面检测失败”，按钮变成重试 |
| returns an album fallback confirm page to the home page | 相册确认 | 未找到台面，已显示整图兜底框 | 点返回 | 发出回到首页的事件 |
| scales an album photo down when its long edge exceeds 2560 | 相册检测台面 | 选入长边超过 2560 的图 | 开始台面检测 | 识别使用的画布长边是 2560，并保持原图比例 |
| shows the confirm button after an album photo finds a table | 相册确认 | 静图上找到台面 | 台面检测结束 | 进入确认页，按钮是确认箭头，标题是“调整选框”，不显示相册按钮 |
| uses the edited table corners when confirming after a drag | 相册确认 | 检测框已显示 | 拖动一个顶点后点确认 | 球检测使用拖动后的台面角点 |
| disables shutter, restore, and rotate while a handle is dragged | 相册确认 | 检测框已显示 | 按住一个顶点不放 | 快门、重置和旋转变灰且不可用，点它们不会开始球检测；松手后重新可用 |
| disables confirm while the table quad is concave | 相册确认 | 检测框已显示 | 把顶点拖成凹四边形 | 确认按钮变灰且不可用，箭头还在，不开始球检测 |
| shows the restore button on the confirm page | 相册确认 | 检测框已显示 | 进入确认页 | 左下角显示重置，右下角显示旋转，不显示相册按钮 |
| restores the original table corners without detecting again | 相册确认 | 检测框已显示 | 拖动一个顶点后点重置，再点确认 | 球检测使用最初保存的台面角点，台面检测只跑过一次 |
| rotates the photo and table corners counterclockwise | 相册确认 | 检测框已显示 | 点旋转后点确认 | 先播放旋转动画且不显示拖动手柄，快门、重置和旋转立刻变灰且不播过渡，结束后照片和台面角点一起逆时针转 90 度，球检测使用旋转后的图和角点 |
| re-enables confirm after restoring a concave table quad | 相册确认 | 检测框已拖成凹四边形，确认按钮不可用 | 点重置 | 检测框回到最初位置，确认按钮重新可用 |
| returns an album confirm page to the home page | 相册确认 | 检测框已显示，按钮是确认 | 点返回 | 发出回到首页的事件 |
| cancels ball detection during the start animation and stays on confirm | 相册确认 | 已点确认，开始检测动画还没结束，识别尚未返回 | 点返回 | 按钮回到确认，通知 Worker 取消当前任务，不回首页，也不进入结果页 |
| keeps restore and rotate visible but disabled while ball detection runs | 相册确认 | 球检测算法已经开始运行 | 点重置和旋转 | 标题开始淡出，重置和旋转还在但不可用，识别继续进行 |
| cancels ball detection after recognition has started and stays on confirm | 相册确认 | 球检测算法已经开始运行 | 点返回 | 按钮回到确认，通知 Worker 取消当前任务，不回首页，也不进入结果页 |
| rotates the photo after ball detection was cancelled | 相册确认 | 球检测已被返回打断，按钮回到确认 | 点旋转后点确认 | 照片仍显示，并按逆时针转 90 度后进入球检测 |
| ignores a late recognition result after detection was cancelled | 相册确认 | 球检测已开始，随后被返回打断 | 晚到的识别成功结果 | 仍停在确认页，不发出进入结果页的事件 |
| ignores a late recognition error after detection was cancelled | 相册确认 | 球检测已开始，随后被返回打断 | 晚到的识别异常 | 仍停在确认页，不显示失败文案，也不进入结果页 |
| shows a retry button when ball detection throws | 相册确认 | 已点确认，球检测抛出异常 | 识别失败 | 显示“识别失败”，按钮变成重试，标题、重置和旋转按钮仍在，不进入结果页 |
| shows the recognition message when ball detection returns a failure | 相册确认 | 已点确认，球检测返回失败结果 | 识别返回“没有找到台面” | 显示这条失败文案，按钮变成重试，不进入结果页 |
| keeps the album photo after a ball detection failure notice disappears | 相册未识别成功 | 球检测已失败，失败文案正在显示 | 等待提示自动消失 | 文案消失，仍停在这张相册图，按钮保持重试，标题、重置和旋转按钮仍在 |
| runs ball detection again after an album ball detection failure | 相册未识别成功 | 球检测失败后，按钮是重试 | 点重试 | 再次运行球检测，不重新检测台面 |
| opens the result page after album ball detection finds balls | 相册确认 | 已点确认，球检测找到球 | 识别成功 | 发出进入结果页的事件 |
| opens an empty result page when album ball detection finds no balls | 相册确认 | 已点确认，球检测没有找到球 | 识别成功且球数为 0 | 仍然发出进入结果页的事件 |
| cancels the finish animation and stays on confirm | 相册确认 | 球检测已成功，完成动画进行中 | 点返回 | 停在确认页，不回首页 |
| cancels the collapse animation and stays on confirm | 相册确认 | 球检测已成功，收缩动画进行中 | 点返回 | 标题、重置和旋转开始消失，点返回后停在确认页，不回首页 |
| closes the result handoff when finishing is interrupted | 结果页交接 | 结果页已打开，完成动画尚未结束 | 点返回 | 发出关闭结果页的事件，并回到确认 |
| returns from the result handoff to the confirm page | 结果页交接 | 球检测和按钮动画都已结束 | 结果页交还拍照页 | 仍停在确认页，标题、重置和旋转立刻恢复，按钮是确认 |

| 用例 | 界面 | 状态 | 触发事件 | 预期响应 |
| --- | --- | --- | --- | --- |
| shows the shutter after the camera stream is ready | 拍照取景 | 假摄像头已经就绪 | 进入拍照页 | 显示取景画面，按钮是拍照，左下角是带文字的打开按钮 |
| emits a photo when an album image is chosen on the camera page | 拍照取景 | 实时取景 | 从相册选入一张图 | 发出选图事件，交给上层切换到相册图 |
| returns the live camera to the home page | 拍照取景 | 实时取景，未拍照 | 点返回 | 发出回到首页的事件 |
| shows an error when the camera cannot be opened | 拍照取景 | 打开摄像头失败 | 进入拍照页 | 显示“无法使用摄像头”，快门不可用，外圈是半透明绿色 |
| finds a table after pressing the camera shutter | 拍照取景 | 摄像头已就绪 | 按快门且找到台面 | 进入确认页，按钮是确认箭头，不显示相册按钮 |
| does not replay the shutter press animation after rotating a camera photo | 拍照确认 | 拍照后检测框已显示，快门收缩动画已结束 | 点旋转并等动画结束 | 快门不再带按下收缩的样式 |
| darkens an icon button while the pointer is down and restores it after leaving | 拍照确认 | 检测框已显示 | 按住重置再把指针移开 | 按住时按钮变暗，移开后恢复 |
| returns a camera table search to the live camera | 拍照检测台面 | 已拍到照片，正在找台面 | 点返回 | 回到取景，不显示标题、重置和旋转，通知 Worker 取消当前任务，不回首页 |
| opens the confirm page with a full-image box when a camera photo has no table | 拍照检测台面 | 静图上没有找到台面 | 台面检测结束 | 进入确认页，标题是“调整选框”；点返回回到取景 |
| returns a camera confirm page to the live camera | 拍照确认 | 检测框已显示，按钮是确认 | 点返回 | 回到取景，方便重拍 |
| cancels camera ball detection and stays on confirm | 拍照确认 | 球检测算法已经开始运行 | 点返回 | 按钮回到确认，通知 Worker 取消当前任务，不回取景，也不进入结果页 |
| shows a retry button when camera ball detection throws | 拍照确认 | 已点确认，球检测抛出异常 | 识别失败 | 显示“识别失败”，按钮变成重试，标题、重置和旋转按钮仍在 |
| opens the result page after camera ball detection succeeds | 拍照确认 | 已点确认，球检测成功 | 识别成功 | 发出进入结果页的事件 |

## `capture-chrome.test.js`

输入是拍照阶段、是否在拖动手柄、是否在旋转、是否在淡入、检测框是否有效、结果页是否交接。输出是每个控件是否显示、是否看起来可点、是否真的可点。亮着的控件必须能点，能点的控件必须亮着。

| 用例 | 界面 | 状态 | 触发事件 | 预期响应 |
| --- | --- | --- | --- | --- |
| keeps bright controls clickable on the live camera | 拍照取景 | 摄像头已就绪 | 推导控件状态 | 快门和打开按钮亮着且可点，不显示确认标题和重置 |
| hides confirm chrome while the table is being found | 检测台面 | 静图已显示，正在找台面 | 推导控件状态 | 不显示标题、重置、旋转和检测框，快门不可点 |
| shows confirm chrome during fade-in but keeps every control unclickable | 确认淡入 | 台面已找到，控件正在淡入 | 推导控件状态 | 标题、重置、旋转和手柄显示，但快门、重置、旋转不可点，检测框还不能拖 |
| enables bright confirm controls after fade-in | 确认页 | 淡入已结束，四边形有效 | 推导控件状态 | 快门、重置、旋转亮着且可点，检测框可拖 |
| disables confirm when the table quad is invalid | 确认页 | 四边形无效 | 推导控件状态 | 确认按钮不可点，重置仍可点 |
| dims shutter, restore, and rotate while a handle is dragged | 确认页拖动 | 正在拖动手柄 | 推导控件状态 | 快门、重置、旋转不可点，手柄隐藏，检测框仍可继续拖 |
| snap-disables confirm controls while rotating | 确认页旋转 | 旋转动画进行中 | 推导控件状态 | 快门、重置、旋转不可点，检测框不可拖 |
| keeps restore and rotate visible but dim while ball detection runs | 球检测中 | 已点确认 | 推导控件状态 | 重置和旋转还在但不可点 |
| enables retry chrome after a ball detection failure | 识别失败 | 检测框还在 | 推导控件状态 | 重试、重置可点，标题仍在 |
| enables retry without confirm chrome when table detection fails | 台面检测失败 | 没有检测框 | 推导控件状态 | 重试可点，不显示标题和重置 |
| locks confirm chrome during the result handoff | 结果页交接 | 确认页交给结果页 | 推导控件状态 | 快门和重置不可点，检测框不可拖 |

## `quad-edit.test.js`

检查确认页拖动检测框时用到的几何规则：凸四边形有效，凹四边形无效，8 字形会在松手后恢复成不交叉的四边形。

| 用例 | 界面 | 状态 | 触发事件 | 预期响应 |
| --- | --- | --- | --- | --- |
| accepts a convex table quad | 无界面 | 四个角构成凸四边形 | 检查形状 | 判定为有效 |
| marks a concave quad as invalid | 无界面 | 有一个角凹进去 | 检查形状 | 判定为无效，且不是 8 字形 |
| uncrosses a bowtie into a simple quad | 无界面 | 四边形交叉成 8 字形 | 松手后的纠正 | 交叉消失，并得到凸四边形 |
| moves one corner without changing the others | 无界面 | 已有四个角 | 移动其中一个角 | 只有这个角和相邻边端点改变 |
| builds a fallback quad that covers the whole image | 无界面 | 图像宽高已知 | 生成兜底四边形 | 四个角分别落在图像四角，并且是凸四边形 |
| rotates table corners counterclockwise with the image | 无界面 | 已有四个角和图像宽度 | 逆时针旋转 90 度 | 每个角按新图像坐标变换，边的顺序保持不变 |

## `photo-layout.test.js`

检查相册图进入检测前的尺寸：长边不超过 2560 时保持原尺寸，超过时按比例缩小。

| 用例 | 界面 | 状态 | 触发事件 | 预期响应 |
| --- | --- | --- | --- | --- |
| keeps images whose long edge is within the limit | 无界面 | 长边不超过 2560 | 计算目标尺寸 | 宽高不变 |
| scales the long edge down to 2560 and keeps the aspect ratio | 无界面 | 长边超过 2560 | 计算目标尺寸 | 长边变成 2560，宽高比不变 |

## `worker-client.test.js`

用假 Worker 代替真实识别线程。启动时主线程把已经下载好的 OpenCV、ORT WASM 和模型字节交给 Worker。主线程发出识别任务后发送取消，Worker 回 `cancelled` 时，这次识别的 Promise 应被拒绝。

| 用例 | 界面 | 状态 | 触发事件 | 预期响应 |
| --- | --- | --- | --- | --- |
| posts a cancel message and rejects the running recognition | 无界面 | 识别任务已发给假 Worker | 调用取消，假 Worker 回报已取消 | 初始化消息带上 OpenCV WASM、ORT WASM 和模型字节。主线程发出 cancel 消息，这次识别以取消结束 |

## `runtime-assets.test.js`

模拟运行时文件和 `icons` 目录下全部文件的分块下载。同一轮加载里每个文件只请求一次，进度按已收到的字节增加，结束时已下载字节等于总字节。模型请求如果先遇到网络错误，会再拉一次，已经成功的 `opencv.js` 不会重拉。

| 用例 | 界面 | 状态 | 触发事件 | 预期响应 |
| --- | --- | --- | --- | --- |
| downloads each runtime file once and reports byte progress | 无界面 | 运行时文件尚未下载 | 连续两次开始加载，并订阅进度 | `opencv.js`、`opencv_js.wasm`、ORT WASM、模型和 `icons` 下每个文件各请求一次，中途进度大于 0 且小于总量，结束时进度走完 |
| retries a file after a network error and keeps finished downloads | 无界面 | 模型第一次请求抛出 `network error` | 开始加载运行时文件 | 模型请求两次后成功，`opencv.js` 只请求一次，返回的模型字节完整 |

## `press.test.js`

检查按下变暗：指针移出按钮范围后，按下状态取消。

| 用例 | 界面 | 状态 | 触发事件 | 预期响应 |
| --- | --- | --- | --- | --- |
| clears the pressed state when the pointer leaves the button | 无界面 | 按钮处于按下 | 指针移到按钮外面 | 按下状态取消 |

## `App.test.js`

从首页进入拍照页，再从拍照页左下角选相册图。结果页用一个只带返回按钮的替身，不创建三维场景。摄像头同样用假视频流。

| 用例 | 界面 | 状态 | 触发事件 | 预期响应 |
| --- | --- | --- | --- | --- |
| opens the live camera from the home page | 首页 | 模型和摄像头接口已就绪 | 点开始检测 | 进入拍照取景，按钮是拍照 |
| returns from the camera confirm page to the live camera | 拍照确认 | 拍照后检测框已显示 | 点返回 | 回到取景，不回首页 |
| returns from the result page to the album confirm page | 结果页 | 相册识别成功，结果页已打开 | 点返回 | 关掉结果页，回到确认页，按钮是确认 |
