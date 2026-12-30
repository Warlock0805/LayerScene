import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {layerStackUnits} from '../../public/editor/layer-organization.js';
import {isLocked,isVisible,placeLayer,renderLayer,targetFor} from '../../public/editor/layer-controls.js';
import {imageLimit,textLimit} from '../../src/editor/canvas-sources.js';

export const viewerName='叠境查看器.html';
const source=name=>readFile(new URL(name,import.meta.url),'utf8');
function section(text,start,end){
 const from=text.indexOf(start),to=text.indexOf(end,from);
 if(from<0||to<=from)throw new Error('缺少查看器所需的分层渲染代码');
 return text.slice(from,to);
}

// 使用正式编辑器的文字、裁切、对齐和图层绘制代码。HTML 与工程内容分离，可重复使用。
export async function projectViewer(){
 const [template,text,panel,css,reader,viewer]=await Promise.all([
  'project-viewer.html','../../public/editor/text-renderer.js','../../public/editor/export-panel.js','../../public/editor/image-version-canvas.css',
  'viewer-reader.js','project-viewer.js'
 ].map(source));
 const script=[
  'const imageLimit='+imageLimit+',textLimit='+textLimit+';',
  text,section(panel,'function clipSector','// SVG').replace("import { renderTextMarkup } from './text-renderer.js';",''),
  layerStackUnits,isLocked,isVisible,targetFor,placeLayer,renderLayer,reader,viewer
 ].join('\n').replace(/\r\n?/g,'\n');
 if(/^import\s/m.test(script)||/<\/script/i.test(script))throw new Error('查看器需要独立的内联脚本');
 const hash=createHash('sha256').update(script).digest('base64');
 return Buffer.from(template.replace('/* 图层样式 */',()=>section(css,'#node-layer-stage {','#node-layer-close-title {'))
  .replace('SCRIPT_HASH',hash).replace('/* 查看器脚本 */',()=>script).replace(/\r\n?/g,'\n'));
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const dir=new URL('../../dist/viewer/',import.meta.url),output=new URL(viewerName,dir);
 const html=await projectViewer();
 await mkdir(dir,{recursive:true});
 await writeFile(output,html);
 console.log('已生成 '+fileURLToPath(output));
}
