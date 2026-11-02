# 重新设计页面实际验收

日期：2026-11-01。产品地址：http://127.0.0.1:4325/。业务提交：ba959196；集成分支：integration/layerscene。验收由root依用户对测试选稿、边界和审核的委托执行。

## 结果与范围

工程d3ba385f-f495-4979-9cc4-176c847df3a2修订235，现有7页、5个素材版本。重新设计页334d4bf2-5dbb-4b0e-9339-6de8f4b25cbd已明确采用，保留三件具体合格图片及三项独立文字。原奖励页及其余四个既有页面深比较完全一致，正式风格v1、素材版本和原视觉调用记录不变。六件制作任务仅recovery.checkedAt更新，除此之外与升级前快照相同。没有创建组件制作批准、任务、账本或新增图片调用。

用户实际选择候选733f1077，要求0次新增调用继续。原整体视觉稿1254×1254 SHA256为3bd4499cd0ea3b2b53f080a6e65b9f6367eb72ef9cb82f1fb2cf3cda1d8402b5。已实际view_image观察并核对，按black-white-pair-ui-assets及component-identification编制严格五列清单和独立观察旁表；请求2d7bbb75实际同聊天认证回写HTTP200/applied。重复同回写没有新增清单、页面或调用。清单版本5、摘要063652ebe1607824206d823aaf9ed5763ef6076d8f9157422a50223241913ada。

## 用户可见链路

1. 重新设计侧栏对照内容、实际选稿、确认三件对应关系；三项普通文字保留独立。
2. 当前清单卡片逐件展开“选择已有合格素材 · 0次新增调用”，明确选择具体版本，保存造型、功能、固定内容、颜色、材质、状态和实际依据。刷新后三件选择和依据仍在。
3. 主操作明确显示“装配已有素材 · 3件图片 · 0次新增调用”。实际点击后建立qualified-version批次f3032105-42ca-4438-98a1-0ff63f786130，仍提示待观察、登记装配和布局审核；没有把排队或复用选择当作成品。
4. 实际核对源图和三个原PNG的主体、透明留白与内部比例，分别登记原图观察框和交付placement。第一份方案缺少显式创建图片标识，实际只形成三文字并显示partial；原方案保留。修订方案1743a43340289fcc1c0848d186a64ddd08d644198dce2a68a432e2e4afd636c5对三张新图片使用restoreMissing:true，并冻结已有三个文字对象，形成六层。期间旧方案回放幂等，没有重复对象。
5. 实际查看整屏：深棕标题在木牌上方两绳之间，100居木面中央，领取底板及独立文案在木牌下方；孔洞透景、绳索止于顶边、层次清楚。三件既有原版的较高木牌、木板数量、背景房屋植物分布和金黄木纹与新视觉稿不同，按用户确认的0调用复用范围接受；字体为本机已安装字体近似，不声明逐像素复刻。
6. 双击标题改为奖励预览，撤销、恢复、再撤销至奖励展示；木牌X72改73并撤销至72。保存刷新后六层、具体版本、文字效果、布局保持。整屏实际审核后明确采用新的分层版本。
7. “查看原页面”返回原奖励页，已校准文字效果及原布局保持。“恢复原内容为独立版本”产生新页6f4965ac-e978-4a39-a580-4f2bf119801a，六个对象ID全新，其内容、版本、布局和样式与原冻结sourcePage一致；它恢复冻结时的普通文字样式，不覆盖当前原页面的后续文字效果。返回新分层页、保存重开均有效。
8. 顶部导出实际成功，状态“组件与布局已合格”，返回画布有效。独立交付387febce-0358-468b-af78-ab57207ba431对应修订235和实际布局审核摘要49bd82406b533678d03b8146ac6b1c8820b27d6d175bf54594adcde39a7aa15e。

## 实际显示框

|层|内容|位置与显示尺寸|具体原版|
|---|---|---|---|
|1|庭院背景|0,0 / 512×512|39b2bad2-425b-43f8-9ebf-e71266158d08|
|2|双孔悬绳木牌|72,0 / 368×359.59022852639873|c654a665-91e2-4cae-aac6-6d09cb242cef|
|3|金黄底板|121,386 / 270×95.11363636363636|ec43b402-8b29-432c-8340-7c30fe1bf4c8|
|4|奖励展示|142,22 / 228×58|Noto Sans SC 46 / 900 / 深棕|
|5|100|170,188 / 172×84|Arial Black 76 / 900 / 米黄渐变、描边、投影|
|6|领取|160,409 / 192×56|Noto Sans SC 42 / 900 / 深棕|

所有旋转为0。木牌及底板显示尺寸保持各自原PNG内部比例；source参考框不作交付显示框。

## 交付核对

已实际view_image查看导出preview.png，512×512整屏外观与新画布一致。预览SHA256：a3931077a86c36c865488f2d916635da4b8e8310c47cd56c499c5d8e9e4a6d15。布局JSON、五列清单及三张原PNG均与manifest摘要相符；三PNG逐字节等于工程原文件，未裁剪、缩放或重编码原件。普通文字内容和渐变、描边、阴影随布局交付，预览独立合成。

本机交付：E:/LayerScene/.runtime/editor-projects/d3ba385f-f495-4979-9cc4-176c847df3a2/exports/387febce-0358-468b-af78-ab57207ba431/。

独立证据位于C:/Users/Administrator/.codex/visualizations/2026/10/30/01a18b5e-80fa-7bb1-8a3f-2d5ebe268797/：redesign20-final-verification.json、redesign20-final-page.json、redesign20-reference-hashes.json、redesign20-callback-idempotence.json、redesign20-frozen-assembly-plan-v2.json；截图layerscene-redesign-zero-call-scope.png、layerscene-redesign-six-layers.png、layerscene-redesign-reopened.png、layerscene-redesign-original-preserved.png、layerscene-redesign-restored-copy.png、layerscene-redesign-export-completed.png及layerscene-redesign-final-canvas.png。升级前七份工程快照在pre-reuse-choice-upgrade/。

## 验证边界

当前原生参考分析收件及认证回写、已有原图、真实画布编辑和导出均有实际证据；本次0调用，不借受控测试证明新增生图质量。错误状态、混合范围、失效复用及迟到保护由独立临时工程的确定性测试覆盖。迁移源目录不可访问场景仅对临时源工程实际移动复验，未移动用户源工程。原生文件选择器和长消息文件方案的新原生收件仍未实测，沿用既有接线与受控验证边界。
