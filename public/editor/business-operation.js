// 业务阶段来自操作入口，不能由聊天角色或客户端能力标志代替。
export const componentAnalysisOperation=path=>path==='/api/planning-codex/requests'||/\/(?:continuous-analysis|(?:style|restyle)-page-analysis|batch-components\/analyze)$/.test(path);
export const continuousProductionOperation=path=>path.endsWith('/continuous-create');
export function businessOperationKind(path,input={}){
 if(componentAnalysisOperation(path))return /\/(?:style|restyle)-page-analysis$/.test(path)?'style-page-analysis':'reference-analysis';
 if(path==='/api/visual-codex/requests'||/\/batch-visual\/advance$/.test(path))return 'visual-draft';
 if(path==='/api/suite-codex/requests'||/\/suite-request$/.test(path))return 'suite-plan';
 return input.context?.kind??(path==='/api/codex/requests'?'editing':'component-generation');
}
