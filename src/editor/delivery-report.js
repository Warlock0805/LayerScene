import {posix} from 'node:path';
const html=value=>String(value??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const link=path=>path.split('/').map(encodeURIComponent).join('/').replaceAll('(','%28').replaceAll(')','%29');
export {link as deliveryLink};

export function renderDeliveryReport(reports,{rows,summary,resources:all,families}){
 const {instances}=summary;
 reports.set('接入说明.md',Buffer.from(`# 程序接入核对

先打开交付核验.html，按当前交付号核对 manifest.json 和文件摘要。程序贴图使用设计尺寸，美术原件路径相对美术交付目录。布局中的图片路径相对本页目录，资源索引中的路径相对程序交付根目录。

同一界面的各个状态从该界面的 assets 目录读取贴图。跨多个界面使用的同一贴图位于 shared 目录。打开交付核验的「共用组件及命名对照」查看引用页面，resource-index.json 的 usage 按界面列出路径和状态名称。

Cocos Creator 可将贴图放入 resources/ui_skin 下，按 suggestedLoadKey 加载。Unity 使用 Resources 时保留同样的子目录和无扩展名路径。切换交付版本后按 cacheKey 隔离缓存，释放旧引用。逐项核对引擎实际导入尺寸和裁边设置。

同族按 parentId 指向的直接底页解释 delta。没有差异表时使用完整布局。弹窗沿用当前底页数据，使用 mode 为 live-underlay 的 popup.json 叠加前景，遮罩拦截底页触摸，关闭后恢复。若标记 verify 或缺少独立前景，请先按完整布局核对弹窗分区和遮罩，再接入运行时。核对 interactions.json 中 state、enabled、condition 和 restoreWhen。transition 的目标来自明确的动作文字、唯一的界面名称或已核对的直接底页，待按游戏原有事件验证。needs-binding 表示需要确认实际目标。

data-bindings.json 中的示例值用于视觉对照。按游戏配置、实时数值和底页状态替换。对照适配依据和三画幅预览核对层序、进度、字体与安全区。视觉审核、数据和事件绑定、设备运行需分别验收。
`));
 const cell=v=>'"'+String(v??'').replace(/^[=+@\-\t\r]/,"'$&").replaceAll('"','""')+'"';
 const csv=[['界面','保存版次','适配确认','视觉审核记录','修正前分层稿','程序布局','绑定','交互','画幅数','问题'],
  ...rows.map(r=>[r.name,r.versionId,r.verification?.confirmationId,r.visualReview?.decision??'未单独记录',r.priorLayer?.path,
   r.layout,r.bindings,r.controls,r.previews.length,r.issues.join('，')])];
 reports.set('交付核验.csv',Buffer.from('\uFEFF'+csv.map(row=>row.map(cell).join(',')).join('\r\n')));
 const usage=a=>{
  const pages=html(a.usage.flatMap(group=>group.pages).join('、'));
  return a.shared?'跨界面共用 · '+a.usage.length+' 个界面 · '+pages:'本界面使用 · '+pages;
 };
 const report=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>交付核验</title>
 <style>body{font:16px/1.7 system-ui;background:#131c2b;color:#eef2f9;max-width:1280px;margin:36px auto;padding:0 2%}a{color:#93ceff}article{padding:20px;background:#202e45;margin:20px 0;border-radius:12px}img{max-width:32%;vertical-align:middle;margin:4px}details img{width:88px;height:74px;object-fit:contain}summary{cursor:pointer}</style>
 <h1>交付核验</h1><p>${rows.length} 页 · ${summary.viewports} 张画幅预览 · ${instances} 个图片实例 · ${all.length} 张贴图 · ${summary.shared} 张共享 · ${families.length} 组同族 · 节省 ${(summary.savedBytes/1048576).toFixed(2)} MiB</p>
 <p>文件摘要见 manifest.json · ${summary.popups} 个弹窗 · ${summary.blocked} 条底页交互已拦截 · ${summary.progress} 条进度</p>
 <p>包内路径和摘要由交付回执核验。视觉审核按确切版次记录，屏幕适配确认单独列出。程序接入清单已生成。游戏运行与业务绑定待目标工程验证，建议加载键供接入时核对。</p>
 ${['接入说明.md','交付核验.csv','manifest.json','integration.json','resource-index.json','state-families.json','data-bindings.json','interactions.json','还原说明.md'].map(name=>'<a href="'+name+'">'+name+'</a>').join(' · ')}
 <details><summary>共用组件及命名对照</summary>${all.map(a=>'<p><img loading="lazy" src="'+link(a.path)+'">'+html(a.path)+' · '+a.width+'×'+a.height+' · '+html(a.instances[0]?.name)+' · '+a.instances.length+' 处<br>'+usage(a)+'</p>').join('')}</details>
 ${rows.map(r=>'<article><h2>'+html(r.name)+' · '+(r.status==='confirmed'?'适配已确认':'联调预览')+'</h2>视觉审核 · '+html(r.visualReview?.decision??'未单独记录')+' · '+(r.priorLayer?.path?'<details><summary>修正前后分层稿'+(r.priorLayer.path.endsWith('.svg')?' · 按历史布局重建':'')+'</summary><img loading="lazy" src="../美术交付/'+link(r.priorLayer.path)+'"><img loading="lazy" src="'+link(r.previews.find(p=>p.endsWith('preview-design.png'))??'')+'"></details>':'')+(r.source?.path?'<a href="'+link(posix.join(posix.dirname(r.layout),r.source.path))+'">定稿原图</a> · ':'')+'<a href="'+link(r.layout)+'">布局</a> · <a href="'+link(r.adaptation)+'">适配依据</a> · '+r.bindings+' 条绑定待核 · '+r.controls+' 处交互待核<p>'+html(r.issues.join('，'))+'</p>'+r.previews.map(path=>'<a href="'+link(path)+'"><img loading="lazy" src="'+link(path)+'"></a>').join('')+'</article>').join('')}</html>`;
 reports.set('交付核验.html',Buffer.from(report));
}
