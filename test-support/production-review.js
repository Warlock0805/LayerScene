// 确定性夹具的正式制作范围输入；测试须在确认步骤显式提交。
export function fixtureProductionReview(draft,{coverage='full',preservedLayerIds=[],componentId=draft.rows[0]?.id}={}){
 return {coverage,preservedLayerIds,preservation:{layout:'按已知夹具核对组件位置与层级',text:'普通文字保持独立可编辑并保留原文',values:'按已知夹具保留原数值',overlay:'保留已知夹具的原蒙层与模态层次',artwork:'仅制作或复用本次明确选择的组件',changeArea:'变化仅限本次已选择组件的观察边界'},textDependencies:draft.ordinaryTexts.map((t,textIndex)=>({textIndex,content:t.content,kind:componentId?'component':'none',...(componentId?{componentId}:{})}))};
}
