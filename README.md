# Pool

面向手机浏览器的台球识别应用。拍照或选图后找出台面和球，再用三维球桌展示。纯前端，部署在 GitHub Pages。

```bash
npm install
npm run dev
npm test
npm run build
```

## 目录

- `src/flow/`：流程状态表（`machine.js`）和每个状态下控件的样子（`view.js`）。
- `src/runtime/`：资源下载、后台识别线程和可整体取消的任务。
- `src/detect/`：检测算法，只在后台线程运行。对外接口是 `index.js` 里的 `locateTable` 和 `recognizeBalls`。
- `src/ui/`：页面、组件、摄像头和动画时长（`motion.js`）。
- `src/scene/`：三维球桌和镜头动画，进入拍照页后才加载。
- `src/test/`：单元测试和界面流程测试。

## 主要规则

- **流程**：`home → camera → locating → entering → adjust → detecting → revealing → result`。拖动和旋转是 `adjust` 的两个分支。检测框是否合法、是否处于重试是两个附加标记。
- **返回**：取景回首页；找台面和调整回取景；检测、完成动画和结果回调整。返回键随时可用。
- **控件**：组件只按 `deriveView` 的结果显示。亮着的按钮一定能点，动画中的按钮不能点。
- **取消**：一次拍照、旋转或检测对应一个 `createTask()`。返回时取消整组，之后到达的结果一律丢弃。
- **加载**：打开首页就开始下载。小文件并行，两个大 WASM 依次下载，每个文件最多尝试 4 次。下载结果写入 Cache Storage，下次打开直接读取。字节直接转交给后台线程，线程崩溃后下次自动重建。
- **检测框**：界面和算法接口都用四个角点 `[[x, y], ...]`。找不到台面时用整张图。
- **绘制**：检测框只在变化时重绘，三维场景静止时停止渲染。

## 测试

`npm test` 使用模拟的摄像头、识别接口和三维场景。`src/test/baseline.json` 记录了本地 `public/test` 两张图的检测框、球位和相机位姿，改动算法后可在浏览器控制台运行下面的代码核对：

```js
await (await import('/src/test/check-baseline.js')).checkBaseline()
```
