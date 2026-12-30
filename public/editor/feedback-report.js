const summaries={
 '成功':'已完成', '操作失败':'操作未完成', '请求失败':'本地服务无响应',
 'HTTP_400':'参数无效', 'HTTP_403':'访问受限','HTTP_404':'内容缺失','HTTP_409':'状态冲突',
 'HTTP_413':'提交内容过大','HTTP_500':'本地服务异常','HTTP_503':'服务不可用',
 EDITOR_IDENTITY:'编辑器运行账号与 Windows 登录用户不符',DATA_CONFIG_INVALID:'工程目录配置无法读取',DATA_MISSING:'工程目录或工程文件缺失',
 DATA_ACCESS:'工程目录读写权限不足',DATA_FULL:'工程目录磁盘空间不足',DATA_UNAVAILABLE:'工程目录校验失败',
 project_revision_conflict:'工程修订冲突',GLOBAL_STYLE_VERSION_CHANGED:'风格版本变化',
 IMAGE_VERSION_STYLE_SOURCE_CHANGED:'风格来源变化'
};
export function feedbackCode(error){
 if(!error)return '成功';
 if(Object.hasOwn(summaries,error.errorCode))return error.errorCode;
 const code='HTTP_'+error.status;
 return Object.hasOwn(summaries,code)?code:'请求失败';
}

export function description(fields){
 return [['问题类型','category'],['问题描述','problem'],['复现步骤','steps'],['期望结果','expected'],['实际结果','actual'],['复现频率','frequency']]
  .map(([title,key])=>'## '+title+'\n\n'+(typeof fields?.[key]==='string'?fields[key]:'')).join('\n\n');
}

// 预览与写入都从固定字段重建。关联号仅在这一份包内有效。
export function diagnostics(records){
 const operations=[],omissions=[];
 for(const item of Array.isArray(records)?records.slice(-100):[]){
  const {feature,code,relativeMs,durationMs}=item??{};
  if(!['工程','保存','图层','组件','图版','导出','画布'].includes(feature)||
   typeof code!=='string'||!Object.hasOwn(summaries,code)||
   !Number.isInteger(relativeMs)||relativeMs>0||relativeMs< -1800000||
   !Number.isInteger(durationMs)||durationMs<0||durationMs>1800000){
   if(!omissions.length)omissions.push('已跳过无法安全处理的记录');
   continue;
  }
  operations.push({feature,code,relativeMs,durationMs,id:operations.length+1});
 }
 const errors=operations.filter(op=>op.code!=='成功').map(op=>'#'+op.id+' '+op.feature+' '+op.code+' '+summaries[op.code]);
 return {operations,errors,omissions};
}
