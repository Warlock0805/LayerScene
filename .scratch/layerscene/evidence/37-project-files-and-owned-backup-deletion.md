# 37：工程文件对应展示与关联备份清理验收

日期：2026-11-03。产品地址：http://127.0.0.1:4325/。

## 交付行为

工程列表名称下显示实际目录及project.json相对位置，正常与已删除工程一致，操作按钮保持靠右。永久删除弹窗新增默认未勾选的关联备份清理选项；未勾选保留备份，勾选仅处理当前.backups中source.projectId属于所选工程且容器摘要有效的档案。按文件原字节摘要冻结删除范围，失败后保留原范围，不扩大到后来新增备份。

## 自动验证

五组相关测试共68/68通过：project-reference-deletion、local-folders、portable-project、conversation-bindings、host-routing。调整具体错误提示后，删除专项12/12再次通过。JavaScript语法与git diff --check通过。

临时目录验证同名工程、重命名备份、未勾选保留、勾选定向清理、其他工程和归属不明文件保留、匹配备份摘要损坏阻断、删除输入类型检查、重复请求幂等、冻结范围重试、文件变更保护及目录junction拒绝。完整永久清除仅在临时测试工程执行。

## 实际界面

复用4325现有页，核对12个原工程的文件位置及按钮对齐。新建空白验收工程“备份清理选项 · 验收37”（9368f1a8-bd9a-44ba-b318-465fa98af52e），执行可恢复删除；打开永久删除弹窗，实际确认默认未勾选、可勾选、取消后重新打开恢复未勾选。实际产品未点击最终永久删除，验收空工程保留于已删除工程，可恢复；图片与聊天调用0。

画面与AX证据目录：C:/Users/Administrator/.codex/visualizations/2026/10/30/01a18b5e-80fa-7bb1-8a3f-2d5ebe268797/project-backup-cleanup/，包括project-file-names.png、backup-delete-option.png及对应.ax.txt。

## 原数据

升级前保存并留存原12工程JSON快照，原38张登记PNG与1份已有备份在验收后逐项核对SHA-256一致。preservation-verified.json与backup-preservation-verified.json记录结果。用户既有docs/叠境操作流程说明.docx保持原SHA-256：49aa86a592c981ec3a80de26f23b56c6702f151e03b2ebacc806f7e0ae49d825。
