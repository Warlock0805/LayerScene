# 零图片调用的职责协调演示契约

核对日期：2026-11-06。只读核对集成源码：`d3d498a3b2414c7a0603d964e7af54c315f79e2b`。本说明不代表已经向真实宿主提交或通过验收。

## 固定目标与入口

- 工程：`82304035-e1f4-4d1d-9503-f25d275c85c3`。
- 新页面：`a0e6f8fe-e37e-43fd-9813-166284704c12`，640×480。
- C01 主框具体版本：`ecc29e7a-d658-4925-99b6-98f7ab12c7b8`。
- C02 角色框具体版本：`ee73bb7d-361a-4816-b179-b950204f8807`。
- 独立普通文字仅为“宿主接入核验”“继续编辑”。
- 产品入口：`http://127.0.0.1:4325/`，选择上述新页，使用当前页组件制作与装配工作区。

最短正式链路为：当前页 `continuous-analysis` → 职责聊天实际观察并认证回写新清单 → 两次 `continuous-reuse` 选择具体原版本 → `continuous-create` 的新增额度为 0 → 自动 `page-closeout` 请求 → 职责协调者观察并回写完整布局 → 服务装配 → 新一轮 `page-closeout` 请求实际审核装配后的整屏 → 保存、重开与交付核对。

组件分析虽使用 `/api/planning-codex` 命名空间，服务实际将它路由至 `editing`，即组件制作职责。单有界面设计职责 `planning` 绑定不能替代该归属。应待组件制作正式关联成立后提交；不要以临时 threadId、旧恢复凭据或代理转述替代正式绑定。

以下 `P`、`PAGE` 分别指上述固定工程和新页面。`R` 指通过正式工程读取接口确认仍存在、可读且摘要正确的恢复工程参考对象；`D`、`S` 分别指本次分析后的当前页清单与当前页状态。符号表示从真实接口返回读取的字段，不是要求填造标识、摘要或观察内容。

## 参考与新页清单

先通过 `GET /api/projects/P` 查看 `referencePlanning.references`，选择恢复工程中真实存在的原 source reference；以 `GET /api/projects/P/references/R.id` 查看实际 PNG。服务准备新请求时会通过 `requestArtifact` / `freshReference` 校验并解析恢复副本中的真实图片位置。不要修改恢复记录的路径，不要使用原工程目录中的旧绝对路径作为新来源。

已有恢复 reference 可直接用于新页，不必为了取得新 ID 再上传一次。如果缺少合法 reference，正式上传入口是 `POST /api/projects/P/references`，正文为 `{name,role:'structure',png:完整PNG原字节的base64}`；它保存参考，不创建组件版本或画布层。上传文件必须确实是获准输入。

原 source 可以支持本次**新技术演示**清单，但它只提供可观察的两框及风格资料，不自动成为 640×480 新排版的现成视觉稿。本次要求须明确是使用两件已有美术构建一个新演示界面，普通文字采用两条新文案；这与恢复原整屏功能和全部原文字是不同的验收对象。

正式分析操作：

```js
POST /api/projects/P/continuous-analysis
{
  pageId: PAGE,
  referenceIds: [R.id],
  visualBasis: {mode:'uploaded', referenceId:R.id},
  instructions: '在640×480新页面制作零生图宿主接入技术演示。实际观察参考与两件指定合格PNG，仅复用主框和角色框；普通文字为宿主接入核验、继续编辑，各建独立可编辑层。新页按本次演示要求设计布局；原页面和原素材保持原状。'
}
```

新 `pageId` 是隔离关键：`previousDraft`、`pageDraft` 与分析版本均按 `basis.pageId` 和界面版本过滤，原恢复页的十四条文字不会自动并入新页。不要重用原页 `draft.digest`、旧分析 `requestId` 或从工程全局 `referencePlanning.draft` 不加页面条件地取清单。返回后用 `GET /api/projects/P/continuous-state/PAGE` 读取本页 `D=draft` 与 `S=state`，核对 `D.basis.pageId===PAGE` 且仅有两条目标普通文字。

分析由接收原信封的组件制作协调聊天完成；使用信封的 `callback.url`、原 `requestId`、原 `targetThreadId`、实际回复来源和该请求认证凭据回写。`result` 至少为：

```js
{
  projectId:P, pageId:PAGE, inputDigest:context.inputDigest,
  rows:[
    {id:'C01',name:'主框',description:'实际主框边界与包含内容；排除宿主接入核验、继续编辑',outputType:'透明PNG',englishName:'main-frame'},
    {id:'C02',name:'角色框',description:'实际角色框边界与包含内容；排除宿主接入核验、继续编辑',outputType:'透明PNG',englishName:'character-frame'}
  ],
  ordinaryTexts:[
    {content:'宿主接入核验',classification:'fixed',owner:'独立文字层'},
    {content:'继续编辑',classification:'fixed',owner:'独立文字层'}
  ],
  artworkTexts:[],completions:[],ambiguities:[],
  visualNotes:'原图实际观察、新技术演示范围及目标排版设计依据'
}
```

