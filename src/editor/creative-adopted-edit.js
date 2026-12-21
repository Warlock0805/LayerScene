import {currentImageAdoption,isVisualCandidateRemoved} from './page-state.js';
import {frameIssue} from './creative-frame.js';
import {readStyleImage} from './saved-styles.js';

// 仅沿同页、同一确切父版及摘要回溯。遇到断链、删除或循环时不推断归属。
export function editOrigin(project,pageId,current){
 const page=project.pages.find(p=>p.id===pageId),seen=new Set();
 while(page&&current?.pageId===pageId&&!seen.has(current.id)&&!isVisualCandidateRemoved(project,page,current.id)){
  if(!current.imageVersionEdit)return current;
  seen.add(current.id);
  const parent=current.imageVersionEdit.parent;
  if(!parent?.versionId||parent.nodeId!==parent.versionId||!parent.sha256)return;
  current=project.visualDrafts.candidates.find(c=>c.pageId===pageId&&c.id===parent.versionId&&c.sha256===parent.sha256);
 }
}

// 审核与识别共用此判断，批次原回执及其修正项始终按原候选编号定位。
export async function adoptedEdit(service,project,item,original){
 const page=project.pages.find(p=>p.id===item.pageId),chosen=currentImageAdoption(page,false);
 if(!original||!chosen||chosen.kind!=='candidate'||chosen.versionId===original.id||chosen.nodeId!==chosen.versionId)return;
 const edited=project.visualDrafts.candidates.find(c=>c.pageId===item.pageId&&c.id===chosen.versionId);
 if(!edited?.imageVersionEdit||editOrigin(project,item.pageId,edited)!==original)return;
 const proof=chosen.componentSource;
 if(!proof||proof.versionId!==edited.id||proof.sha256!==edited.sha256||
    edited.width!==original.width||edited.height!==original.height||frameIssue(item.design,edited)||
    page.width!==item.design.width||page.height!==item.design.height||
    chosen.designSize?.width!==page.width||chosen.designSize?.height!==page.height)
  throw service.editError('采用证据或画幅不匹配。',409);
 await readStyleImage(service,project.id,edited);
 await readStyleImage(service,project.id,proof);
 return edited;
}
