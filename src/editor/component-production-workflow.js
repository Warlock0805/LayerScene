import {isDeepStrictEqual} from 'node:util';

const name='black-white-pair-ui-assets';
// 版本绑定引入前，图片任务包使用这个固定发布版。旧批准与回执仍按原字节核对。
const original={version:'black-white-pair-ui-assets-2026-12-16-optimized',
 fingerprint:'9e301f7217430cae45fb7bd0d6fabca92900859409aeb4506b1ef8eb04c3b0ba'};

export async function productionWorkflow(service,request,installedVersion){
 const expected=request&&Object.hasOwn(request,'workflow')?request.workflow:request?original:
  installedVersion?await service.workflowRuntime.requireWorkflowVersion(installedVersion):undefined;
 if(request&&(!expected?.version||!expected.fingerprint))
  throw service.editError('原组件制作工作流版本或指纹缺失，请恢复原请求记录后重新核对。',409);
 let result;
 try{result=await service.workflowRuntime.requireBundledWorkflow(name,expected);}
 catch(error){throw service.editError(`组件制作暂停，${error.message}`,error.status??503);}
 const {version,fingerprint,files}=result;
 const workflow={name,version,fingerprint,files,stage:'production'};
 if(request&&expected!==original&&!isDeepStrictEqual(expected,workflow))
  throw service.editError('原组件制作工作流的文件摘要或规则范围不符，请恢复原版本及原请求记录。',409);
 return {workflow,root:result.root,skillFile:result.skillFile};
}
