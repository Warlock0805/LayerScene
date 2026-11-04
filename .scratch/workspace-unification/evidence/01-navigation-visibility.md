# 01 导航可见性与选择上下文补充验证

## 范围

基于固定集成提交 `4475894e80e172be7736a3be4264300158bbd681`，在独立工作树 `E:/LayerScene/.scratch/worktrees/unification-01-navigation` 实施。对应规格 U14、U15；01 原有关闭记录保留。

六功能唯一导航位于左栏首部，保持在页面与图层滚动区之外。页面列表、排序、创建、导入、删除及恢复和图层工具位于下方同一可聚焦滚动区域；原控件 ID、列表绑定、功能导航键盘处理及返回规则沿用。选择完成后刷新工作台上下文，使用当前工程、页面、原图和实际选中对象。

## 已观察的基线

主代理于固定产品地址实测当前原工程有 9 页；1280×720 视口中，导航 top=672、bottom=1010、height=338，父滚动区 scrollTop=179、scrollHeight=1466、clientHeight=604。该事实由主代理提供，截图位于外部共享输出目录 `unification-navigation-position.png`，本工作树未访问用户工程。

真实编辑器＋HTTP 临时工程测试在修改前复现：点击图层后 `aria-pressed=true`，工作台仍显示“已选 0 个对象”；预期“已选 1 个对象”的断言失败。

## 红绿与回归

测试边界为已确认的真实编辑器模块 → 真实 HTTP 工程服务 → 可见上下文、选择和工程状态。自动化服务使用 `listen(0)` 和自动清理的临时工程，外部提交采用受控记录。

```text
node --test --test-name-pattern="图层选择与清空即时更新工作台目标" test/editor/workflow-workspace.test.js
修改前：tests 1 / pass 0 / fail 1
修改后：tests 1 / pass 1 / fail 0
```

该行为测试验证单选、多选和清空即时显示 1、2、0，工程、页面和原图归属保持，功能面板保留，外部提交为 0。现有跨页版本定位场景补充验证“详情页 · 已选 1 个对象”，与实际选择一致。

```text
node --test test/editor/workflow-workspace.test.js test/editor/canvas-workbench.test.js test/editor/page-sorting.test.js test/editor/version-sync.test.js
tests 49 / pass 49 / fail 0
```

回归覆盖六功能唯一入口、查看与返回、键盘焦点、原图复用、选择与草稿、画布视图、保存重开、页面自然排序与 ID 对应、跨页版本定位、同步冻结成员、布局与素材保护。布局结构检查确认导航为左栏第一项，页面与图层及页面管理控件均处于下方滚动区域。

现有 Git 钩子配置为 `E:/LayerScene/.git/layerscene-hooks`。源码保留原有行尾，使用 `git -c core.whitespace=cr-at-eol diff --check` 核对改动空白。

## 主代理待核对

本补修未启动产品服务或浏览器。合入后由主代理在 `http://127.0.0.1:4325/` 使用当前多页工程与常用 1280×720、较小 1024×768 视口实际核对：六入口完整可见；滚动下方区域可访问全部页面、创建／导入／排序／删除与图层；方向键、Home／End、Tab、Escape 及返回焦点正确；普通图层选择和跨页版本定位后上下文立即一致。自动化 DOM 边界不提供 CSS 尺寸和真实浏览器滚动结论。

## 分析缺图引导的页面归属

基于导航补修提交 `4ff3a8079fb343e9d636b03c248fc4ebf5244391`，将组件分析的缺图引导保留在分析面板内。公共入口只为截图创作显示既有全局选图提示；分析入口使用面板随当前页面更新的图片状态。

真实编辑器＋HTTP 测试先通过页面管理创建有图页并上传原图，再在空白页打开分析、切到有图页重新打开分析。修改前面板已显示有图页原图，而顶部仍显示空白页的选图提示，断言失败；修改后通过。随后上传无效 PNG，真实 HTTP 校验失败仍显示全局错误，重新打开分析继续保留该错误。整个行为场景外部提交为 0。

```text
node --test --test-name-pattern="分析缺图引导归属当前页面" test/editor/workflow-workspace.test.js
修改前：tests 1 / pass 0 / fail 1
修改后：tests 1 / pass 1 / fail 0
```

该补修只调整 `startEntry()` 缺图分支的一处提示条件；批次与逐图设置接线沿用原接口。主代理继续在最终集成版本核对空白页 → 批次 → 本图分析设置的实际提示归属。

```text
node --test test/editor/workflow-workspace.test.js test/editor/batch-component-production.test.js
tests 39 / pass 39 / fail 0
```

## root 产品浏览器复验

稳定 `e1af3c6` 的固定4325产品，普通1280×720和较小1024×768窗口：六个主功能均固定可见，“页面与图层”独立滚动，滚到末端不带走导航。原有工程只观察导航与选择，未改数据；当时9个活动页面。选择实际图层与跨页版本定位后，顶部选中数量立即与当前页面相符。稳定 `863592c` 在独立批量副本复验空页→批次→b来源设置，缺图提示未滞留。

截图：[普通窗口](screenshots/01-fixed-navigation-multiple-pages-normal.png)、[小窗口分析](screenshots/01-fixed-navigation-analysis-1024.png)。