上面描述中的“实际”必须替换为观察所得内容；`outputType` 必须与各自候选的 `sourceSpecification.outputType` 一致，否则复用兼容检查拒绝。不能只为了使用某版本而改错规格。`observations` 可随实际看图补充原图像素坐标的成员框；全复用成员不强制先有生产观察，但缺少的真实布局观察仍须在收尾补足。

## 两件 archived-qualified 的正式复用

在 `continuous-state/PAGE` 的 `reuseCandidates` 中分别按两个固定 `versionId` 找候选。`sourceComponentId` 是原组件实际标识，不能填目标清单行号 C01/C02；`sha256` 是候选 PNG 的摘要，不能填参考图摘要。

每件从当前状态读取 `S.pageDigest`，分别调用：

```js
POST /api/projects/P/continuous-reuse
{
  pageId:PAGE, listDigest:D.digest, pageDigest:S.pageDigest,
  componentId:'C01',
  sourceComponentId:candidateForMain.sourceComponentId,
  versionId:'ecc29e7a-d658-4925-99b6-98f7ab12c7b8',
  sha256:candidateForMain.sha256,
  assessment:'按实际PNG逐项说明造型、功能、固定内容、颜色、材质和状态为何适合本次主框；普通文字保持独立'
}
```

C02 使用目标 `componentId:'C02'`、具体版本 `ee73bb7d-361a-4816-b179-b950204f8807` 及该候选自己的 `sourceComponentId`、`sha256` 和实际六项适配依据。`assessment` 为非空、至多4000字的真实说明；字段数量不替代观察。保存复用时 `checkedQualifiedVersion` 会核验原字节与归档合格证据，优先走 `archivedQualification`，不以原生产请求重新执行生成。

重新读取本页状态，确认 `scope.newComponentIds` 为空，两件 scope member 均为 `kind:'qualified-version'`，对应具体版本正确，再使用正式制作入口：

```js
POST /api/projects/P/continuous-create
{
  pageId:PAGE, listDigest:D.digest,
  componentIds:['C01','C02'], maxCalls:0,
  expectedPageDigest:S.pageDigest,
  productionReview:{
    coverage:'full',
    preservation:{
      layout:'在640×480新页按实际观察制定技术演示布局；原页保持原状',
      text:'宿主接入核验、继续编辑各为独立可编辑普通文字',
      values:'保持本次已确认文案及已有工程数值',
      overlay:'原页面蒙层保持原状态；新页按本次演示范围审核',
      artwork:'两件指定合格PNG保持原字节与具体版本',
      changeArea:'仅目标640×480新页面的本次四个对象'
    },
    preservedLayerIds:[],
    textDependencies:[
      {textIndex:0,content:'宿主接入核验',kind:'component',componentId:'C01'},
      {textIndex:1,content:'继续编辑',kind:'component',componentId:'C01'}
    ]
  }
}
```

上面底板关联只有在实际布局将两条文字放在主框的适当区域时成立；如果实际观察支持其他归属，应在确认前据实填写 `kind:'none'` 或相应组件。空新页的 `preservedLayerIds` 为 `[]`；如果实际已有对象，必须先核对其保存要求。`coverage:'full'` 仅指这份已确认的四对象技术演示清单；不能据此宣称原游戏整屏全部重建。不要为全复用额外调用 `approve-plan` 的生产路线，也不要申请图片调用额度。

正式绑定必须在冻结前成立，批次会保存 `confirmation.authorization.conversation`。随后更换职责不能继续沿旧批次回写。

## 页级布局和实际整屏审核

正常 `continuous-create` 会在同一组件制作职责桥自动派发 `kind:'page-closeout'`。原信封 `context` 包含 `source`、`assets`、两条稳定 `texts[].textRef`、合格版本、640×480 `page`、`pageDigest`、`targets`、`productionReview` 和 `preservation`。不要另造收尾请求或从旧页拼 textRef。

协调者实际查看 `context.source`、两张 `context.assets` 原 PNG 及当前目标画布后，在原认证完成回写中使用：

