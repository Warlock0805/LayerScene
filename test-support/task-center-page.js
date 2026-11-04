import {openEditorPage} from './editor-page.js';

// 使用完整编辑器的唯一任务入口，所有动作仍经真实 HTTP。
export async function openTaskCenterPage({origin,token,projectId}){
 const page=await openEditorPage({origin,projectId});let current;
 const read=async()=>{const response=await fetch(`${origin}/api/projects/${projectId}`,{headers:{'X-LayerScene-Token':token}});if(!response.ok)throw new Error('任务工程读取失败');current=await response.json();};
 await page.click('#task-recovery-button');await read();
 return {page,root:page.$('#task-recovery'),elements:{get:id=>page.$('#'+id),has:id=>!!page.$('#'+id)},async click(id){await page.click('#'+id);await read();},get project(){return current;},dispose:()=>page.dispose()};
}
