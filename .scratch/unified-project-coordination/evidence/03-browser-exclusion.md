# 浏览器普通文字排除证据往返

2026-11-07，基线为实际集成 `cf672ac`，包含 `1fc81a7`。范围为组件清单表单的普通文字记录序列化及对应浏览器边界测试。

## 行为

浏览器表单在 `content`、`classification`、`owner` 均保持原值时，保留该条 `ordinaryTexts.exclusion` 及完整来源标识、源图 SHA-256、成员、类别和观察依据。用户可直接审阅制作，也可修改其他组件清单字段并保存，原普通文字有效观察持续保留。

实际文案或分类、归属改变时，不把原分类排除观察提交给新值；服务继续按当前文字核验排除依据。已有原文字、原来源观察及清单版本受到保护。

## TDD 与验证

- Red：使用全部真实编辑器模块和临时 HTTP 服务载入有效分类排除清单，未编辑直接点击制作，明确复现“存在尚未保存的组件修订，请先保存清单”。
- Green：相同操作产生一份原制作批准且不改清单 digest；随后修改组件名称并保存，普通文字及排除协议逐字段保留。
- 负例：改变实际文字或固定/动态分类后，保存要求重新提供明确排除依据；旧清单版本、普通文字与源观察保持。
- `node --test --test-concurrency=1 test/editor/reference-planning.test.js test/editor/component-production-workflow.test.js`：**27/27，正常退出 0**，原始日志为 [03-browser-exclusion-tests.txt](03-browser-exclusion-tests.txt)。

测试只使用独立临时工程和 `listen(0)`，未启动产品服务或调用图片工具。真实浏览器复核由主代理在统一产品地址继续。