```js
result:{pageCloseout:{
  observationMethod:'actual-image-review',
  sourceReferenceId:context.source.id,
  sourceSha256:context.source.sha256,
  pageDigest:context.pageDigest,
  evidence:'实际原图、合格PNG透明留白及新技术演示布局的具体观察和设计依据',
  plan:{
    images:[
      {componentId:'C01',versionId:'ecc29e7a-d658-4925-99b6-98f7ab12c7b8',referenceBBox:实际源图像素框,placement:观察和新布局设计支持的显示框,z:实际层级,restoreMissing:true,evidence:'主框实际观察'},
      {componentId:'C02',versionId:'ee73bb7d-361a-4816-b179-b950204f8807',referenceBBox:实际源图像素框,placement:观察和新布局设计支持的显示框,z:实际层级,restoreMissing:true,evidence:'角色框实际观察'}
    ],
    texts:[
      {textRef:context.texts[0].textRef,placement:实际文字框,style:实际可读样式,z:实际层级,createNew:true,evidence:'宿主接入核验的文字框依据'},
      {textRef:context.texts[1].textRef,placement:实际文字框,style:实际可读样式,z:实际层级,createNew:true,evidence:'继续编辑的文字框依据'}
    ]
  }
}}
```

关键约束：`referenceBBox` 使用原 source 的像素尺寸，`placement` 使用640×480页面坐标，两者不是同一坐标系。坐标与字号不得按示例或默认位置填造。空新页复用尚无图片实例，`restoreMissing:true` 是这次明确创建已有版本实例所需标记；缺少它时原装配会保留待装配状态。已有实例则明确 `instanceId` 并保护其当前版本；确实需要移动且未被人工修改时才使用 `placeExisting:true`。两条文字的关联必须独立。

这次回调只能提交 `plan`，不能同时提交 `review`。服务通过原装配路径创建图片实例与独立文字、保存后，会自动投递含新 `pageDigest` 的整屏收尾请求。协调者必须实际查看装配后的640×480画布或真实浏览器合成，核对两张原图、可读文字、缺失遮挡及层级，然后回写：

```js
result:{pageCloseout:{
  observationMethod:'actual-image-review',
  sourceReferenceId:context.source.id,
  sourceSha256:context.source.sha256,
  pageDigest:context.pageDigest,
  evidence:'装配后真实整屏观察、所见内容与必要问题',
  review:{status:'pass',reviewer:'实际组件制作协调者'}
}}
```

实际不合格则 `status:'revise'`；缺输入或没有可应用的可靠布局则回写 `gaps` 字符串数组。`completed`、只看文件存在、看到原图或两张单件合格都不能代替装配后整屏审核。原回调身份、实际来源及凭据仍必须完整正确；不应把组件单件的 claim/start 或生图操作套到 page-closeout。

最终通过 `continuous-state/PAGE` 与 `assembly-state/:batchId` 核对目标具体版本、两个独立文字实例、当前审核及 `complete`，再通过正常保存、重开、导出与独立恢复核对交付。root 可以查看结果、操作正常画布入口与记录证据，但不能用开发脚本补层、代写布局或回填审核状态来代替职责协调链路。

## 可核对实现与测试

- `src/editor/server.js`：`planningBridge` 的 editing 路由，`continuous-analysis` / `continuous-reuse` / `continuous-create` 正式HTTP入口，componentBridge 的 page-closeout 分流。
- `src/editor/reference-planning.js`：`prepareRequest` 的同页 `previousDraft`、冻结原图与 `inputDigest`，`completeRequest` 的原分析认证与草稿归属。
- `src/editor/page-state.js`：`pageDraft`、`basisVersionId`、`belongsToCurrentVersion` 的页面和版本隔离。
- `src/editor/continuous-creation.js`：`selectReuse`、`scopeFor`、`create` 的显式选择、零新增额度、逐版本核验与稳定批次。
- `src/editor/version-reuse.js` 与 `src/editor/portable-project.js`：`checkedQualifiedVersion`、`archivedQualification` 的当前原字节与归档证据校验。
- `src/editor/page-closeout.js`：原职责收尾、完整上下文、plan/review分轮、页摘要与人工编辑保护。
- `src/editor/scene-assembly.js`：复用实例的 `restoreMissing`、稳定文字、精确显示框、层级、整屏审核及保留门禁。
- `test/editor/continuous-reuse.test.js`：跨页合格版本零调用、已有素材装配、人工编辑和保存重开。
- `test/editor/page-closeout.test.js`：两张不同原图、全部文字、原请求去重、单独整屏审核、职责变更、暂停与人工编辑保护。
- `test/editor/scoped-artifacts.test.js`：恢复副本资料解析、冻结manifest与实际宿主读取边界。

以上是正式代码契约。此说明没有读取或更改验收工程运行目录，也没有证明其当前source引用、版本摘要、职责绑定或真实审核已成立；这些值必须由本次正常入口返回和真实观察建立。
