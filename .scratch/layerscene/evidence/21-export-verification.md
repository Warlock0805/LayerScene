# 当前页导出验证记录

当前导出、真实编辑器面板、本机 Edge 绘制、装配、正式风格、画布及 HTTP 交叉验证共 51 项通过，0 失败、0 跳过。测试工程使用临时目录与 `listen(0)`，实际外部聊天及生图采用受控依赖。

## 代码与命令

- 功能提交：`1111c43`；合入集成 `737ebd4` 的提交：`b788fdc`。
- 当前代码另含 generic 字体与当前清单质量范围修复，以包含本记录的来源提交为准。
- 最新集成包含正式风格功能 `19ffd41`；已保留导出与定稿两个顶部入口、面板生命周期、静态资源和公共服务接线。
- 当前交叉验证命令：`node --test test/editor/page-export.test.js test/editor/export-browser.test.js test/editor/export-panel.test.js test/editor/scene-assembly.test.js test/editor/style-versions.test.js test/editor/canvas-workbench.test.js test/editor/http.test.js`。
- 当前交叉验证完整输出：`21-export-integration.log`，51 项全部通过，耗时 11041.9529 ms。
- 当前增量命令：`node --test test/editor/page-export.test.js test/editor/export-browser.test.js test/editor/export-panel.test.js test/editor/scene-assembly.test.js`。
- 当前增量原始输出：`21-export-targeted.log`，22 项全部通过。
- `b788fdc` 启动的第二轮全仓 `node --test`：123 项全部通过，0 跳过，耗时 252453.9292 ms。该全仓结果绑定 `b788fdc`，字体与质量范围修复后的当前代码由上述增量与交叉验证覆盖。
- 第二轮全仓的实际尾部输出：`21-export-regression-tail.log`。该文件从“合格版本只替换冻结实例”开始保存，含最终完整汇总，属于尾部日志。

## 实际浏览器证据

使用已安装的本机 Edge，启动独立临时用户目录与临时调试端口，打开临时测试工程服务。经真实顶部导出入口产生 PNG，再从交付入口读取并检查。

- 空白像素为 `[0,0,0,0]`；红图指定内部像素为 `[255,0,0,255]`。
- 蓝图以 90° 旋转后，在独立预期位置为 `[0,0,255,255]`，越出其旋转显示框的位置保持透明。
- 重叠位置由前景蓝图覆盖红图；隐藏的整屏图片不遮住当前页面。
- 普通文字实际绘制为绿色；20px `monospace` 的 `iiii` 维持四个约 12px 字格的范围，并与真实编辑器 DOM 的 CDP 截图字形范围比较，误差不超过 1 像素。generic 字体名称保留裸值，具名字体名称按 CSS 字符串引用。
- 从真实交付链接下载的原图，与测试输入 PNG 逐字节一致。返回画布后原图层仍被选中。

公共工程边界另验证 SHA-256、坐标原点与单位、层级、分组、文字样式、艺术字归属、五列清单、损坏素材、字体报告、已有交付保护、路径限制和迟到编辑。

当前清单质量回归通过公共入口执行清单修订、新批次明确关联、装配与布局审核。旧清单的未完成批次保留在 `quality.assembly`，当前缺件与合格结论仅使用当前清单的相关批次；`currentBatchIds` 明确范围。

## 首轮全仓观察

首轮 `node --test`：123 项，122 通过、1 失败。失败发生在既有画布夹具第一次读取编辑器 HTML，原始堆栈如下：

```text
test at test\\editor\\canvas-workbench.test.js:42:1
用户可临时展开清单宽视图，收回或重开面板仍保留原画布及输入
[TypeError [Error]: fetch failed] {
  [cause]: Error: bad port
      at makeNetworkError (node:internal/deps/undici/undici:11898:35)
      at mainFetch (node:internal/deps/undici/undici:13280:22)
      at fetching (node:internal/deps/undici/undici:13267:7)
      at fetch (node:internal/deps/undici/undici:13131:20)
      at fetch (node:internal/deps/undici/undici:17998:10)
      at fetch (node:internal/bootstrap/web/exposed-window-or-worker:83:12)
      at openEditorPage (file:///E:/LayerScene/.worktrees/21-export/test-support/editor-page.js:32:26)
      at fixture (file:///E:/LayerScene/.worktrees/21-export/test/editor/canvas-workbench.test.js:20:71)
      at process.processTicksAndRejections (node:internal/process/task_queues:104:5)
      at async TestContext.<anonymous> (file:///E:/LayerScene/.worktrees/21-export/test/editor/canvas-workbench.test.js:43:16)
}
```

夹具使用 `server.listen(0,'127.0.0.1')`，实际主机为 `127.0.0.1`；原日志没有记录分配的数字端口，端口值未捕获。当前安装 Node 的内置 Undici 源码中，`requestBadPort(request) === "blocked"` 分支产生 `makeNetworkError("bad port")`。这是错误分支的本机代码证据，不能补全未记录的实际端口。既有画布 16 项独立复核通过，第二轮全仓通过；首轮观察保留。

## 产品验收边界

统一产品地址为 `http://127.0.0.1:4325/`，由主代理维护。当前验证不读取生产 `.runtime` 工程，也不启动产品服务。实际制作工程仍需在该地址核对范围、质量、交付文件、真实组件与文字的整屏外观、原始 PNG 摘要及 alpha、布局关系、依赖定位、失败恢复及返回原页面选择。任务 21 保留待实际验收状态。
