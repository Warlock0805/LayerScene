export function directHandoffKind({context,executionContract}){
 if(context?.kind==='visual-draft'&&!context.input?.detailTarget&&executionContract?.protocol==='planning-execution-v1')return 'visual';
 if(context?.kind==='component-generation'&&executionContract?.protocol==='component-image-coordination-v1'&&executionContract.directHandoffAcknowledgement==='single-component')return 'component';
}

export function awaitingComponentHandoffStart(record){
 return record.context?.kind==='component-generation'&&record.responseWait?.directHandoff&&!record.execution?.startedAt;
}
