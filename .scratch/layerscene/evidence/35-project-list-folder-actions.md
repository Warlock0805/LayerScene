# 工程列表与本机文件夹入口验收

日期：2026-11-03。产品地址：http://127.0.0.1:4325/。

## 行为

工程名称占用左侧可伸缩区域，打开与删除按钮保持右侧固定列；长名称换行。打开本地工程标题后提供打开工程文件夹、打开备份文件夹。目录目标来自当前服务根目录，不接受网页传入路径。

默认工程目录：E:/LayerScene/.runtime/editor-projects；备份目录：该目录下.backups。完整备份接口在返回同一档案前先保留本机副本，浏览器仍提供下载。既有下载另存文件保持原位置。系统打开失败和本地备份写入失败均有具体反馈。

## 自动化

运行 node --test --test-force-exit test/editor/local-folders.test.js test/editor/portable-project.test.js test/editor/project-reference-deletion.test.js test/editor/http.test.js。

24/24通过，0失败。覆盖固定目标、拒绝任意路径、未认证与错误来源、打开失败重试、备份目录写入失败保护、同一档案本地保留及导入、原备份和删除恢复兼容。系统文件管理器调用使用受控边界，临时HTTP使用随机端口。

## 实际页面与产物

在固定4325同址升级前保存现有工程。真实浏览器查看并保存新列表；12行按钮的打开X均为904.8125、删除X均为974.8125，名称区域右边界892.8125，无重叠。标题后的两个按钮实际调用默认Windows系统打开边界，页面分别显示已请求打开工程/备份文件夹。系统窗口内容未自动化读取，页面不宣称已核验窗口加载。

从图层组织验收05进入备份与恢复，实际点击保存并准备完整备份。下载入口名称与本机保留档案一致：LayerScene-4789e62b-c732-4def-9de0-4901423af740.layerscene.json。档案包含project.json及一张原PNG，整体摘要5288e4c3092990ba36d80dc14d65899b106747fb0d92628049e3b9d0cfb91b33，内部文件摘要逐项通过；返回工程列表有效。

升级前后13个工程JSON及40张登记图片原字节摘要一致，包含已删除的独立验收工程；新增图片与聊天0。原用户DOCX保持原字节。

证据目录：C:/Users/Administrator/.codex/visualizations/2026/10/30/01a18b5e-80fa-7bb1-8a3f-2d5ebe268797/project-folder-actions/

- project-list-folders.png / .ax.txt：列表、新按钮和系统打开反馈。
- row-alignment.json：实际DOM按钮与名称边界。
- backup-ready.png / .ax.txt：本机保留与下载入口。
- backup-verification.json：实际档案摘要和内容验证。
- preservation.json、preservation-verified.json：升级前后保全核对。
