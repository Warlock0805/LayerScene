# 工程删除与文件夹可见性验收

日期：2026-11-03。产品地址：http://127.0.0.1:4325/。

## 交付

- 普通工程删除与已删除工程永久清除分别使用居中模态弹窗，背景不可交互，取消/Esc返回，焦点保持。已删除工程提供红色删除按钮及明确不可恢复提示。
- 永久清除核对已删除状态、修订及明确确认，将指定工程移入根目录内唯一待清除目录，再核对真实路径并清除。独立备份、其他工程和Codex聊天保留。目标已有冲突文件时保护原文件；未完成清除保留重试入口，重复原操作幂等。
- 删除被阻塞时列页面、类别与原因，并直达原工程对应工作区核对。已完成组件的排队镜像不误拦截。unknown表示原提交或处理结果尚未确认，不代表一定在生图；不改写原结果、不重派发或追加调用。
- Windows资源管理器以明确可见方式独立启动，路径规范化为原生绝对路径。隐藏的PowerShell仅做只读核验，两个独立核验均找到目标目录的可见窗口才返回已打开。无窗口及启动异常返回失败。

## 回归

命令：node --test --test-force-exit test/editor/project-reference-deletion.test.js test/editor/local-folders.test.js test/editor/conversation-bindings.test.js test/editor/host-routing.test.js test/editor/portable-project.test.js

最终源码64/64通过，0失败。测试使用临时目录和随机端口，目录进程边界受控。新增用例验证弹窗、具体任务入口、已完成镜像、永久清除及独立备份、目录冲突、清除失败重试、确认/修订保护、不可恢复和两次可见窗口回执。原HTTP权限、工程聊天归属和完整备份继续通过。

## 实际运行

在固定4325保存现有工程后同址更新。实际普通删除弹窗出现、背景隔离、Esc取消有效；工程“测试一下”的原组件分析等待响应超时，弹窗准确显示“页面1 · 组件分析：提交或处理结果尚未确认”，打开工程核对任务进入连续创作面板并显示原超时提示。未重发该请求。

已删除样本显示红色删除按钮，点击出现永久删除弹窗，内容明确全部工程文件不可恢复、独立备份与聊天保留；取消后原工程仍保留。永久清除完整执行使用临时工程HTTP与真实前端模块验证，没有永久删除用户现有工程。

两个文件夹按钮实际点击后，经Windows原生窗口可见性核对，工程根目录与备份目录均保持可见。成功不是仅以spawn或启动回执判断；原路径经正常资源管理器打开，后台核验不操作其他窗口。

证据目录：C:/Users/Administrator/.codex/visualizations/2026/10/30/01a18b5e-80fa-7bb1-8a3f-2d5ebe268797/project-delete-dialogs/

- delete-modal.png / .ax.txt：居中删除弹窗。
- delete-specific-task.png / .ax.txt：原工程具体阻塞项。
- trash-red-delete.png：红色删除入口。
- permanent-delete-modal.png / .ax.txt：不可恢复提示与取消。
- folders-opened.png / .ax.txt：最终网页打开目录反馈。
- visible-folder-windows.json：独立Windows API核对两个实际窗口可见。
- pending-before.json：原任务只读概况。
- preservation.json、preservation-verified.json：13工程和40张登记原图的升级前后逐项摘要一致。用户DOCX摘要保持49AA86A592C981EC3A80DE26F23B56C6702F151E03B2EBACC806F7E0AE49D825。

新增图片调用0、新聊天0。未把未知请求改为成功，也未借用预算继续生成。
