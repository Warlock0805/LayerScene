import {fileURLToPath} from 'node:url';
import {pluginRoot,releaseVersion} from './installation.js';
import {listTools} from './plugin-compatibility.js';
import {readFile} from 'node:fs/promises';

function instance(actual,id,gray,interaction){
 return actual?.placementId===id&&actual.presentation?.grayscale===gray&&actual.interactable===interaction;
}
function fields(declaration,batch=false){
 if(typeof declaration!=='string')return false;
 const clean=declaration.replace(/\/\/[^\n]*/g,'');
 if(batch&&!/\bitems\??:\s*Array<\{[\s\S]*\btarget\??:/.test(clean))return false;
 const target=clean.match(/\btarget\??:\s*\{([^}]*)\}/)?.[1]??'';
 return /\bproductionPlanDigest\??:\s*string\b/.test(target)&&/\bproductionListSha256\??:\s*string\b/.test(target);
}
export async function verifyChatEvidence({names,probe,single,batch}){
 const {version,tools}=await listTools(fileURLToPath(pluginRoot));
 const markup=await readFile(new URL('batch-workbench-panel.html',pluginRoot),'utf8');
 const expected=new Set(),panel=[];
 for(const tool of tools){
  const ui=tool._meta?.ui;
  if(ui?.visibility&&!ui.visibility.includes('model'))panel.push({name:tool.name,...ui});
  else expected.add('mcp__layerscene__'+tool.name);
 }
 const registered=Array.isArray(names)&&names.length===expected.size&&new Set(names).size===names.length&&names.every(name=>expected.has(name));
 const observation=probe?.observations?.[0],rect=observation?.palette?.protect?.[0];
 const passed=instance(observation?.instanceDetails?.[0],'A',.4,false)&&
  instance(probe?.seriesObservations?.[0]?.instanceDetails?.[0],'B',.4,true)&&
  instance(probe?.ordinaryTexts?.[0],'T',1,null)&&observation?.palette?.target==='#4b81bf'&&
  rect?.x===0&&rect.y===0&&rect.width===1&&rect.height===1&&fields(single)&&fields(batch,true);
 const visible=panel.length>0&&panel.every(item=>item.visibility.includes('app')&&item.resourceUri&&markup.includes(item.name));
 const ready=registered&&passed&&visible&&(!releaseVersion||releaseVersion===version);
 const message=[ready?'聊天已生效':'聊天待刷新',registered?'工具名称匹配':'工具名称不符',passed?'嵌套字段通过':'请核对离线样本和制作目标字段',
  visible?'本机面板专用入口已核对':'面板入口待核对',ready?'':'重开聊天或重启 Codex 后复验，保留原安装和任务。'].filter(Boolean).join(' · ');
 return {message,ready};
}
