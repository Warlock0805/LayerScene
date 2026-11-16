// 引导选择属于本工程；绑定真实性由完整手动绑定边界核对。
export function createProjectOnboarding({service,manualBinding}){
 async function inspect(id){
  let binding;
  try{binding=await manualBinding.inspect(id);}catch(error){
   if(service.current(id).onboarding?.deferred!==true)throw error;
   return {projectId:id,deferred:true,shouldPrompt:false,bindingStatus:'unavailable',message:'稍后选择已保存；绑定状态暂时无法核对。'};
  }
  const deferred=service.current(id).onboarding?.deferred===true;
  return {projectId:id,deferred,shouldPrompt:!binding.bound&&!deferred,bindingStatus:binding.bindingStatus,message:binding.message};
 }
 return {inspect,async defer(id,input){
  if(input?.deferred!==true)throw service.editError('请明确选择稍后绑定，先本地编辑');
  return service.candidateOperation(id,async()=>{
   const p=service.current(id),before=p.onboarding,revision=p.revision;
   if(before?.deferred!==true){
    p.onboarding={deferred:true,deferredAt:new Date().toISOString()};p.revision++;
    try{await service.save(id);}catch(error){if(before===undefined)delete p.onboarding;else p.onboarding=before;p.revision=revision;throw error;}
   }
   const projectMetadata={id,revision:p.revision,onboarding:structuredClone(p.onboarding)};
   return {...await inspect(id),projectMetadata};
  });
 }};
}
