# 冻结样本的 Git 检出字节保护

日期：2026-11-07。基线与交付前同步尖端：`cdb07e0297f5a3da4bd2b24e5bc71611f5ec85d3`。

`.gitattributes` 对 `/.scratch/unified-project-coordination/samples/**` 使用 `-text`，使冻结样本、清单、批准和确认回执在 Windows 新工作树中保持仓库原字节。规则只覆盖该样本目录，既有工作流资源规则保持。

## 真实 Git 红绿验证

可复验脚本：[sample-byte-checkout.test.mjs](sample-byte-checkout.test.mjs)。运行：

```text
node --test .scratch/unified-project-coordination/evidence/sample-byte-checkout.test.mjs
```

脚本将当前 HEAD 的 20 个样本原 blob 和当前 `.gitattributes` 装入独立临时 Git 仓库，启用 `core.autocrlf=true`，通过实际 `checkout-index` 检出，再逐文件比较原字节。主仓库的索引、样本文件和产品服务保持。

修改前，样本的 text 属性为 unspecified，真实检出改变了 14 个文本文件的字节。例如：

| 文件 | HEAD 原字节 SHA-256 | 旧属性下检出 SHA-256 |
| --- | --- | --- |
| `samples/confirmation-receipt.json` | `d43505c8fcb216863f0d0777786fb58d7f0c1e7ca469a46522cac098b2c774f3` | `3b0b2757eb68bfcf6c2d8645b691602bd963fa057b28dbb170672b16da8b1452` |
| `samples/amber(组件列表).md` | `8e9792e677ee83e76efdd2f770cdfdd996023e99954696e4282988e820a1a6b4` | `e60a0caaf63c8beb8d086a5eba2e4ee02cb9a01dd0cdade0ba43a84638570a97` |

加入目录属性后，测试通过：

```text
sampleFiles: 20
changedFiles: []
byteIdenticalFiles: 20
verifiedReceipts: 3
verifiedListBindings: 5
tests 1 / pass 1 / fail 0
```

3 份确认回执的 `receipt_sha256`、`batch_scope_sha256` 及 5 条清单 SHA-256 绑定均使用原声明验证通过，样本 blob、回执和声明摘要保持原值。新规则不会重写已经存在的工作区文件；按旧属性产生的 CRLF 检出仍保留原工作区字节。

交付只修改 `.gitattributes` 并新增本证据及复验脚本；样本目录与 `resources/` 的暂存差异为空。临时 Git 验收没有创建提交、启动产品、调用图片或启动独立 Codex 环境。
