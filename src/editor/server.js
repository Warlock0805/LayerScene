import {createPluginUpdates,updateRequest} from './plugin-updates.js';
import {createFeedback} from './feedback.js';
import {restrictedDataLocation} from './data-location.js';
import {createBatchReadiness} from './batch-readiness.js';
import {exportLibrarySelection} from './page-export.js';
import {createClientConnection} from './client-connection.js';
import {createSubscription} from './subscription.js';
import {createProjectDialogue,dialogueContext} from './project-dialogue.js';
import {analysisStage,assertProductionDispatch,earlierAnalysisWait,linkedProduction,productionControl,productionControlActions,productionNotClaimed,productionRecords,productionRestartRequired,rememberProductionExecution,saveTaskControl,taskControlFor,taskControlInput,withWorkflowAdmission} from './workflow-task-control.js';
import {saveDialogueHistoryNote} from './project-dialogue-history.js';
import {dialogueProductionArchive, dialogueProductionReview, freezeDialogueProduction, readDialogueProduction, recordDialogueProduction, validateDialogueProduction} from './dialogue-production.js';
import {batchRepairCommand,productionIntentKind} from '../../public/editor/dialogue-production.js';
import {callbackPath,openSubscriptionBrowser} from './subscription-provider.js';
import {placePageSource,switchPageOriginal,uploadPageSourceLayer} from './page-source-layer.js';
import { saveReferenceUsage } from './scoped-references.js';
import { openLocalFolder, openSystemDirectory, retainLocalBackup } from './local-folders.js';
import { advanceAssemblyBatch } from './scene-assembly.js';
import {createLayeredImageVersions,readLayeredImageVersionPng} from './image-version-layered.js';
import {imageVersionEditSummary,saveImageVersionLayout} from './image-version-canvas.js';
import {imageVersionNodeDeletion} from './image-version-node-deletion.js';
import {createImageVersionStyleSource} from './image-version-style-source.js';
import {createImageVersionComparisons} from './image-version-comparisons.js';
import {createImageVersionEdits} from './image-version-edits.js';
import {freezePixelRectangle} from './detail-target.js';
import {composePngRegion} from './png.js';
import { batchVisualRepairIssues, batchVisualRepairPolicy, belongsToCurrentVersion, canvasReviewHasUnconfirmedRequirements, componentPageItems, pageDraft, pausedBatchVisualApproval, visualCanvasReviewPending, visualDispatchWaitExpired, visualPageState, visualStoppedBeforeExecution } from './page-state.js';
import { assertExistingAssetsScope } from './existing-assets-scope.js';
import { assertBatchAuthorization } from './batch-authorization.js';
import { createPageCloseout } from './page-closeout.js';
import { createSceneVisuals } from './scene-visuals.js';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {AsyncLocalStorage} from 'node:async_hooks';
import { join } from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import { ProjectService, ProjectError } from './project-service.js';
import { createBridge } from '../bridge/server.js';
import { directHandoffKind } from '../bridge/direct-handoff.js';
import { createCodexEditing, validateEditingInput } from './codex-editing.js';
import { createReferencePlanning } from './reference-planning.js';
import { createComponentGeneration } from './component-generation.js';
import {componentExecutionHooks} from './component-execution.js';
import {createComponentImageCoordination} from './component-image-coordination.js';
import {pendingComponentResult} from './pending-component-result.js';
import {createComponentBatchScheduling} from './component-batch-scheduling.js';
import {createDirectionReplacement} from './direction-replacement.js';
import {hostImageCapacity,imageOccupancy,releaseImageOccupancy} from './host-image-capacity.js';
import {releaseVersion} from './installation.js';
import { inspectCanvasPlugin } from './plugin-compatibility.js';
import { createWorkflowRuntime } from './component-runtime.js';
import { createVisualDrafts } from './visual-drafts.js';
import { createSceneRedesign } from './scene-redesign.js';
import { createContinuousCreation } from './continuous-creation.js';
import { PORTABLE_LIMIT, portableHooks, assertRequestExecution, assertApprovalExecution, assertBatchExecution, requestArtifact, requestExecutionStopped, updateComponentRequest } from './portable-project.js';
import { retireUnstartedBatch, unstartedBatchRetirementState } from './unstarted-batch-retirement.js';
import { createStylePages } from './style-pages.js';
import { createRestylePages, guardRestyleContent } from './restyle-pages.js';
import { createHostOperations } from './host-operations.js';
import { createConversationAvailability } from './conversation-availability.js';
import {createManualBinding,openCodexDraft,openCodexLink} from './manual-binding.js';
import {createScopedArtifacts} from './scoped-artifacts.js';
import {createProjectOnboarding} from './project-onboarding.js';
import {businessOperationKind,componentAnalysisOperation,continuousProductionOperation,preparationFeedback,selectedProductionScope} from '../../public/editor/business-operation.js';
import {assertPriorProductionPreservation,matchesProductionContract,matchesProductionReplayScope,productionDraftChange} from './production-scope.js';
import {canRecheckVisualPreflight,createPendingDrafts,inlineDraftPreflight} from './pending-drafts.js';
import {createHostDiagnostics} from './host-diagnostics.js';
import {createCurrentSession} from './current-session.js';
import {canvasSourceContext,createCanvasFilePreviews,importSingleCanvasImage,rememberCanvasMaterialsDirectory,saveCanvasAttachment} from './canvas-sources.js';
import {createCanvasComponentObservation} from './canvas-component-observation.js';
import {createCanvasSkillResults} from './canvas-skill-results.js';
import {installComponentAutoSync} from './component-auto-sync.js';
import {createComponentHandoff} from './component-handoff.js';
import {createCanvasComponentProduction} from './canvas-component-production.js';
import {createCanvasComponentBatches} from './canvas-component-batches.js';
import {createCanvasAssembly} from './canvas-assembly.js';
import {createCanvasBatchLayout} from './canvas-batch-layout.js';
import {createCanvasBatchImages} from './canvas-batch-images.js';
import {createCanvasMaterialRelocation} from './canvas-material-relocation.js';
import {createBatchWorkbench} from './batch-workbench.js';
import {createBatchWorkbenchExecution} from './batch-workbench-execution.js';
import {createProjectCanvasReuse} from './project-canvas-reuse.js';
import {createProjectBatchAttachments} from './project-batch-attachments.js';
import {createComponentInheritance} from './component-inheritance.js';
import {createProjectComponentRestoration} from './project-component-restoration.js';
import {createProjectRestorationReview} from './project-restoration-review.js';
import {importSharedProject} from './shared-project.js';
import {createProjectDelivery} from './project-delivery.js';
import {createProjectStyleSample} from './project-style-sample.js';
import {createProjectScreenReview} from './project-screen-review.js';
import {createBatchWorkbenchResume} from './batch-workbench-resume.js';
import {createBatchWorkbenchComponentAssets} from './batch-workbench-component-assets.js';
import {createBatchWorkbenchLayout} from './batch-workbench-layout.js';
import {createBatchWorkbenchArtDelivery} from './batch-workbench-art-delivery.js';
import {createBatchWorkbenchAdaptation} from './batch-workbench-adaptation.js';
import {createBatchWorkbenchProgramDelivery} from './batch-workbench-program-delivery.js';
import {reviewLayerLayout} from './layer-layout-review.js';
import {createCanvasBatchExports} from './canvas-batch-export.js';
import {restyleWorkflow} from './batch-restyle-skill.js';
import {createCanvasRestyles} from './canvas-restyle.js';
import {createBatchWorkbenchStyle} from './batch-workbench-style.js';
import {createBatchWorkbenchRestyle} from './batch-workbench-restyle.js';
import {createCanvasBatchRestyles} from './canvas-batch-restyle.js';
import {deriveColorVariants} from './color-variants.js';
import {checkedQualifiedVersion} from './version-reuse.js';
import { archivedReviewRequestId, routedRequestStore } from './routed-request-store.js';
import { createPlanningScheduling } from './planning-scheduling.js';
import { taskRecovery } from './task-recovery.js';
import {createTaskContinuation} from './task-continuation.js';
import { createBatchComponentProduction } from './batch-component-production.js';
import { createBatchVisualCreation } from './batch-visual-creation.js';
import { approvedStyleBase, stylePageForApproval } from './batch-visual-style.js';
import {createCreativeBatches} from './creative-batches.js';
import {isCreativeManagement} from './creative-execution.js';
import {createProjectCreative} from './project-creative.js';
import { createGlobalStyles } from './global-styles.js';
import {productionExperienceState,recordProductionFeedback,verifyProductionExperience,prepareProductionExperience,controlProductionExperience,acquireProductionExperience,productionExperienceImage} from './production-experience.js';

import {verifyChatEvidence} from './plugin-chat-check.js';
import {createSwitchRequest} from './plugin-switch-request.js';
const developmentTools=releaseVersion?null:await import('./workflow-development.js');

// 仅供登录记录变化前已打开的画布显示图片。完整匹配路径，避免进入草稿、工程与交付清单处理器。
export function canvasImagePath(path){
 const project=path.match(/^\/api\/projects\/[^/]+\/(.+)$/)?.[1];
 if(project)return /^(?:assets|references|visual-images|visual-original-images|image-import-source|saved-style-image|saved-style-source-image|style-reference|generation-candidate)\/[^/]+$/.test(project)||
  /^image-version-canvas\/assets\/[a-f0-9]{64}\.png$/.test(project)||
  /^production-experience\/[^/]+\/evidence\/[^/]+\/(?:source|result)$/.test(project)||
  /^creative\/(?:image|comparison)$/.test(project)||/^exports\/[^/]+\/preview\.png$/.test(project)||
  /^pages\/[^/]+\/image-version-canvas\/nodes\/[^/]+\/versions\/[^/]+\/(?:preview|thumbnail|legacy-reference)$/.test(project)||
  /^pages\/[^/]+\/restoration\/versions\/[^/]+\/(?:assets\/[^/]+|adaptation\/[^/]+\/[^/]+\.png)$/.test(project)||
  /^pages\/[^/]+\/(?:restoration\/art-revisions\/[^/]+\/image|image-version-canvas\/style-preview\.png)$/.test(project)||
  /^pages\/[^/]+\/image-edits\/(?:preview\.png|[^/]+\/(?:reference|source)|[^/]+\/[^/]+\/(?:returned|reviewed))$/.test(project);
 const batch=path.match(/^\/api\/batch-workbench\/[^/]+\/(.+)$/)?.[1];
 if(batch)return /^(?:sources|resume|layout\/art-revisions)\/[^/]+\/image$/.test(batch)||
  /^layout\/[^/]+\/versions\/[^/]+\/(?:source|assets\/[^/]+|adaptation\/[^/]+\/[^/]+\.png)$/.test(batch)||
  /^style\/(?:images\/[^/]+|references\/[^/]+\/image|explorations\/[^/]+\/reference)$/.test(batch)||
  /^production\/[^/]+\/image\/[a-f0-9]{64}$/.test(batch)||/^restyle\/[^/]+\/images\/[a-f0-9]{32}$/.test(batch);
 return /^\/api\/(?:global-styles\/[^/]+|canvas\/component-(?:production|restoration|observation)|canvas\/preview\/[^/]+)\/image$/.test(path)||
  /^\/api\/image-version-comparisons\/[0-9a-f-]{36}\/(?:left|right)$/.test(path)||
  /^\/api\/canvas\/restyle\/batches\/[^/]+\/images\/[^/]+\/[a-f0-9]{32}$/.test(path)||
  path==='/api/canvas/skill-results/file';
}

export function createEditorServer({ root, workflowDevelopment, service = new ProjectService(root), feedbackOptions, updateOptions, codex = {}, componentOptions = {}, openDirectory = openSystemDirectory, dataLocation, clientOptions = {}, bindingOptions={},artifactOptions={},currentSessionOptions={},subscriptionOptions={},openComparisonBrowser=openSubscriptionBrowser,generatedImagesRoot,componentProductionSkillDirectory } = {}) {
  if(dataLocation?.state().identity?.interactive===false){
    openDirectory=async()=>{throw new ProjectError('当前服务无法显示文件夹窗口，请使用 Windows 登录桌面或复制路径打开。');};
  }
  const pluginUpdates=createPluginUpdates({directory:join(dataLocation?.privateDirectory??service.root,'updates'),...updateOptions});
  const feedback=createFeedback({openDirectory,dataLocation,privateDirectory:dataLocation?.privateDirectory,...feedbackOptions});
  const limitedToken=randomBytes(32).toString('hex');
  const restricted=dataLocation?.privateDirectory&&restrictedDataLocation(dataLocation.privateDirectory,
    {role:'identity-mismatch',allowed:false,code:'LOGIN_RECORD'});
  const limitedFeedback=restricted&&createFeedback({...feedbackOptions,dataLocation:restricted});
  const canvasFilePreviews=createCanvasFilePreviews(service);
  const canvasComponents=createCanvasComponentObservation(service,canvasFilePreviews,{
    readArchive:(...args)=>layeredImageVersions.readAttachedVisual(...args),
  });
  const canvasComponentProduction=createCanvasComponentProduction(service,canvasComponents,componentProductionSkillDirectory);
  const canvasAssembly=createCanvasAssembly(service,canvasComponents,canvasComponentProduction);
  const canvasBatchImages=createCanvasBatchImages(service);
  const canvasMaterialRelocation=createCanvasMaterialRelocation(service);
  const canvasRestyles=createCanvasRestyles(service,canvasFilePreviews);
  const styleNode=createImageVersionStyleSource(service,{readImage:canvasComponents.image,readLegacyEvidence:canvasRestyles.candidateEvidence});
  const canvasSkillResults=createCanvasSkillResults(service,canvasComponents,canvasComponentProduction,canvasRestyles);
  const canvasBatchRestyles=createCanvasBatchRestyles(service,canvasRestyles,canvasBatchImages);
  const canvasComponentBatches=createCanvasComponentBatches(service,canvasComponents,canvasComponentProduction,canvasBatchImages);
  const canvasBatchExports=createCanvasBatchExports(service,openDirectory,canvasComponentBatches);
  const canvasBatchLayout=createCanvasBatchLayout(service,canvasComponentBatches,canvasComponentProduction,canvasAssembly);
  root=service.root;
  service.verifyArchivedVisualExecutorExit=codex.verifyArchivedVisualExecutorExit;
  service.checkMissingVisualExecutor=codex.checkMissingVisualExecutor;
  const batchWorkbench=createBatchWorkbench(service,join(dataLocation&&dataLocation.state().source!=='environment'?dataLocation.privateDirectory:root,'.batch-workbench'));
  const batchWorkbenchStyle=createBatchWorkbenchStyle(service,batchWorkbench,canvasRestyles);
  const projectStyleSample=createProjectStyleSample(service,batchWorkbench);
  const batchWorkbenchResume=createBatchWorkbenchResume(service,batchWorkbench,canvasRestyles,canvasComponentProduction);
  const workbenchComponentAssets=createBatchWorkbenchComponentAssets(service,batchWorkbench,batchWorkbenchResume,canvasComponentProduction);
  const handoff=createComponentHandoff(service,canvasComponentProduction,batchWorkbench,workbenchComponentAssets,(task,owner,epoch)=>creativeBatches.checkAssembly(task,owner,epoch));
  const workbenchLayout=createBatchWorkbenchLayout(service,batchWorkbench,batchWorkbenchResume,workbenchComponentAssets);
  const projectBatchAttachments=createProjectBatchAttachments(service,batchWorkbench,batchWorkbenchResume,workbenchLayout);
  const workbenchArtDelivery=createBatchWorkbenchArtDelivery(service,batchWorkbench,workbenchLayout);
  const workbenchAdaptation=createBatchWorkbenchAdaptation(service,batchWorkbench,workbenchLayout);
  async function readImageVersionArchive(path){
    const resume=path?.match(/^\/api\/batch-workbench\/([^/]+)\/resume\/([^/]+)\/image$/);
    if(resume)return batchWorkbenchResume.artifact(resume[1],resume[2],'visual');
    const snapshot=path?.match(/^\/api\/batch-workbench\/([^/]+)\/layout\/([^/]+)\/versions\/([^/]+)\/source$/);
    if(snapshot)return workbenchLayout.image(...snapshot.slice(1),undefined,{cache:false});
    return null;
  }
  const layeredImageVersions=createLayeredImageVersions(service,{workbenchLayout,observations:canvasComponents,readArchive:readImageVersionArchive,
    readBatchList:(batchId,listId,expected)=>batchWorkbenchResume.artifact(batchId,listId,'list',expected),
    readLegacyLayout:(...args)=>projectRestoration.legacyImageVersion(...args)});
  const projectRestoration=createProjectRestorationReview(service,{workbenchLayout,workbenchAdaptation,observations:canvasComponents,layeredImageVersions});
  service.preserveCanvasRestorations=projectRestoration.preserveBeforeSave;
  service.revisionBoards=layeredImageVersions.revisionBoards;
  service.archiveImageVersionAttachments=layeredImageVersions.archiveAttachments;
  service.archiveCanvasComponentLists=canvasComponents.archiveLists;
  const imageVersionEdits=createImageVersionEdits(service,{
    readObservedImage:canvasComponents.image,readLayered:readLayeredImageVersionPng,
    regionalEdit:{freeze:({region},source)=>freezePixelRectangle(region,source),compose:composePngRegion},
  });
  const batchWorkbenchRestyle=createBatchWorkbenchRestyle(service,batchWorkbench,canvasRestyles,batchWorkbenchResume);
  const projectScreenReview=createProjectScreenReview(service,batchWorkbench,batchWorkbenchRestyle,batchWorkbenchResume,batchWorkbenchStyle,canvasRestyles,project=>creativeBatches.screenDecisions(project));
  const workbenchProgramDelivery=createBatchWorkbenchProgramDelivery(service,batchWorkbench,workbenchLayout,workbenchAdaptation,batchWorkbenchRestyle);
  const batchWorkbenchExecution=createBatchWorkbenchExecution(service,batchWorkbench,{restyle:batchWorkbenchRestyle,componentAssets:workbenchComponentAssets});
  const projectCanvasReuse=createProjectCanvasReuse(service,batchWorkbench,{
    resume:batchWorkbenchResume,components:workbenchComponentAssets,observations:canvasComponents,execution:batchWorkbenchExecution
  });
  const projectComponentRestoration=createProjectComponentRestoration(service,canvasComponents,projectCanvasReuse,workbenchComponentAssets,
    {production:canvasComponentProduction,attachments:projectBatchAttachments,layeredImageVersions});
  const projectDelivery=createProjectDelivery(service,projectRestoration,batchWorkbenchRestyle,{
    observations:canvasComponents,components:projectComponentRestoration,workbench:batchWorkbench,workbenchLayout,openDirectory});
  service.layeredImageVersions=layeredImageVersions;
  const creative=createProjectCreative(service,projectRestoration);
  const adoptImageVersion=async ref=>await projectScreenReview.adoptImageVersion(ref)??await layeredImageVersions.adopt(ref);
  const creativeBatches=createCreativeBatches(service,{adoptImageVersion,restoration:projectRestoration,components:canvasComponents,batches:canvasComponentBatches,restyles:canvasRestyles,
    assembly:projectComponentRestoration,production:canvasComponentProduction,handoff,layeredImageVersions});
  const inheritance=createComponentInheritance(service,canvasComponents,canvasComponentProduction,projectComponentRestoration,layeredImageVersions,workbenchComponentAssets);
  if(dataLocation){
    service.resolveDataArtifact=dataLocation.resolveArtifact;service.dataMigration=dataLocation.hasMigration;
    service.globalStyles=createGlobalStyles(service,join(dataLocation.privateDirectory,'.global-styles'));
  }
  const clientConnection=createClientConnection({...(dataLocation?{privateDirectory:dataLocation.privateDirectory}:{}),...(bindingOptions.privateDirectory?{privateDirectory:bindingOptions.privateDirectory}:{}),...clientOptions});
  const subscription=createSubscription({readOriginalOutcome:input=>projectDialogue.readOriginalOutcome(input),privateDirectory:dataLocation?.privateDirectory,projectRoot:root,...subscriptionOptions});
  const token=randomBytes(32).toString('hex'),draftDispatchToken=randomBytes(32).toString('hex');
  const currentSession=createCurrentSession({service,verifyCurrentSession:codex.verifyCurrentSession,verifyCurrentSessionContinuity:codex.verifyCurrentSessionContinuity,recoverCurrentSessionIdentity:codex.recoverCurrentSessionIdentity,verifyAvailability:codex.verifyAvailability,inspectThread:codex.inspectThread,inspectThreadProject:codex.inspectThreadProject,createMainThread:codex.createMainThread,moveCreatedMainThread:codex.moveCreatedMainThread,transport:codex.transport,withRequestState:(envelope,decide,handoffExpiresAt)=>envelope.context?.kind==='host-diagnostic'?hostDiagnostics?.snapshotRequest(envelope,decide)??decide({status:'unknown',claimable:false}):businessRequestState(envelope,decide,handoffExpiresAt),acknowledgeRequest:acknowledgeProductionHandoff,getConnectionGeneration:clientConnection.getConnectionGeneration,knownConnectionGeneration:clientConnection.knownGeneration,directory:join(dataLocation&&dataLocation.state().source!=='environment'?dataLocation.privateDirectory:bindingOptions.privateDirectory??root,'.current-sessions'),...currentSessionOptions});
  const effectiveTransport=codex.transport?{submit:currentSession.submit}:undefined;
  let hostDiagnostics;
  const checkCapabilities=async context=>codex.checkCapabilities?codex.checkCapabilities(context):hostDiagnostics?.checkCapabilities(context)??{};
  const conversationAvailability=createConversationAvailability({service,verifyAvailability:codex.verifyAvailability,checkCapabilities,connectionGeneration:codex.connectionGeneration??clientConnection.getConnectionGeneration,...(dataLocation?{directory:join(dataLocation.privateDirectory,'.conversation-availability')}:{})});
  const draftContext=new AsyncLocalStorage();
  const visualRepairJobs=new Set();let visualRepairsClosed=false;
  const clearedVisualAttempts=new WeakSet();
  const usesSharedMainEvidence=()=>!!(draftContext.getStore()?.binding||draftContext.getStore()?.sharedMainEvidence);
  function assertDraftBinding(id,role,pageId){
    const draft=draftContext.getStore(),expected=draft?.binding;
    if(!expected)return;
    const state=service.conversationState(id);
    const actual={project:state.codexProject,generation:state.generation??0,
      planning:state.planning.current?.id??null,editing:state.editing.current?.id??null};
    if(id===draft.projectId&&isDeepStrictEqual(actual,expected))return;
    const error=new ProjectError('工作聊天绑定已变化，请重新核对原输入',409);
    error.conversationWait={projectId:id,role,pageId:pageId??null,reason:'binding-changed',bindingPath:`/api/projects/${id}/manual-binding`};
    throw error;
  }
  const scopedArtifacts=createScopedArtifacts({service,verifyHostAccess:context=>codex.verifyHostAccess?codex.verifyHostAccess(context):hostDiagnostics?.verifyHostAccess(context),...artifactOptions});
  if(codex.verifyHostProbe)hostDiagnostics=createHostDiagnostics({service,transport:effectiveTransport,unclaimedDiagnosticWake:currentSession.unclaimedDiagnosticWake,withUnclaimedQueuedDiagnostic:currentSession.withUnclaimedQueuedDiagnostic,diagnosticWakeEvidence:currentSession.diagnosticWakeEvidence,verifyDiagnosticDenial:codex.verifyDiagnosticDenial,verifyAvailability:codex.verifyAvailability,verifyProbe:async input=>{const currentSessionChallenge=await currentSession.probeChallenge(input);return codex.verifyHostProbe({...input,challenge:{...input.challenge,...(currentSessionChallenge?{currentSessionChallenge}:{})}});},checkArtifacts:scopedArtifacts.check,getConnectionGeneration:clientConnection.getConnectionGeneration,ioTimeoutMs:codex.hostDiagnosticTimeoutMs,...(dataLocation?{directory:join(dataLocation.privateDirectory,'.host-diagnostics')}:{})});
  const manualBinding=createManualBinding({service,inspectCurrentSession:currentSession.inspectBinding,checkArtifacts:scopedArtifacts.check,...(dataLocation?{privateDirectory:dataLocation.privateDirectory}:{}),...bindingOptions,getConnectionGeneration:clientConnection.getConnectionGeneration,knownConnectionGeneration:clientConnection.knownGeneration,openClient:async url=>{await clientConnection.prepareOpen();return (bindingOptions.openClient??openCodexDraft)(url);}});
  const onboarding=createProjectOnboarding({service,manualBinding});
  const planning=createReferencePlanning(service);
  const continuous=createContinuousCreation(service,planning);
  const pageCloseout=createPageCloseout(service,{assertExpectedBinding:(...args)=>checkExpectedBinding(...args)});
  const bundledRuntime=componentOptions.runtime??createWorkflowRuntime({inspectCanvasPlugin,runtimeDirectory:join(root,'.image-runtime'),configFile:join(root,'.image-runtime.json'),...(dataLocation?{runtimeDirectory:dataLocation.runtimeDirectory,configFile:join(dataLocation.privateDirectory,'image-runtime.json')}:{}),...componentOptions.runtimeOptions});
  const development=workflowDevelopment&&developmentTools?.createWorkflowDevelopment(bundledRuntime,workflowDevelopment);
  const componentRuntime=development?.runtime??bundledRuntime;
  service.workflowRuntime=componentRuntime;
  async function runtimeReport(report,projectId){
    if(!report.capabilities)return report;
    const capabilities=structuredClone(report.capabilities);
    const update=(id,status,message)=>Object.assign(capabilities.find(item=>item.id===id),{status,message});
    try{
      const {analysis,message,usage,status}=await subscription.state();
      if(analysis.ready)update('analysis','ready','本机订阅和模型检查通过，实际使用以原请求结果为准。');
      else if(analysis.code!=='subscription-model-unverified')update('analysis','blocked',(status==='connected'?usage.message:message)+' 请从「更多 → ChatGPT 订阅」核对。');
    }catch{/* 本机记录不可读时保留待核对。 */}
    // 仅读取当前工程、绑定和本次连接的有效诊断，检查不会唤起聊天。
    if(projectId&&hostDiagnostics)try{
      const role='editing';
      const {availability}=await conversationAvailability.inspect(projectId,{role});
      const binding=service.conversationState(projectId).editing?.current;
      if(availability.status==='available'&&binding?.id===availability.bindingId){
        const facts=await hostDiagnostics.checkCapabilities({workspaceId:projectId,role,binding});
        for(const id of ['imageGeneration','delegation']){
          const fact=facts[id];
          if(fact?.status==='verified')update(id,'ready',fact.message??'当前工程聊天已核实可用。');
          if(fact?.status==='unavailable')update(id,'blocked',fact.message??'当前聊天缺少所需能力，请核对 Codex 连接设置。');
        }
      }
    }catch{/* 旧工程或损坏的诊断不影响本地依赖。 */}
    return {...report,capabilities,...development&&{development:await development.report()}};
  }

  const generation=createComponentGeneration(service,{...componentOptions,runtime:componentRuntime});
  const visual=createVisualDrafts(service,planning,{generatedImagesRoot});
  const sceneVisuals=createSceneVisuals(service,generation,{visual});
  const batchVisual=createBatchVisualCreation(service,visual,planning,(project,pageId,record)=>visualCanEndWaiting(project,pageId,record,{retrySkipped:true}),codex.batchStylePlanning);
  const redesign=createSceneRedesign(service,{visual,planning});
  const stylePages=createStylePages(service,{visual,planning,guardCreation:guardRestyleContent});
  const restylePages=createRestylePages(service,{planning,stylePages});
  const batchComponents=createBatchComponentProduction(service,continuous,{planning,stylePages});
  const componentBatchScheduling=createComponentBatchScheduling(service);
  const directions=createDirectionReplacement(service,{async onReplaced(id,replacement){
    for(const imageCoordinationId of new Set(replacement.affected.map(a=>a.imageCoordinationId).filter(Boolean)))await componentImages.changed({context:{projectId:id,imageCoordinationId}});
    setImmediate(()=>{void generation.wakeQueue((original,evidence)=>componentBridge.continueCoordination(original.requestId,{record:original,evidence,mode:'production'})).catch(()=>{});});
    projectDialogue.wake(id);
  }});
  const same=(value,expected=token)=>typeof value==='string'&&Buffer.byteLength(value)===Buffer.byteLength(expected)&&timingSafeEqual(Buffer.from(value),Buffer.from(expected));
  const beginMutation=()=>dataLocation?.beginMutation();
  function wakeComponentQueue(id,match=()=>true){
    const tasks=service.current(id).componentGeneration?.tasks??[];
    if(!tasks.some(task=>['waiting','ready'].includes(task.scheduling?.state)&&match(task)))return;
    setImmediate(()=>{void generation.wakeQueue((record,evidence)=>componentBridge.continueCoordination(record.requestId,{record,evidence,mode:'production'}),
      {match:task=>task.projectId===id&&match(task),verifyClaim:record=>verifyProductionConnection(record,'component')}).catch(()=>{});});
  }
  const projectDialogue=createProjectDialogue({service,planning,canvasComponents,subscription,fetchImpl:subscriptionOptions.fetchImpl,beginMutation,
    onAnalysisSettled(id){
      wakeComponentQueue(id,task=>task.scheduling?.queueReason===earlierAnalysisWait||!!task.request?.execution?.claimWait);
    },
    async readProductionReview(id,intentId,pageId){
      return dialogueProductionReview(service,(await productionState(id)).find(entry=>entry.intent.id===intentId),pageId);
    }});
  // 已有聊天由系统处理协议关联，包括系统登记的打包版应用。
  const openHistoryLink=clientOptions.openLink??openCodexLink;
  const canCreateMainThread=()=>!!codex.createMainThread&&codex.createMainThread.available?.()!==false;
  const hostOperations=codex.routing!==false?createHostOperations({service,inspectCurrentSession:currentSession.inspectBinding,readProjectCatalog:codex.readProjectCatalog,readProjectThreads:codex.readProjectThreads,inspectThread:codex.inspectThread,openHistoryLink,...(codex.verifyCurrentSession?{reuseCurrentSession:currentSession.reuse,...(codex.createMainThread?{createCurrentSession:currentSession.create,canCreateSession:canCreateMainThread}:{}),prepareSelectedCurrentSession:currentSession.prepareSelected,inspectCurrentSessionSelection:currentSession.inspectSelection,currentSessionSelectionHistory:currentSession.selectionHistory}:{}),availability:conversationAvailability,knownConnectionGeneration:codex.knownConnectionGeneration??clientConnection.knownGeneration,transport:codex.transport,checkCapabilities,checkArtifacts:scopedArtifacts.check,verifyIdentity:bindingOptions.verifyIdentity??codex.verifyIdentity,beginMutation,...(dataLocation&&dataLocation.state().source!=='environment'?{directory:join(dataLocation.privateDirectory,'.host-operations')}:{})}):null;
  const batchReadiness=hostOperations?createBatchReadiness({service,hostOperations,getConnectionGeneration:clientConnection.getConnectionGeneration,...(dataLocation&&dataLocation.state().source!=='environment'?{directory:join(dataLocation.privateDirectory,'.batch-readiness')}:{})}):null;
  const businessTransport=codex.transport?{async submit(envelope,options){
    const c=envelope.conversation,manifest=envelope.context?.artifactManifest??c?.handoff?.artifacts;
    const result=await scopedArtifacts.verifyFrozen({id:envelope.context?.projectId,binding:c?{id:c.bindingGeneration,host:c.hostId,projectId:c.codexProjectId,threadId:c.targetThreadId,role:c.role}:null,manifest,input:envelope.context,sharedMainEvidence:usesSharedMainEvidence()});
    const invalid=result.checks.filter(check=>!check.ready);if(invalid.length)throw Object.assign(new ProjectError(invalid.map(check=>check.detail+'；'+check.files.map(f=>f.path+(f.message?'：'+f.message:'')).join('；')+'；'+(check.action??'重新检查')).join('。'),409),{delivery:'rejected',reasonCode:'scoped-artifacts-unavailable'});
    if(envelope.context?.phase==='design-advice'&&envelope.context.existingAssets){
      const context=envelope.context,project=service.current(context.projectId);
      try{
        checkExpectedBinding(project.id,context.pageId,context.expectedBinding);
        const page=service.pageFor(project,context.pageId);
        assertExistingAssetsScope(service,project,page,context.existingAssets,{start:true});
        if(!isDeepStrictEqual(page,context.page))throw new ProjectError('已有素材设计派发的起点画布已变化',409);
      }catch(error){throw Object.assign(error,{delivery:'rejected'});}
    }
    return effectiveTransport.submit(envelope,options);
  }}:undefined;
  const routing=(role,namespace,hooks)=>{
   const store=routedRequestStore(service,namespace),projectMirrorPending=new Set();
   const restoreRequest=async id=>{
    const routed=await store.restoreRequest(id),original=await hooks.restoreRequest?.(id);
    if(routed&&original){
     const a=routed.record,b=original.record,tokens=[routed.tokenDigest,...(routed.tokenDigests??[])];
     if(a.requestId!==b.requestId||a.targetThreadId!==b.targetThreadId||a.context.projectId!==b.context.projectId||a.context.inputDigest!==b.context.inputDigest||!tokens.includes(original.tokenDigest))throw new ProjectError('原请求认证存储身份冲突，请核对原请求',409);
    }
    const saved=routed??original;
    if(saved&&['submitting','unknown'].includes(saved.record.status)&&!saved.record.responseWait?.directHandoff&&hostOperations&&directHandoffKind(saved.record)===namespace){
     const handoffExpiresAt=await currentSession.handoffDeadline(saved.record);
     if(Number.isSafeInteger(handoffExpiresAt)){
      const accepted=saved.record.status==='submitting'&&Date.now()<handoffExpiresAt;
      const record={...saved.record,...(accepted?{status:'queued',lastConfirmedStatus:'queued',reasonCode:'unverified'}:{}),
       responseWait:{status:'waiting',directHandoff:true,expiresAt:new Date(handoffExpiresAt).toISOString()}};
      if(namespace==='component'){
       await store.saveRequest(record);
       if(accepted)currentSession.activateComponentHandoff(id);
      }
      return {...saved,record};
     }
    }
    if(namespace==='component'&&saved?.record.status==='queued'&&saved.record.responseWait?.directHandoff&&!saved.record.responseWait.handoffReceived)
     currentSession.activateComponentHandoff(id);
    if(namespace==='component'&&saved){
     const recovered=componentImages.restoreHandoffExecution(saved.record),record=recovered??saved.record;
     if(recovered){
      await hooks.saveRequest(record);
      await store.saveRequest(record);
     }
     if(directHandoffKind(record)==='component'&&record.responseWait?.handoffReceived&&record.execution?.reservedAt){
      const project=service.current(record.context.projectId),task=project.componentGeneration?.tasks.find(item=>item.requestId===id);
      if(task&&!requestExecutionStopped(project,id)&&(projectMirrorPending.has(id)||(task.request?.revision??0)<record.revision)){
       projectMirrorPending.add(id);
       await generation.hooks.onRecordChange(record);
       projectMirrorPending.delete(id);
      }
     }
     if(recovered)return {...saved,record};
    }
    if(namespace==='editing'&&saved&&!['completed','failed','closed'].includes(saved.record.status)){
     const known=await hooks.lookupRequest?.(id);
     if(known?.reasonCode==='service-restarted')return {...saved,record:{...saved.record,status:known.status,lastConfirmedStatus:known.lastConfirmedStatus,reasonCode:known.reasonCode,error:known.error}};
    }
    return saved;
   };
   return ({...codex,...(hostOperations?{transport:businessTransport,...store,async resolveTarget(input){
    const {projectId,pageId}=input.context??{};
    assertDraftBinding(projectId,role,pageId);
    const kind={planning:input.context?.creationId?'style-page-analysis':'reference-analysis','batch-style':'visual-draft',
      visual:'visual-draft',component:'component-generation',suite:'suite-plan'}[namespace];
    const context={...input.context,...(input.context?.kind==='page-closeout'?{kind:'page-closeout',imageRead:true}:kind?{kind}:{})};
    const target=await hostOperations.resolveTarget({...input,context},role,{sharedMainEvidence:usesSharedMainEvidence()});
    assertDraftBinding(projectId,role,pageId);
    if(namespace==='visual'&&input.context?.autoRepairOf){
      const previous=visualPageState(service.current(projectId),pageId).requests.find(record=>record.requestId===input.context.autoRepairOf);
      if(!previous||['hostId','codexProjectId','bindingGeneration'].some(key=>target.conversation[key]!==previous.conversation?.[key]))
        throw new ProjectError('原主聊天绑定已变化，请核对后重新开始。',409);
    }
    return target;
   },async verifyPreparedRequest({input,prepared,target}){
    const context=prepared.context??input.context;
    let checked;
    try{
     assertDraftBinding(context.projectId,role,context.pageId);
     const scopedContext=namespace==='batch-style'?{...input.context,kind:'visual-draft'}:context;
     checked=await hostOperations.resolveTarget({context:scopedContext,expectedBinding:input.expectedBinding},role,{sharedMainEvidence:usesSharedMainEvidence()});
     assertDraftBinding(context.projectId,role,context.pageId);
     if(checked.conversation.bindingGeneration!==target.conversation.bindingGeneration||checked.conversation.hostId!==target.conversation.hostId||checked.conversation.codexProjectId!==target.conversation.codexProjectId){const error=new ProjectError('工作聊天绑定已变化，请重新核对原输入',409);error.conversationWait={projectId:context.projectId,role,pageId:context.pageId,reason:'binding-changed'};throw error;}
    }catch(error){
     if(namespace==='visual'&&error.conversationWait&&draftContext.getStore()?.draftId&&
        await visual.discardUndeliveredAttempt(context,input.requestId))clearedVisualAttempts.add(error);
     throw error;
    }
    const manifest=checked.conversation.handoff.artifacts;
    return {context:{...context,artifactManifest:manifest},conversation:{...checked.conversation,handoff:{...checked.conversation.handoff,rulesDocuments:manifest.files.filter(f=>f.source==='installation').map(f=>f.path)}}};
  }}:{}),...hooks,...(['visual','component'].includes(namespace)?{async prepareRequest(input){
    const prepared=await hooks.prepareRequest(input),draft=draftContext.getStore();
    if(draft?.productionIntentId&&prepared.context.projectId===draft.projectId){
      prepared.context={...prepared.context,dialogueProductionIntentId:draft.productionIntentId,dialogueProductionQueuedAt:draft.productionQueuedAt};
    }
    rememberProductionExecution(service,namespace,{context:prepared.context,requestId:input.requestId});
    return prepared;
  },async onRecordChange(record,...args){
    if(namespace==='component'&&record.status==='queued'&&record.responseWait?.directHandoff&&!record.responseWait.handoffReceived)
     currentSession.activateComponentHandoff(record.requestId);
    await hooks.onRecordChange?.(record,...args);
    if(namespace==='visual'&&record.status==='completed'&&record.application?.status==='review-failed')wakeVisualRepair(record);
    if(namespace==='visual')wakeBatchVisuals(record.context.projectId);
    projectDialogue.wake(record.context.projectId);
    if(['completed','failed','closed'].includes(record.status))wakeComponentQueue(record.context.projectId,task=>!!task.request?.execution?.claimWait);
  }}:{}),async saveRequest(record,authentication){
    await hooks.saveRequest?.(record,authentication);
    if(authentication||!hooks.saveRequest||await store.restoreRequest(record.requestId))await store.saveRequest(record,authentication);
    const context=draftContext.getStore();if(context?.draftId&&namespace!=='batch-style')await pendingDrafts.registerRequest(context.projectId,context.draftId,namespace,record.requestId);
   },restoreRequest,beginMutation});};
  const scheduling=createPlanningScheduling(service,{verifyVisualExecutorExit:codex.verifyVisualExecutorExit});
  const scheduled=hooks=>(codex.executionScheduling??codex.routing)?scheduling.hooks(hooks):hooks;
  const bridge=createBridge({threadId:codex.threadId,apiPrefix:'/api/codex',...routing('editing','editing',portableHooks(service,createCodexEditing(service))),serializeSubmissions:true});
  const planningBridge=createBridge({threadId:codex.threadId,apiPrefix:'/api/planning-codex',...routing('editing','planning',scheduled(portableHooks(service,stylePages.hooks))),serializeSubmissions:true});
  const suiteBridge=createBridge({threadId:codex.threadId,apiPrefix:'/api/suite-codex',maxBodyBytes:8*1024*1024,...routing('planning','suite',portableHooks(service,service.suitePlanner.hooks)),serializeSubmissions:true});
  const visualBridge=createBridge({threadId:codex.threadId,apiPrefix:'/api/visual-codex',maxBodyBytes:128*1024,...routedRequestStore(service,'visual'),...routing('planning','visual',scheduled(portableHooks(service,visual.hooks))),
    directHandoffTiming:({context})=>batchVisual.hasQueuedApproval(context.projectId,context.approvalId)?{receiveMs:15*60*1000,startAfterReceipt:true}:undefined,
    terminalProgressOperation:'review-archived-visual',serializeSubmissions:true});
  const batchStyleBridge=createBridge({threadId:codex.threadId,apiPrefix:'/api/batch-style-codex',maxBodyBytes:2*1024*1024,
    ...routing('planning','batch-style',{async prepareRequest(input){return {context:await batchVisual.prepareStylePlan(input.context.projectId,input.context)};},
      completeRequest:batchVisual.acceptStylePlan,onRecordChange:record=>wakeBatchVisuals(record.context.projectId)}),timeoutMs:20*60*1000,serializeSubmissions:true});
  const archivedReviewStore=routedRequestStore(service,'archived-visual-review');
  const archivedReviewBridge=createBridge({apiPrefix:'/api/archived-visual-review-codex',maxBodyBytes:128*1024,
    ...archivedReviewStore,beginMutation,transport:codex.transport,timeoutMs:10*60*1000,serializeSubmissions:true,
    async resolveTarget(input){
      const {record}=visual.archivedReviewInput(input.context),{conversation,targetThreadId}=record;
      if(codex.routing){
        const thread=conversation?.codexProjectId&&await codex.inspectThread?.({threadId:targetThreadId,projectId:conversation.codexProjectId});
        if(!thread||thread.threadId!==targetThreadId||thread.host!==conversation.hostId||thread.archived)
          throw new ProjectError('无法核对原 Codex 聊天归属。请恢复原聊天后再补审。',409);
      }
      return {targetThreadId,...(conversation?{conversation:{hostId:conversation.hostId}}:{})};
    },async prepareRequest(input){
      const prepared=await visual.prepareArchivedReview(input),id=prepared.context.projectId;
      await service.save(id,undefined,service.current(id).revision);
      return prepared;
    },completeRequest:visual.acceptArchivedReview,
    resumePreparedRequest:record=>!record.pendingReturn&&(record.status==='failed'||record.status==='unknown')});
  async function attachArchivedReviewState(state){
    await Promise.all(state.batches.flatMap(batch=>batch.reviews.flatMap(review=>review.members.flatMap(member=>member.candidates
      .filter(candidate=>candidate.archivedReview).map(async candidate=>{
        const job=await archivedReviewBridge.inspectRequest(archivedReviewRequestId(candidate.id)).catch(error=>{
          candidate.archivedReviewError=error.message;
          return null;
        });
        if(!job)return;
        if(['submitting','queued','running'].includes(job.status))candidate.archivedReview='running';
        else if(job.status==='failed'||job.status==='unknown'){
          candidate.archivedReview='missing';
          candidate.archivedReviewError=job.reasonCode==='response-timeout'?'未在时限内收到补审回执，可以再次补审。':job.error;
        }
      })))));
    return state;
  }
  function wakeVisualRepair(record){
    if(visualRepairsClosed||!record?.context?.approval?.autoRepair||visualRepairJobs.has(record.requestId))return;
    const {projectId,pageId}=record.context,original=record.requestId;
    const input=visual.automaticRepairInput(projectId,pageId);
    if(input?.context.autoRepairOf!==original)return;
    visualRepairJobs.add(original);
    setImmediate(()=>draftContext.run({sharedMainEvidence:true},async()=>{
      let release;
      try{
        if(visualRepairsClosed)return;
        release=await beginMutation();
        if(visual.automaticRepairInput(projectId,pageId)?.context.autoRepairOf!==original)return;
        visualBridge.setOrigin(`http://127.0.0.1:${server.address().port}`);
        if(!hostOperations){await verifyProductionConnection(record,'visual');await visualBridge.submit(input);return;}
        const binding=service.conversationState(projectId,{pageId}).planning.current;
        if(!binding||binding.id!==record.conversation?.bindingGeneration||binding.threadId!==record.targetThreadId)
          throw new ProjectError('原主聊天绑定已变化，请核对后重新开始。',409);
        const {draft}=await pendingDrafts.save(projectId,{id:input.requestId,operation:{path:'/api/visual-codex/requests',input},inlinePreflight:true});
        if(draft.stage==='preparing'){wakePreparations(projectId);return;}
        if(['submitted','unknown','cancelled','rejected'].includes(draft.stage))return;
        if(draft.preparation?.status==='prepared'){await pendingDrafts.resume(projectId,draft.id);return;}
        const reviewed=await pendingDrafts.review(projectId,draft.id,{});
        if(!reviewed.canStart)throw new ProjectError(reviewed.changes[0]??'自动修订范围需要重新核对。',409);
        const confirmed=await pendingDrafts.review(projectId,draft.id,{confirmed:true,reviewProof:reviewed.reviewProof});
        const result=await pendingDrafts.submit(projectId,draft.id,{confirmed:true,revision:confirmed.draft.revision,autoCheckBoundChat:true});
        if(result.draft.stage==='preparing')wakePreparations(projectId);
        else if(result.notDispatched)throw new ProjectError(result.error??'自动修订尚未提交。',409);
      }catch(error){
        try{
          if(await visualBridge.inspectRequest(input.requestId))return;
          const attempt=visual.state(projectId,pageId).attempts.find(item=>item.requestId===input.requestId);
          if(attempt)await visual.discardUndeliveredAttempt(attempt.context,input.requestId);
          const project=service.current(projectId),candidate=project.visualDrafts?.candidates.find(item=>item.requestId===original);
          if(pausedBatchVisualApproval(project,record.context.approvalId))return;
          if(candidate){candidate.autoRepairFailure=`自动修订尚未提交。${error.message}`;project.revision++;await service.save(projectId);}
        }catch{}
      }finally{release?.();visualRepairJobs.delete(original);wakeBatchVisuals(projectId);}
    }));
  }
  function draftBridgeSubmission(bridge,makeInput,{eligible=()=>true,resumeMembers=false}={}){
    let accepted=false;
    return async value=>{
      const input=makeInput(value);
      try{
        const result=await bridge.submit(input);
        accepted=true;
        return result;
      }catch(error){
        if(draftContext.getStore()?.binding&&(!accepted||resumeMembers)&&error.conversationWait){
          const proof=await bridge.proveUnsent(input,error).catch(()=>null);
          if(proof&&eligible(proof,error,input)){
            if(accepted)error.partialSubmission=true;
            else error.notDispatched=true;
          }
        }
        throw error;
      }
    };
  }
  const componentThreadId=hostOperations?null:codex.threadId;
  const checkExpectedBinding=(id,pageId,expected)=>{
    if(expected===undefined)return;
    if(!hostOperations)throw new ProjectError('工程主聊天的双职责绑定不可用，请保留原请求',409);
    hostOperations.assertExpectedBinding(id,pageId,expected);
  };
  const prepareDispatch=async(id,role,pageId,kind=role==='planning'?'reference-analysis':'component-generation',expectedBinding,{reuseSharedMain=false,imageRead=false,referenceIds=[]}={})=>{
    assertDraftBinding(id,role,pageId);
    checkExpectedBinding(id,pageId,expectedBinding);
    const context={projectId:id,kind,imageRead,...(pageId?{pageId}:{}),...(referenceIds.length?{referenceIds}:{})};
    let target;
    try{
      target=await hostOperations?.resolveTarget({context,expectedBinding},
        role,{reuseSharedMain,sharedMainEvidence:reuseSharedMain||usesSharedMainEvidence()});
    }catch(error){
      if(error.readiness)error.preflight={...preflightRecovery(error.readiness),context};
      throw error;
    }
    assertDraftBinding(id,role,pageId);
    return target;
  };
  const beforeDispatch=async action=>{
    try{return await action();}catch(error){
      if(draftContext.getStore()?.binding&&error.conversationWait)error.notDispatched=true;
      throw error;
    }
  };
  const prepareBatch=async(id,batch,input={})=>{
    if(!batch||input.enabled===false)return;
    assertPriorProductionPreservation(service,id,batch);
    checkExpectedBinding(id,batch.pageId,batch.confirmation?.expectedBinding);
    assertBatchExecution(service,id,batch);
    assertBatchAuthorization(service,service.current(id),batch);
    const tasks=service.current(id).componentGeneration?.tasks??[];
    if(batch.members.some(m=>m.kind!=='qualified-version'&&!m.dispatchError&&!tasks.some(t=>t.requestId===m.requestId)))await prepareDispatch(id,'editing',batch.pageId);
  };
  const localCreation=async(id,action)=>{
    const project=service.current(id),before=structuredClone(project);
    try{return await action();}catch(error){
      // 此边界尚未进入 prepareBatch/advance；仅完整回滚的本地事务可证明未派发。
      if(service.current(id)===project&&isDeepStrictEqual(project,before))error.notDispatched=true;
      throw error;
    }
  };
  const advance=async(id,input,{canRearm=false}={})=>{
    const original=service.current(id).componentGeneration?.tasks.find(task=>task.assemblyScope?.batchId===input.batchId&&task.request?.context?.dialogueProductionIntentId)?.request.context;
    const bridgeSubmit=draftBridgeSubmission(componentBridge,v=>({...v,targetThreadId:v.expectedBinding?.targetThreadId??componentThreadId}),
      {eligible:(proof,error,v)=>canRearm&&proof.phase==='resolve-target'&&v.context?.kind!=='page-closeout'&&
        !service.current(id).componentGeneration?.tasks.some(task=>task.requestId===proof.requestId)});
    const submit=v=>{
      const send=()=>bridgeSubmit(v);
      if(!original||draftContext.getStore()?.draftId||v.context?.kind==='page-closeout')return send();
      return draftContext.run({...draftContext.getStore(),projectId:id,draftId:original.dialogueProductionIntentId,
        productionIntentId:original.dialogueProductionIntentId,productionQueuedAt:original.dialogueProductionQueuedAt},send);
    };
    if(input.onlyIfReviewUnstarted===true)return pageCloseout.advance(id,input.batchId,submit,{onlyIfReviewUnstarted:true});
    const report={reportConversationWait:!!draftContext.getStore()?.binding};
    await advanceAssemblyBatch(service,id,input,submit,report);
    const resumed=await generation.resumePreservedDelivery(id,input.batchId);
    for(const saved of resumed)if(saved.observation)await continuous.observeDelivery(id,saved.taskId,saved.observation);
    if(resumed.length)await advanceAssemblyBatch(service,id,{...input,automatic:true},submit,report);
    return pageCloseout.advance(id,input.batchId,submit,{automatic:input.automatic===true,onlyIfUnstarted:input.onlyIfUnstarted===true});
  };
  const advanceVisuals=(id,input)=>sceneVisuals.advance(id,input,draftBridgeSubmission(componentBridge,v=>({...v,targetThreadId:componentThreadId}),
    {eligible:proof=>proof.phase==='resolve-target'&&!service.current(id).componentGeneration?.tasks.some(task=>task.requestId===proof.requestId)}),
    {reportConversationWait:!!draftContext.getStore()?.binding});
  const withSharedMainEvidence=action=>{
    const context=draftContext.getStore();
    return draftContext.run({...context,binding:undefined,sharedMainEvidence:true},action);
  };
  const componentImages=createComponentImageCoordination(service);
  const productionHooks=(codex.componentExecution??codex.routing!==false)?componentExecutionHooks(service,generation.hooks,{images:componentImages}):generation.hooks;
  const isCloseout=record=>record.context?.kind==='page-closeout';
  const closeoutProgress=()=>{throw new ProjectError('页级收尾只处理文字、装配与整屏审核；图片调用仍须原单件任务许可',409);};
  const componentHooks={...productionHooks,
    prepareRequest:input=>isCloseout(input)?pageCloseout.hooks.prepareRequest(input):productionHooks.prepareRequest(input),
    saveRequest:(record,...args)=>isCloseout(record)?undefined:productionHooks.saveRequest?.(record,...args),
    progressRequest:(record,event)=>isCloseout(record)?closeoutProgress():productionHooks.progressRequest(record,event),
    terminalProgressRequest:(record,event)=>isCloseout(record)?closeoutProgress():productionHooks.terminalProgressRequest(record,event),
    completeRequest:(record,event)=>isCloseout(record)?pageCloseout.hooks.completeRequest(record,event):productionHooks.completeRequest(record,event)};
  const finalComponentHooks={...componentHooks,progressRequest:(record,event)=>event.result?.operation==='execution-reconcile'?taskContinuation.reconcile(record,event):componentHooks.progressRequest(record,event),async completeRequest(record,event){
    const result=await componentHooks.completeRequest(record,event);
    if(event.result?.assemblyObservation){
      try{result.layoutObservation=await continuous.observeDelivery(record.context.projectId,record.context.id,event.result.assemblyObservation);}
      catch(error){result.layoutObservation={status:'pending',message:`合格素材已保留，布局登记待核对：${error.message}`};}
      result.project=structuredClone(service.current(record.context.projectId));
    }
    return result;
  },async onRecordChange(record,change){
    if(isCloseout(record)){await pageCloseout.hooks.onRecordChange(record);if(record.status==='completed')void withSharedMainEvidence(()=>advance(record.context.projectId,{batchId:record.context.batchId,automatic:true})).catch(()=>{});return;}
    await generation.hooks.onRecordChange(record);
    await componentImages.changed(record);
    if(!change?.coordinationOnly)setImmediate(()=>{void generation.wakeQueue((original,evidence)=>componentBridge.continueCoordination(original.requestId,{record:original,evidence,mode:'production'})).catch(()=>{});});
    if(change?.coordinationOnly||productionRestartRequired(service,'component',record))return;
    for(const proposal of service.current(record.context.projectId).sceneVisuals?.proposals??[])if(proposal.enabled&&proposal.members.some(m=>m.requestId===record.requestId)){
      void withSharedMainEvidence(()=>advanceVisuals(record.context.projectId,{proposalId:proposal.id,automatic:true})).catch(error=>{proposal.lastError=error.message;void service.save(record.context.projectId).catch(()=>{});});
    }
    for(const batch of service.current(record.context.projectId).sceneAssembly?.batches??[])if(batch.enabled&&batch.members.some(m=>m.requestId===record.requestId)){
      // 持久回写完成后继续批次；不等待正在提交的同一调度锁。
      void withSharedMainEvidence(()=>advance(record.context.projectId,{batchId:batch.id,automatic:true})).then(()=>continuous.assemble(record.context.projectId,batch.id)).catch(error=>{batch.lastError=error.message;void service.save(record.context.projectId).catch(()=>{});});
    }
  }};
  const componentBridge=createBridge({threadId:componentThreadId,apiPrefix:'/api/component-codex',...routing('editing','component',portableHooks(service,finalComponentHooks)),
   serializeSubmissions:true,runRecordUpdate:(record,update,options)=>updateComponentRequest(service,record,update,options)});
  async function startIndependentComponent(id,approvalId,host,workflow){
    const input=workflow.requestInput(id,approvalId);
    const {pageId,expectedBinding}=input.context;
    const fresh=!!hostOperations&&!expectedBinding&&
      !service.current(id).componentGeneration?.tasks.some(task=>task.requestId===input.requestId)&&
      !await componentBridge.inspectRequest(input.requestId);
    if(fresh&&!service.conversationState(id).editing.current)await workflow.validate(id,approvalId);
    const target=await prepareDispatch(id,'editing',pageId,'component-generation',expectedBinding,{reuseSharedMain:fresh});
    componentBridge.setOrigin(`http://${host}`);
    const submit=()=>componentBridge.submit({...input,...(expectedBinding===undefined?{}:{expectedBinding}),
      targetThreadId:fresh?target.targetThreadId:expectedBinding?.targetThreadId??componentThreadId});
    return fresh?draftContext.run({sharedMainEvidence:true},submit):submit();
  }
  async function acknowledgeProductionHandoff(envelope,proof,verifyScope){
    const {projectId}=envelope.context;
    const stage=directHandoffKind(envelope);
    if(!stage)throw new ProjectError('接收回执与原制作范围不匹配',409);
    const producer=stage==='visual'?visualBridge:componentBridge;
    await clientConnection.getConnectionGeneration();
    return service.candidateOperation(projectId,()=>withWorkflowAdmission(service,projectId,()=>producer.acknowledgeDirectHandoff(envelope,proof,record=>{
      verifyScope();
      assertRequestExecution(service,projectId,record.requestId);
      assertApprovalExecution(service,projectId,stage==='visual'?record.context.approvalId:record.context.approval.id);
      assertProductionDispatch(service,stage,record,{wait:false});
      const project=service.current(projectId);
      const mirrored=stage==='visual'?project.visualDrafts?.requests.find(item=>item.requestId===record.requestId)
        :project.componentGeneration?.tasks.find(item=>item.requestId===record.requestId)?.request;
      return !isDeepStrictEqual(mirrored?.responseWait,record.responseWait);
    })));
  }
  async function businessRequestState(envelope,decide,handoffExpiresAt){
    const production=envelope.context?.kind==='component-generation-continue',continuation=production||envelope.context?.kind==='component-generation-resume',requestId=continuation?envelope.context.originalRequestId:envelope.requestId;
    const sources=[['editing','codex',bridge],['planning','planning-codex',planningBridge],['suite','suite-codex',suiteBridge],['visual','visual-codex',visualBridge],['component','component-codex',componentBridge],['batch-style','batch-style-codex',batchStyleBridge]];
    const callbackPath=new URL(envelope.callback.url).pathname,source=sources.find(([,prefix])=>callbackPath===`/api/${prefix}/callback/${requestId}`);
    if(!source)return decide({status:'unknown',claimable:false});
    const persisted=await routedRequestStore(service,source[0]).snapshotRequest(requestId);
    // 文件读取之后同步复核内存；原请求终态与领取决定之间没有异步间隙。
    const records=[persisted,source[2].snapshotRequest(requestId)].filter(Boolean),c=envelope.conversation;
    const matches=r=>r.requestId===requestId&&r.context?.projectId===envelope.context?.projectId&&r.targetThreadId===envelope.targetThreadId&&r.conversation?.bindingGeneration===c?.bindingGeneration&&r.conversation?.hostId===c?.hostId&&r.conversation?.role===c?.role&&r.conversation?.codexProjectId===c?.codexProjectId;
    if(!records.length||records.some(r=>!matches(r)))return decide({status:'unknown',claimable:false});
    const latest=records.reduce((a,b)=>(b.revision??0)>(a.revision??0)?b:a);
    if(continuation){
      const alias=production?'productionDelivery':'coordinationDelivery',history=production?'productionDeliveries':'coordinationDeliveries';
      const deliveries=records.flatMap(r=>[r[alias],...Object.values(r[history]??{})]).filter(d=>d?.id===envelope.requestId);
      const pending=deliveries.length>0&&deliveries.every(d=>['submitting','queued'].includes(d.status));
      const context=latest.coordinationContext,frozenContext={...envelope.context};for(const field of ['kind','originalRequestId','evidence'])delete frozenContext[field];
      const scope=context?.requestId===requestId&&context.projectId===envelope.context.projectId&&context.taskId===envelope.context.taskId&&records.every(r=>r.coordinationContext&&isDeepStrictEqual(JSON.parse(JSON.stringify(r.coordinationContext)),frozenContext));
      const checkpoint=context?.checkpoint??'legacy',bound=deliveries.every(d=>(d.checkpoint??'legacy')===checkpoint);
      if(!production){
        const probe=context?.recoveryProbe,value=service.projects.get(envelope.context.projectId)?.taskContinuation?.requests?.['component:'+requestId];
        const verifiedProbe=!probe||probe.digest===checkpoint&&probe.operationId===value?.operationId&&isDeepStrictEqual(probe,value?.challenge);
        // 独立协调交付仅保留既有核对/原返回保全权限，不恢复原业务或图片许可。
        return decide({status:pending&&scope&&bound&&verifiedProbe?'queued':'unknown',claimable:source[0]==='component'&&pending&&scope&&bound&&verifiedProbe});
      }
      const terminal=records.find(r=>['completed','failed','closed'].includes(r.status));
      return decide({status:terminal?.status??latest.status,claimable:!terminal&&pending&&scope&&bound&&context.canContinue===true&&['submitting','queued'].includes(latest.status)&&!records.some(r=>['unknown','running'].includes(r.status))});
    }
    const wait=latest.responseWait;
    const handoffReceived=wait?.handoffReceived;
    const reply=(status,claimable)=>decide({status,claimable,...(handoffReceived?{handoffReceived,expiresAt:wait.expiresAt}:{})});
    const terminal=records.find(r=>['completed','failed','closed'].includes(r.status));
    if(terminal)return reply(terminal.status,false);
    if(source[0]==='batch-style'&&!batchVisual.activeStyleRequest(envelope.context.projectId,envelope.context,requestId))return reply('stopped',false);
    if(Number.isSafeInteger(handoffExpiresAt)){
      if(!latest.execution?.startedAt&&!(Date.now()<(wait?.directHandoff?Date.parse(wait.expiresAt):handoffExpiresAt)))
       return reply('unknown',false);
      const stage=source[0],project=service.projects.get(envelope.context.projectId);
      if(stage==='component'&&!(persisted?.responseWait?.directHandoff&&['queued','running'].includes(persisted.status)))
       return reply(latest.status,false);
      if(stage==='component'&&project&&requestExecutionStopped(project,requestId))return reply('stopped',false);
      const entry=project&&productionRecords(project).find(item=>item.stage===stage&&item.requestId===requestId);
      const control=entry&&productionControl(project,entry);
      if(['paused','stopped','replaced'].includes(control?.state))return reply(control.state,false);
      if(['submitting','queued'].includes(latest.status)&&productionRestartRequired(service,stage,latest))return reply('interrupted',false);
    }
    return reply(latest.status,['submitting','queued'].includes(latest.status)&&!records.some(r=>['unknown','running'].includes(r.status)));
  }
  async function verifyProductionConnection(record,stage){
    if(hostOperations){
      const role=stage==='visual'?'planning':'editing';
      const current=await hostOperations.resolveTarget({context:record.context,expectedBinding:record.context.expectedBinding},role,{sharedMainEvidence:true});
      if(current.targetThreadId!==record.targetThreadId||['hostId','codexProjectId','bindingGeneration'].some(key=>current.conversation[key]!==record.conversation?.[key]))
        throw new ProjectError('原制作聊天身份或绑定已变化，请保留原请求并核对。',409);
      const checked=await scopedArtifacts.verifyFrozen({id:record.context.projectId,manifest:record.context.artifactManifest,
        binding:{id:record.conversation.bindingGeneration,host:record.conversation.hostId,projectId:record.conversation.codexProjectId,threadId:record.targetThreadId,role},input:record.context,sharedMainEvidence:true});
      if(checked.checks.some(check=>!check.ready))throw new ProjectError('原制作聊天的素材或冻结输入待核对。',409);
    }else if(record.targetThreadId!==codex.threadId)throw new ProjectError('原制作聊天身份待核对。',409);
  }
  const taskContinuation=createTaskContinuation({service,generation,visual,verifyProductionConnection,bridges:{component:componentBridge,visual:visualBridge,analysis:planningBridge},verifyTaskRecovery:codex.verifyTaskRecovery,getConnectionGeneration:clientConnection.getConnectionGeneration});
  // 仅依据真实当前成员判定本地复用；预算为零本身不构成绕过外部预检的依据。
  const localDraft=async draft=>{
    const {path,input}=draft.operation,p=service.current(draft.projectId);
    const qualified=async members=>{if(!members.length||members.some(m=>m.kind!=='qualified-version'))return false;for(const member of members)await checkedQualifiedVersion(service,p.id,member.sourceComponentId,member.versionId);return true;};
    if(/\/(?:continuous-create|(?:style|restyle)-page-create)$/.test(path)){
      const creation=p.stylePages?.creations.find(c=>input.creationId?c.id===input.creationId:c.pageId===input.pageId);
      const state=creation?stylePages.listState(p.id,creation.pageId):continuous.inspect(p.id,input.pageId),ids=input.componentIds??state.draft?.rows.map(r=>r.id);
      if(!ids?.length||ids.some(id=>!state.scope.members.some(m=>m.componentId===id)))return false;
      return qualified(ids.map(id=>state.scope.members.find(m=>m.componentId===id)));
    }
    if(/\/advance-assembly$/.test(path)){const batch=p.sceneAssembly?.batches.find(b=>b.id===input.batchId);return batch?qualified(batch.members):false;}
    if(/\/batch-components\/advance$/.test(path))return batchComponents.localExecution(p.id,{...input,readyPageIds:draft.scope.readyPageIds});
    return false;
  };
  const preparationContext=draft=>{
    const body=draft.operation.input,context={...body,...body.context,role:draft.role,kind:businessOperationKind(draft.operation.path,body)};
    if(context.kind==='suite-plan'){
      if(body.phase!=='design-advice')context.imageRead=true;
      else if(Array.isArray(body.referenceBindings)&&body.referenceBindings.length){
        context.referenceIds=[...new Set(body.referenceBindings.map(binding=>binding?.referenceId).filter(id=>typeof id==='string'&&id))];
        context.imageRead=true;
      }
    }
    if(/\/continuous-create$/.test(draft.operation.path)){
      const p=service.current(draft.projectId),list=p.referencePlanning?.versions.find(v=>v.digest===body.listDigest),frozen=list?.basis.references.find(r=>r.id===list.basis.visualBasis.referenceId),source=p.referencePlanning?.references.find(r=>r.id===frozen?.id&&!r.deletedAt);
      if(source&&frozen){context.source={...source,sha256:frozen.sha256};context.referenceIds=[...new Set([...(context.referenceIds??[]),source.id])];}
    }
    return context;
  };
  function assemblyPreflightKind(id,batchId){
    const batch=service.current(id).sceneAssembly?.batches.find(batch=>batch.id===batchId);
    return batch?.members.length&&service.assemblyState(id,batchId).members.every(member=>member.production==='qualified')?
      'page-closeout':'component-generation';
  }
  function batchComponentReview(id,input){
    return service.current(id).batchComponentProduction?.batches.find(batch=>batch.batchId===input.batchId)
      ?.reviews.find(review=>review.id===input.reviewId);
  }
  async function validateBatchScope(id,readinessId,selected,ready,{allowFull=false}={}){
    if(!batchReadiness||selected.length<2)return;
    if(readinessId){
      // 内联提交在本次业务上下文逐页检查能力，已冻结总览仍核对范围与绑定。
      await batchReadiness.validateScope(id,readinessId,ready,selected,{checkReadiness:!allowFull});
      return;
    }
    if(!allowFull||!Array.isArray(ready)||ready.length!==selected.length||!selected.every(pageId=>ready.includes(pageId)))
      throw new ProjectError('请先明确确认批量聊天总览与就绪业务范围',409);
  }
  function preflightRecovery(result){
    const {checks=[],availability,binding,currentSession,conversationWait,message}=result;
    const canDiagnose=!!hostDiagnostics&&!!binding&&availability?.status==='available'&&conversationWait?.reason==='capability-required'&&
      !checks.some(check=>check.id==='artifacts'&&!check.ready);
    return {ready:result.ready,checks,availability,conversationWait,message,canDiagnose,
      ...(conversationWait?.reason==='current-session-required'&&currentSession?.operationId&&binding?
        {renewal:{operationId:currentSession.operationId,threadId:binding.threadId,role:binding.role}}:{})};
  }
  async function draftPreflight(draft,{includeContext=false,automatic=false}={}){
    if(!hostOperations)return {ready:true};
    const {path,input}=draft.operation,{selectedPageIds,readyPageIds}=draft.scope,inline=inlineDraftPreflight(draft);
    const p=service.current(draft.projectId);
    const assembly=path.endsWith('/advance-assembly')?p.sceneAssembly?.batches.find(batch=>batch.id===input.batchId):null;
    const suite=path==='/api/suite-codex/requests'?p.suitePlanning?.requests.find(entry=>entry.key===input.context?.requestKey):null;
    const frozenBinding=assembly?.confirmation?.expectedBinding??suite?.context?.expectedBinding;
    if(frozenBinding)checkExpectedBinding(draft.projectId,assembly?.pageId??suite?.context?.pageId,frozenBinding);
    if(draft.role==='editing'&&!componentAnalysisOperation(path))
      await validateBatchScope(draft.projectId,draft.batchReadinessId,selectedPageIds,readyPageIds,{allowFull:inline});
    if(await localDraft(draft))return {ready:true};
    const context=preparationContext(draft);
    const visualReview=path.endsWith('/batch-visual/advance')?p.batchVisualCreation?.batches.find(batch=>batch.batchId===input.batchId)
      ?.reviews.find(review=>review.id===input.reviewId):null;
    const quickBatch=!!visualReview?.canvasOperationId;
    const groupedVisualCheck=automatic&&visualReview&&includeContext;
    const diagnosticContexts=[],diagnosticImages=new Set();
    let diagnosticReport;
    const componentReview=path.endsWith('/batch-components/advance')?batchComponentReview(draft.projectId,input):null;
    let sharedBinding;
    const pages=quickBatch?[...(automatic?readyPageIds:[]),undefined]:readyPageIds.length?readyPageIds:[context.pageId];
    for(const pageId of pages){
      if(path.endsWith('/batch-components/advance')&&await batchComponents.localExecution(draft.projectId,{...input,readyPageIds:[pageId]}))continue;
      const assemblyId=componentReview?.members.find(member=>member.source.pageId===pageId)?.assemblyBatchId??
        (path.endsWith('/advance-assembly')?input.batchId:undefined);
      const kind=assemblyId?assemblyPreflightKind(draft.projectId,assemblyId):context.kind;
      const member=pageId&&visualReview?.members.find(member=>member.source.pageId===pageId);
      if(member&&(member.submittedAt||member.priorRequestId||p.visualDrafts?.requests.some(r=>r.requestId===member.requestId)||
        p.visualDrafts?.attempts.some(a=>a.requestId===member.requestId)))continue;
      const scopedContext={...context,pageId,kind,imageRead:context.imageRead||kind==='page-closeout',
        ...(member?.input?{inputDigest:member.input.digest,approvalId:member.approvalId}:{})};
      const result=await hostOperations.preflight(draft.projectId,scopedContext,
        {reuseSharedMain:inline&&!frozenBinding});
      if(!result.ready){
        const recovery=preflightRecovery(result);
        // 快速批量已有逐项派发保护。明确失败的成员留给该路径单独报告。
        if(quickBatch&&pageId&&(!recovery.canDiagnose||result.checks.some(check=>['unavailable','denied','blocked'].includes(check.status))))continue;
        if(recovery.canDiagnose){
          const diagnostic=await hostDiagnostics.inspectRecovery(draft.projectId,draft.role,{draftId:draft.id,kind,pageId});
          if(diagnostic)recovery.diagnostic=diagnostic;
        }
        const report={...result,recovery,...(includeContext?{scopedContext}:{})};
        if(!groupedVisualCheck||!member||!recovery.canDiagnose||recovery.diagnostic||
          result.checks.some(check=>['unavailable','denied','blocked'].includes(check.status)))return report;
        const images=result.artifacts.files.filter(file=>/\.(?:png|webp|jpe?g)$/i.test(file.path)).map(file=>file.path);
        // 每组检查少量原图，重复风格图沿同一次文件证据复用。
        const groupLimit=8;
        if(diagnosticContexts.length&&new Set([...diagnosticImages,...images]).size>groupLimit)break;
        diagnosticReport??=report;
        diagnosticContexts.push(scopedContext);
        for(const image of images)diagnosticImages.add(image);
        if(diagnosticContexts.length>=groupLimit||diagnosticImages.size>=groupLimit)break;
        continue;
      }
      sharedBinding??=result.sharedBinding;
    }
    return diagnosticReport?{...diagnosticReport,batchDiagnosticContexts:diagnosticContexts}:{ready:true,sharedBinding};
  }
  async function recoverDraftPreflight(id,draftId,action,body){
    const draft=await pendingDrafts.readForPreflight(id,draftId);
    const result=await draftPreflight(draft,{includeContext:true}),report=result.recovery??preflightRecovery(result);
    const rechecking=canRecheckVisualPreflight(draft),canDiagnose=report.canDiagnose&&['waiting','ready'].includes(draft.stage)&&!rechecking;
    if(action==='preflight'&&rechecking){
      const diagnostic=await hostDiagnostics?.inspect(id,draft.preparation.operation.operation.operationId);
      if(diagnostic?.operation?.state!=='verified')throw new ProjectError(diagnostic?.operation?.message??'原只读检查尚未通过，请核对原检查。',409);
    }
    if(action==='preflight')return {...report,canDiagnose};
    if(body.confirmed!==true||!canDiagnose)throw new ProjectError('当前范围尚未满足只读诊断条件，请重新核对业务能力。',409);
    const reviewed=await pendingDrafts.review(id,draftId,{});
    if(reviewed.draft.revision!==draft.revision||(!reviewed.canStart&&!reviewed.bindingChangedOnly))
      throw new ProjectError('原任务范围需要重新审阅，请在当前功能核对后再诊断。',409);
    const {kind,pageId}=result.scopedContext;
    const diagnostic=await hostDiagnostics.prepare(id,{confirmed:true,role:draft.role,context:result.scopedContext},
      {expectedBindingId:result.binding.id,recoveryIntent:{draftId,kind,pageId}});
    return {...report,diagnostic:diagnostic.operation};
  }
  function visualHandoffExpired(record){
    const wait=record?.responseWait,execution=record?.execution;
    return directHandoffKind(record??{})==='visual'&&record.status==='unknown'&&record.reasonCode==='response-timeout'&&
      record.lastConfirmedStatus==='queued'&&record.receipt?.delivery==='direct'&&record.receipt.handoffAcknowledgement===true&&
      wait?.directHandoff&&wait.status==='expired'&&Date.parse(wait.expiresAt)<=Date.now()&&!wait.handoffReceived&&
      execution?.state==='queued'&&!execution.reservedAt&&!execution.startedAt&&!execution.executorId&&
      !record.pendingReturn&&!record.persistenceError&&!record.source&&!record.application;
  }
  function visualWaitingCanClose(record){
    return visualHandoffExpired(record)||visualDispatchWaitExpired(record)&&!record.pendingReturn&&
      !record.persistenceError&&!record.source&&!record.application?.dispatchGranted;
  }
  function visualCanEndWaiting(project,pageId,record,{retrySkipped=false}={}){
    if(!visualWaitingCanClose(record)||record.context?.projectId!==project.id||record.context?.pageId!==pageId||
      record.context.dialogueProductionIntentId||project.portableRecovery?.requestIds?.includes(record.requestId)||requestExecutionStopped(project,record.requestId))return false;
    const control=taskControlFor(project,'visual',record.requestId);
    if(control&&!(retrySkipped&&control.batchTimeout))return false;
    const {attempts,requests,candidates,approvals,input}=visualPageState(project,pageId);
    const attempt=attempts.find(item=>item.id===record.context.attemptId&&item.requestId===record.requestId);
    const saved=requests.find(item=>item.requestId===record.requestId);
    const approval=approvals.find(item=>item.id===record.context.approvalId);
    return !!(attempt&&attempt.status==='unknown'&&!attempt.dispatchedAt&&!attempt.startedAt&&!attempt.completedAt&&
      attempt.approvalId===approval?.id&&approval?.callAuthorized&&
      approval.inputDigest===record.context.inputDigest&&input?.digest===record.context.inputDigest&&
      visualWaitingCanClose(saved)&&saved.context.requestDigest===record.context.requestDigest&&
      isDeepStrictEqual(saved.responseWait,record.responseWait)&&!candidates.some(item=>item.requestId===record.requestId||item.attemptId===attempt.id));
  }
  async function confirmedUnstartedVisual(project,pageId,requestId,options){
    const saved=await routedRequestStore(service,'visual').snapshotRequest(requestId),live=visualBridge.snapshotRequest(requestId);
    if(!visualCanEndWaiting(project,pageId,saved,options)||live&&(!visualWaitingCanClose(live)||live.revision!==saved.revision))
      throw new ProjectError('未能确认这次生图尚未开始，请核对原请求。',409);
    return saved;
  }
  async function skipBatchVisualTimeout(id,pageId,requestId){
    return withWorkflowAdmission(service,id,async()=>{
      try{await confirmedUnstartedVisual(service.current(id),pageId,requestId);}
      catch(error){if(error.status===409)return;throw error;}
      const operationId='batch-visual-timeout-'+createHash('sha256').update(requestId).digest('hex').slice(0,32);
      await saveTaskControl(service,id,{stage:'visual',requestId,action:'stop',operationId,batchTimeout:true},()=>{});
    });
  }
  async function endUnstartedVisual(id,{pageId,requestId,confirmed}={}){
    if(confirmed!==true||typeof pageId!=='string'||typeof requestId!=='string'||!/^[\w-]{1,200}$/.test(requestId))
      throw new ProjectError('请确认要结束等待的原生图。',400);
    const operationId='visual-wait-'+createHash('sha256').update(requestId).digest('hex').slice(0,32);
    return service.candidateOperation(id,()=>withWorkflowAdmission(service,id,async()=>{
      const project=service.current(id);
      const previous=taskControlFor(project,'visual',requestId);
      const attempt=visualPageState(project,pageId).attempts.find(item=>item.requestId===requestId);
      if(previous?.operationId===operationId&&attempt)return {control:previous,inputDigest:attempt.context.inputDigest};
      const saved=await confirmedUnstartedVisual(project,pageId,requestId);
      const control=await saveTaskControl(service,id,{stage:'visual',requestId,action:'stop',operationId},()=>{});
      return {control,inputDigest:saved.context.inputDigest};
    }));
  }
  async function visualRequestStatus(id,pageId,requestId){
    const project=service.current(id);
    service.pageFor(project,pageId);
    const {requests,attempts,candidates,input,approvals}=visualPageState(project,pageId);
    const nonBlocking=['completed','failed','closed','not_dispatched','awaiting_review'];
    let draftList;
    const pageDrafts=()=>draftList??=(async()=>((await pendingDrafts.list(id,{includeCancelled:true})).drafts).filter(d=>
      d.operation.path==='/api/visual-codex/requests'&&d.operation.input.context?.pageId===pageId))();
    function savedDraftThread(draft){
      const savedBinding=draft?.sourceBasis?.binding?.planning,planning=savedBinding&&service.conversationState(id,{pageId}).planning;
      return planning&&[planning.current,...planning.history].find(binding=>binding?.id===savedBinding)?.threadId;
    }
    async function automaticStatus(draft){
      if(!draft?.preparation?.automatic||draft.requestId||!['preparing','ready'].includes(draft.stage))return null;
      const checking=draft.stage==='preparing'&&!['unknown','blocked'].includes(draft.preparation.status);
      if(checking)wakePreparations(id);
      const feedback=preparationFeedback(draft.preparation,'生图');
      const diagnostic=draft.preparation.operation?.operation,diagnosticId=diagnostic?.operationId;
      const expired=diagnostic?.state==='expired';
      const noDispatch=!draft.requestRefsError&&draft.requestRefs?.length===0;
      const approvalDenied=diagnostic?.state==='blocked'&&!!diagnostic.approvalDenied;
      const canContinue=!checking&&expired&&noDispatch&&await hostDiagnostics?.retryable(id,diagnosticId);
      return {requestId:draft.operation.input.requestId,state:checking?'checking_host':'preflight_failed',blocking:checking,
        targetThreadId:savedDraftThread(draft),hostCheckDelayed:checking&&feedback.delayed||expired,
        ...(expired&&noDispatch&&!canContinue?{watchHostCheck:true}:{}),
        ...(approvalDenied?{hostCheckApprovalDenied:true}:{}),
        ...(noDispatch?{stopCheck:{draftId:draft.id}}:{}),
        ...(canContinue?{continueCheck:{draftId:draft.id,diagnosticId}}:{}),
        ...(noDispatch&&canRecheckVisualPreflight(draft)?{recheckPreflight:{draftId:draft.id,revision:draft.revision}}:{}),
        message:canContinue?'主聊天检查已到时限。需求已保存，生图尚未提交。可发起新检查并继续。':checking?feedback.message:
          `生图尚未提交，需求已保存。${draft.preparation.message??'请返回核对当前连接和需求。'}`};
    }
    const repairFailureMessage=message=>/当前宿主的资料读取权限尚待核验|宿主资料访问.*待核验/.test(message??'')?
      '主聊天的资料读取权限待核验，下一张尚未提交。可打开原聊天查看，或在这里重新确认修订。':message;
    async function inspect(originalId,findDraft=requestId===originalId){
      for(const attempt of attempts)if(attempt.context?.autoRepairOf===originalId)originalId=attempt.requestId;
      const local=requests.find(request=>request.requestId===originalId);
      const attempt=attempts.find(attempt=>attempt.requestId===originalId);
      const record=await visualBridge.inspectRequest(originalId).catch(()=>undefined);
      const verified=record?.context?.projectId===id&&record.context.pageId===pageId?record:null;
      let draft;
      const checkDraft=record===null&&!local&&!attempt&&findDraft;
      if(checkDraft)draft=(await pageDrafts()).find(d=>(d.requestId??d.operation.input.requestId)===originalId||
        d.requestRefs?.some(ref=>ref.namespace==='visual'&&ref.requestId===originalId));
      const draftThreadId=savedDraftThread(draft);
      const automatic=await automaticStatus(draft);
      if(automatic)return automatic;
      const unsent=draft&&!draft.requestRefsError&&draft.requestRefs?.length===0&&
        (draft.stage==='rejected'||!draft.requestId&&['waiting','ready','cancelled'].includes(draft.stage));
      const candidate=candidates.find(candidate=>candidate.requestId===originalId||attempt&&candidate.attemptId===attempt.id);
      const approval=approvals.find(a=>a.id===attempt?.approvalId),repair=approval?.autoRepair;
      const used=repair?attempts.filter(item=>item.approvalId===approval.id&&item.dispatchedAt).length:0;
      const status=verified?.status??local?.status;
      const targetThreadId=verified?.targetThreadId??local?.targetThreadId??draftThreadId;
      let state,message,closeUnstarted=false,retryUnstarted=false,repairBlocked=false;
      if(verified?.persistenceError||verified?.pendingReturn&&(verified.pendingReturn.error||verified.restored||status==='unknown')){
        state='save_failed';message='已收到原视觉稿，保存未完成。';
      }else if(verified?.pendingReturn){
        state='running';message='已收到原视觉稿，正在保存同一次返回。';
      }else if(candidate?.awaitingCanvasReview&&verified?.status==='running'&&verified.responseWait?.status==='waiting'){
        state='running';message='原图已保存，正在等待独立审核回传。';
      }else if(visualCanvasReviewPending(candidate)){
        state='awaiting_review';message='原图已保存，仍在等待独立审核结果回传。收到结论后会自动更新。';
      }else if(candidate?.canvasReview&&!candidate.canvasPlacement&&candidate.canvasReview.status!=='pass'){
        if(repair&&verified?.application?.status==='review-failed'){
          const repairDraft=(await pageDrafts()).find(draft=>draft.operation.input.context?.autoRepairOf===originalId);
          const check=await automaticStatus(repairDraft);
          if(check)return {...check,requestId:originalId,candidateId:candidate.id,autoRepair:true,repairBlocked:!check.blocking,
            ...(check.stopCheck?{stopCheck:{...check.stopCheck,requestId:check.requestId}}:{}),
            message:`已用 ${used} / ${approval.maxCalls} 次。${repairFailureMessage(check.message)}`};
          if(repairDraft?.stage==='unknown')return {requestId:originalId,candidateId:candidate.id,autoRepair:true,state:'unknown',blocking:true,targetThreadId,
            message:`已用 ${used} / ${approval.maxCalls} 次。自动修订的提交结果待核对，可打开原聊天查看。`};
          if(!repairDraft||repairDraft.stage==='waiting'||repairDraft.stage==='ready'&&
             (!repairDraft.preparation||repairDraft.preparation.status==='prepared'))wakeVisualRepair(verified);
        }
        if(visualRepairJobs.has(originalId)){state='running';message='审核发现阻断项，正在准备自动修订。';}
        else if(candidate.autoRepairFailure){state='completed';message=repairFailureMessage(candidate.autoRepairFailure);repairBlocked=true;}
        else if(repair&&used>=approval.maxCalls&&candidate.canvasReview.status==='failed'){
          state='completed';message='已用完本次生图次数，最后一张已保留。可查看阻断项并修订。';
        }else if(repair&&candidate.canvasReview.status==='failed'&&canvasReviewHasUnconfirmedRequirements(candidate.canvasReview,attempt.context)){
          state='completed';message='有关键审核项待核实，自动修订已停止。可查看审核结论和本次原图。';
        }else if(approval?.repairPolicy===batchVisualRepairPolicy&&candidate.canvasReview.status==='failed'&&!batchVisualRepairIssues(candidate.canvasReview).length){
          state='completed';message='没有明确可修复项，自动修订已停止。可查看审核结论和本次原图。';
        }else{state='completed';message=candidate.canvasReview.status==='failed'?'独立审核未通过。请查看下方问题并修订。':'独立审核已回传，部分检查仍需核实。下方显示已取得的核对证据。';}
      }else if(candidate&&verified?.application?.status==='conflict'){
        state='completed';message=verified.application.message;
      }else if(candidate&&!candidate.canvasPlacement&&['submitting','queued','running'].includes(status)&&approvals.some(a=>a.id===candidate.approvalId&&a.canvasLayer)){
        state='running';message='原图已返回，正在放入画布。';
      }else if(candidate){
        state='completed';message=candidate.canvasPlacement?'视觉稿已作为新图层放入画布。':'原视觉稿已保存，可以在下方查看。';
      }else if(visualStoppedBeforeExecution(project,originalId)||status==='closed'){
        state='closed';message='原请求已结束。';
      }else if(status==='failed'||verified?.application?.status==='rejected'||attempt?.status==='result-rejected'){
        state='failed';message=verified?.error??local?.error??(verified?.application?.status==='auto-repair-scope-changed'?verified.application.message:null)??attempt?.error??'原视觉稿请求未成功。';
      }else if(unsent){
        state='not_dispatched';message='原任务尚未发送。确认当前需求和预算后，可点击上方「提交 Codex 生成整体视觉稿」。';
      }else if(status==='queued'&&verified?.application?.status==='execution-queued'&&verified.execution?.queueReason){
        state='queued';message=verified.execution.queueReason+'。正在等待执行名额，生图尚未开始。';
      }else if(status==='queued'&&verified?.directHandoffTiming&&verified.responseWait?.directHandoff&&!verified.responseWait.handoffReceived){
        state='queued';message='本图已提交到主聊天，正在等待签收。签收后开始计算执行时限。';
      }else if(!verified||status==='unknown'||status==='completed'){
        const handoffTimedOut=visualHandoffExpired(verified);
        closeUnstarted=visualCanEndWaiting(project,pageId,verified);
        retryUnstarted=closeUnstarted&&verified.context.approval?.canvasLayer&&
          (verified.context.approval.maxCalls===1||verified.context.approval.autoRepair)&&!verified.context.parentCandidateId;
        const batchReceiptExpired=handoffTimedOut&&verified.directHandoffTiming&&!verified.responseWait.handoffReceived;
        state='unknown';message=batchReceiptExpired?(closeUnstarted?'主聊天签收超时，本图未生图。可结束本图等待，批次会继续派发下一项。':verified.error):
          closeUnstarted?(retryUnstarted?'生图尚未开始。可重新生图，或结束等待后修改需求。':'本次生图尚未开始。可结束等待，回到原需求重新确认。'):
          handoffTimedOut?'主聊天未在时限内确认接收，生图尚未开始。原请求已保留，可核对原记录。':
          status==='completed'?'原聊天已返回完成状态，正在核对是否有可恢复的视觉稿。':
          (verified?.reasonCode==='response-timeout'&&verified.responseWait?.phase||verified?.reasonCode==='image-return-unconfirmed')?verified.error:
          record===null&&!local&&!attempt&&requestId&&!draft?'本机未找到这条请求的草稿或执行记录，结果仍待确认。':'暂时无法确认原请求的执行结果。';
      }else state=status;
      if(repair){
        const progress={submitting:'正在提交生图请求。',queued:'生图请求已提交，正在排队。',running:'生图请求已提交，正在处理。',dispatched:'已开始生图，等待图片返回。'};
        const placement=approval.canvasLayer&&state!=='submitting'?'关键项核对通过后会自动放入画布。':'';
        message=`已用 ${used} / ${approval.maxCalls} 次。${message??(attempt.context.autoRepairOf?'正在自动修订。':(progress[state]??'正在处理生图请求。')+placement)}`;
      }
      return {requestId:originalId,state,message,targetThreadId,candidateId:candidate?.id,blocking:!nonBlocking.includes(state),
        ...(repair?{autoRepair:true}:{}),
        ...(repairBlocked?{repairBlocked:true}:{}),
        ...(closeUnstarted?{closeUnstarted:true}:{}),...(retryUnstarted?{retryUnstarted:true}:{}),
        ...(checkDraft&&!draft&&state==='unknown'?{missingLocalRecord:true}:{})};
    }
    const checked=new Set();
    async function pending(ids){
      for(const originalId of ids){
        if(!originalId||checked.has(originalId))continue;
        checked.add(originalId);
        const status=await inspect(originalId);
        if(status.blocking)return status;
      }
      return null;
    }
    const currentApprovals=approvals.filter(approval=>approval.inputDigest===input?.digest);
    async function outstanding(){
      const active=await pending(requests.filter(request=>request.status!=='failed'&&request.status!=='closed').map(request=>request.requestId).reverse());
      if(active)return active;
      const original=await pending(attempts.filter(attempt=>!['completed','failed','result-rejected'].includes(attempt.status)).map(attempt=>attempt.requestId).reverse());
      if(original)return original;
      const currentIds=new Set(currentApprovals.map(approval=>approval.id));
      return pending((await pageDrafts()).filter(draft=>['unknown','submitted'].includes(draft.stage)&&
        currentIds.has(draft.operation.input.context?.approvalId)).map(draft=>draft.requestId));
    }
    if(!requestId){
      const running=await outstanding();
      if(running)return running;
      const approval=currentApprovals.at(-1);
      for(const draft of await pageDrafts()){
        if(!approval||draft.operation.input.context.approvalId!==approval.id||draft.operation.input.context.autoRepairOf)continue;
        const automatic=await automaticStatus(draft);
        if(automatic)return automatic;
      }
      const latest=approval&&candidates.findLast(candidate=>candidate.approvalId===approval.id);
      if(latest?.requestId&&visualCanvasReviewPending(latest))return inspect(latest.requestId,false);
      if(approval?.autoRepair){const attempt=attempts.findLast(item=>item.approvalId===approval.id);if(attempt)return inspect(attempt.requestId,false);}
      return null;
    }
    const original=await inspect(requestId);
    if(!original.missingLocalRecord||await outstanding())return original;
    const drafts=await pageDrafts(),approval=currentApprovals.at(-1);
    if(!approval?.callAuthorized||drafts.some(draft=>draft.requestRefsError||['unknown','preparing'].includes(draft.stage)||
      draft.stage==='submitted'&&!draft.requestRefs?.length))return original;
    const matches=drafts.filter(draft=>{
      const body=draft.operation.input,context=body.context;
      return draft.stage==='ready'&&!draft.requestId&&draft.requestRefs?.length===0&&!draft.productionHandoff&&
        body.requestId&&context.inputDigest===input.digest&&context.approvalId===approval.id&&!context.parentCandidateId&&!context.revisionMessage;
    });
    if(matches.length!==1)return original;
    const [draft]=matches,ready=await inspect(draft.operation.input.requestId,true);
    if(ready.state==='not_dispatched')
      original.readyDraft={id:draft.id,requestId:ready.requestId,inputDigest:input.digest,approvalId:approval.id};
    return original;
  }
  const pendingDrafts=createPendingDrafts({service,
    validateRepairMaterials:visual.checkAutomaticRepairMaterials,
    freezeHandoff:(project,draft)=>freezeDialogueProduction(service,project,draft),
    validateHandoff:(project,draft)=>validateDialogueProduction(service,project,draft),
    validate:(draft,{allowPreflightFailure=false}={})=>{
      const input=draft.operation.input;
      validateDialogueProduction(service,service.current(draft.projectId),draft);
      if(input.context?.autoRepairOf){
        const repair=visual.automaticRepairInput(draft.projectId,input.context.pageId,{allowPreflightFailure});
        if(repair?.requestId!==input.requestId||!isDeepStrictEqual(repair.context,input.context))throw new ProjectError('原审核或修订范围已变化，自动修订尚未提交。',409);
      }
      if(input.context?.dialogueBatchRepair)visual.validateDialogueRepair(input);
      if(draft.operation.path==='/api/codex/requests')validateEditingInput(input);
      if(draft.operation.path===`/api/projects/${draft.projectId}/suite-request`&&input.phase==='design-advice'&&input.existingAssets!==undefined){
        const project=service.current(draft.projectId);
        checkExpectedBinding(project.id,input.pageId,input.expectedBinding);
        assertExistingAssetsScope(service,project,service.pageFor(project,input.pageId),input.existingAssets,{start:true});
      }
    },
    validateProductionReservation:draft=>{
      const {pageId,listDigest,expectedPageDigest,expectedScope,componentIds,memberBudgets}=draft.operation.input,id=draft.projectId;
      const stale=()=>{throw productionDraftChange(service,'原制作草稿的界面、清单或制作范围已变化，请重新审阅当前设置。');};
      const project=service.current(id);
      if(!project.pages.some(page=>page.id===pageId)||componentIds!==undefined&&!Array.isArray(componentIds))stale();
      const formal=project.stylePages?.creations.find(creation=>creation.pageId===pageId);
      const state=formal?stylePages.listState(id,pageId):continuous.inspect(id,pageId,componentIds);
      const frozenListDigest=listDigest===undefined&&formal?draft.sourceBasis.formalProductionListDigest:listDigest;
      if(formal&&frozenListDigest===undefined)throw productionDraftChange(service,'旧制作草稿缺少可核对的原清单依据，请返回当前制作重新审阅并明确开始。');
      if(!state.draft||!state.analysis?.isCurrentDraft||state.draft.digest!==frozenListDigest)stale();
      const ids=componentIds??state.draft.rows.map(row=>row.id);
      const scope=selectedProductionScope(state.scope,ids);
      if(!scope.members.length||scope.members.length+scope.blockedComponentIds.length!==ids.length)stale();
      const ordered=state.draft.rows.filter(row=>ids.includes(row.id)).map(row=>row.id);
      const {prior}=formal?stylePages.productionBatch(id,formal,ordered):continuous.productionBatch(id,state.draft,ordered);
      if(prior){
        if(!matchesProductionContract(prior,draft.operation.input)||!matchesProductionReplayScope(prior,expectedScope))stale();
        return true;
      }
      if(expectedPageDigest!==undefined&&expectedPageDigest!==state.pageDigest)stale();
      if(expectedScope!==undefined&&!isDeepStrictEqual(expectedScope,scope))stale();
      if(Array.isArray(memberBudgets)&&(memberBudgets.length!==scope.newComponentIds.length||scope.newComponentIds.some(componentId=>!memberBudgets.some(member=>member?.componentId===componentId))))stale();
    },
    prepare:async draft=>{
      const automatic=draft.preparation.automatic;
      if(automatic)return hostDiagnostics.prepare(draft.projectId,{role:draft.role,confirmed:true,context:automatic.context},
        {draftIntent:draft.preparation.operationId,expectedBindingId:automatic.bindingId,automaticVisual:automatic.context.kind==='visual-draft',
          batchContexts:automatic.batchContexts,
          visualRequestId:draft.operation.path==='/api/visual-codex/requests'?draft.operation.input.requestId:undefined});
      const previous=draft.preparation.operation,current=service.conversationState(draft.projectId);
      if(canCreateMainThread()&&!current.planning.current&&!current.editing.current){if(!current.codexProject)return {operation:{kind:'project-selection',state:'awaiting-project'},message:'请选择本工程的真实 Codex 项目；原确认保留，随后自动创建并独立核验工程主聊天。'};return hostOperations.ensure(draft.projectId,{role:draft.role,confirmed:true,operationId:draft.preparation.operationId});}
      if(!current.codexProject||!current.planning.current&&!current.editing.current){const result=previous?.operation?.id?await manualBinding.inspect(draft.projectId):await manualBinding.begin(draft.projectId,{confirmed:true,role:draft.role,preparation:{draftId:draft.id,summary:draft.preparation.summary}});return {...result,message:result.bound?result.message:result.operation?.message??result.message};}
      if(!current[draft.role].current){const reused=codex.verifyCurrentSession?await currentSession.reuse(draft.projectId,{confirmed:true,role:draft.role}):{};if(reused.operation?.state==='ready')return reused;if(previous?.operation?.operationId&&previous.operation.kind!=='host-diagnostic')return hostOperations.inspect(previous.operation.operationId);return hostOperations.ensure(draft.projectId,{role:draft.role,confirmed:true,operationId:draft.preparation.operationId});}
      if(hostDiagnostics)return hostDiagnostics.prepare(draft.projectId,{role:draft.role,confirmed:true,context:preparationContext(draft)},{draftIntent:draft.preparation.operationId});
      return {message:'聊天已保存，当前任务所需能力仍待实际宿主核验'};
    },
    inspectDiagnostic:hostDiagnostics?.inspect,inspectDraftDiagnostic:hostDiagnostics?.inspectDraftIntent,retryDiagnostic:hostDiagnostics?.retryable,
    preflight:(draft,options)=>draftPreflight(draft,{...options,includeContext:true}),
    dispatch:async draft=>{
      const path=draft.operation.path,origin=`http://127.0.0.1:${server.address().port}`,bridgePath=/^\/api\/(?:codex|planning-codex|visual-codex|suite-codex|component-codex)\/requests$/.test(path),headers={'Content-Type':'application/json','X-LayerScene-Token':token,'X-LayerScene-Internal-Draft':draftDispatchToken,'X-LayerScene-Draft':draft.id,'X-LayerScene-Draft-Project':draft.projectId,
        ...(draft.productionHandoff?{'X-LayerScene-Production-Intent':draft.id,'X-LayerScene-Production-Queued-At':draft.intent.registeredAt}:{})};
      if(hostOperations&&inlineDraftPreflight(draft))headers['X-LayerScene-Draft-Binding']=Buffer.from(JSON.stringify(draft.sourceBasis.binding)).toString('base64url');
      if(bridgePath){const binding=await(await fetch(origin+path.replace(/\/requests$/,'/binding'))).json();headers['X-LayerScene-Session']=binding.sessionToken;}
      const input={...draft.operation.input,...(bridgePath?{requestId:draft.requestId}:{}),pendingDraftId:draft.id,...(draft.batchReadinessId?{submissionMetadata:{batchReadinessId:draft.batchReadinessId}}:{})};
      if(continuousProductionOperation(path)&&input.listDigest===undefined&&draft.sourceBasis.formalProductionListDigest!==undefined)input.listDigest=draft.sourceBasis.formalProductionListDigest;
      if(Array.isArray(input.pageIds))input.pageIds=[...draft.scope.readyPageIds];
      if(Array.isArray(input.itemIds)&&draft.scope.members?.length)input.itemIds=input.itemIds.filter(itemId=>draft.scope.members.some(m=>m.itemId===itemId&&draft.scope.readyPageIds.includes(m.pageId)));
      if(/\/(?:batch-components|batch-visual)\/advance$/.test(path))input.readyPageIds=[...draft.scope.readyPageIds];
      const response=await fetch(origin+path,{method:'POST',headers,body:JSON.stringify(input)}),value=await response.json();
      if(!response.ok){
        const error=new ProjectError(value.error,response.status);
        if(value.conversationWait){error.conversationWait=value.conversationWait;error.preflight=value.preflight;}
        if(value.dispatchStatus==='partially-dispatched')error.partialSubmission=true;
        if(value.dispatchStatus==='not-dispatched'){
          error.notDispatched=true;
          if(value.draftChanges?.length)error.draftChanges=value.draftChanges;
        }
        throw error;
      }
      const original=await pendingComponentResult(service,{...draft,stage:'submitted'},{resultBatchId:value.batch?.id});
      if(original){for(const ref of original.references)await pendingDrafts.registerRequest(draft.projectId,draft.id,ref.namespace,ref.requestId);value.submissionReceipt=original.receipt;}return value;
    },
    lookup:async draft=>{
      const original=await pendingComponentResult(service,draft);
      if(original){for(const ref of original.references)await pendingDrafts.registerRequest(draft.projectId,draft.id,ref.namespace,ref.requestId);draft.requestRefs=[...(draft.requestRefs??[]),...original.references.filter(ref=>!draft.requestRefs?.some(r=>r.namespace===ref.namespace&&r.requestId===ref.requestId))];}
      const bridges={editing:bridge,planning:planningBridge,suite:suiteBridge,visual:visualBridge,component:componentBridge},requests=[];for(const ref of draft.requestRefs??[]){const request=await bridges[ref.namespace]?.inspectRequest(ref.requestId);requests.push(request??{...ref,status:'unknown'});}
      const local=original?.receipt.kind==='local-component-reuse';
      return {requestId:draft.requestId,requests,...(original?{submissionReceipt:original.receipt}:{}),status:draft.stage==='rejected'?'rejected':requests.length||local?draft.stage:'unknown',message:draft.stage==='rejected'?'本地准备失败，业务尚未派发；原记录保留，请返回原功能再次明确开始。':requests.length?(original?'已核对原批次与原请求记录':'已核对原请求记录'):local?'原批次合格素材已复用，当前操作已保存，0次新增图片调用':'提交意图已登记；没有可确认的原请求结果，不会重投'};
    }
  });
  function productionState(id) {
    const project=service.current(id);
    return readDialogueProduction(project,{
      drafts:async()=>(await pendingDrafts.list(id,{includeCancelled:true})).drafts,
      readRecovery:drafts=>taskRecovery(project,{visual:visualBridge,analysis:planningBridge,component:componentBridge},
        {service,drafts,assemblies:(project.sceneAssembly?.batches??[]).map(batch=>service.assemblyState(id,batch.id))})
    });
  }
  service.readDialogueProductionArchive=async id=>dialogueProductionArchive(service.current(id),(await pendingDrafts.list(id,{includeCancelled:true})).drafts);
  const preparationTimers=new Map();let preparationClosed=false;
  const preparationInProgress=draft=>draft.stage==='preparing'&&!['blocked','failed','unknown','cancelled','expired','identity-rejected','open-failed'].includes(draft.preparation?.status);
  const dialogueRepairSubmissions=new Set();
  function dialogueRepairStatus(draft){
    const input=draft.operation.input,command=input.context.dialogueBatchRepair;
    const project=service.current(draft.projectId),request=project.visualDrafts?.requests.find(item=>item.requestId===input.requestId);
    const candidate=project.visualDrafts?.candidates.find(item=>item.requestId===input.requestId);
    const stage=request?.status??(draft.stage==='submitted'?'unknown':draft.stage);
    const message=stage==='completed'&&candidate?.canvasPlacement?'修订稿已放入画布。':
      stage==='completed'&&candidate?.canvasReview?.status==='pass'?'修订稿已通过审核，可在原批次选用。':
      stage==='completed'&&candidate?.canvasReview?.status==='failed'?'修订稿审核未通过，可在原批次查看具体问题。':
      stage==='completed'?'修订稿已保存，请在原批次查看审核。':
      stage==='unknown'?'原修图结果待核对，请在原批次核对原请求。':
      stage==='running'&&candidate?'图片已保存，正在独立审核。':stage==='running'?'正在修图。':
      stage==='queued'||stage==='submitting'?'修图已提交，正在等待执行。':
      stage==='preparing'?draft.preparation?.message??'正在检查主聊天，通过后会直接提交修图。':
      request?.error||draft.preparation?.message||draft.message||'修图尚未提交。请查看原批次或再次发送修改要求。';
    const batch=project.batchVisualCreation?.batches.find(item=>item.reviews.some(review=>review.members.some(member=>member.approvalId===input.context.approvalId)));
    const review=batch?.reviews.find(item=>item.members.some(member=>member.approvalId===input.context.approvalId));
    return {id:draft.id,pageName:command.pageName,batchId:batch?.batchId,reviewId:review?.id,message,waiting:['queued','submitting','running'].includes(stage)||preparationInProgress(draft)};
  }
  async function readDialogueRepair(id,draftId){
    if(!/^chat-repair-[0-9a-f-]{36}$/i.test(draftId??''))throw new ProjectError('未找到原修图请求。',404);
    const draft=await pendingDrafts.read(id,draftId);
    if(!draft.operation.input.context?.dialogueBatchRepair||draft.operation.input.requestId!==draftId)throw new ProjectError('未找到原修图请求。',404);
    if(draft.requestId)await visualBridge.inspectRequest(draft.requestId);
    if(preparationInProgress(draft))wakePreparations(id);
    return dialogueRepairStatus(draft);
  }
  async function submitDialogueRepair(id,body){
    if(typeof body.operationId!=='string'||!/^[0-9a-f-]{36}$/i.test(body.operationId))throw new ProjectError('修图请求编号无效。');
    const requestId=`chat-repair-${body.operationId}`,command=batchRepairCommand(body.text);
    if(!command?.pageName)throw new ProjectError('请输入“修图 页面名：具体修改要求”。');
    const key=JSON.stringify([id,command.pageName]);
    if(dialogueRepairSubmissions.has(key))throw new ProjectError('正在登记此页的修图，请稍候核对原请求。',503);
    dialogueRepairSubmissions.add(key);
    try{
      const {drafts}=await pendingDrafts.list(id,{includeCancelled:true});
      const recorded=drafts.find(item=>item.id===requestId);
      if(recorded){
        if(recorded.operation.input.context?.dialogueBatchRepair?.pageName!==command.pageName||recorded.operation.input.context.revisionMessage!==command.requirements)
          throw new ProjectError('原修图编号已用于其他输入。',409);
        return dialogueRepairStatus(recorded);
      }
      const visualRequests=service.current(id).visualDrafts?.requests??[];
      if(drafts.some(item=>item.operation.input.context?.dialogueBatchRepair?.pageName===command.pageName&&
         (preparationInProgress(item)||item.stage==='unknown'&&!visualRequests.some(record=>record.requestId===item.requestId&&['completed','failed','closed'].includes(record.status)))))
        throw new ProjectError('这页已有修图正在检查主聊天或结果待核对。请先查看原修图进度。',409);
      const input=visual.dialogueRepairInput(id,{...command,requestId,targetThreadId:hostOperations?null:codex.threadId});
      const {draft}=await pendingDrafts.save(id,{id:requestId,operation:{path:'/api/visual-codex/requests',input},inlinePreflight:true});
      if(draft.stage==='preparing'){wakePreparations(id);return dialogueRepairStatus(draft);}
      if(['submitted','unknown','cancelled','rejected'].includes(draft.stage))return dialogueRepairStatus(draft);
      const reviewed=await pendingDrafts.review(id,draft.id,{});
      if(!reviewed.canStart)throw new ProjectError(reviewed.changes[0]??'原修图范围需要重新核对。',409);
      const confirmed=await pendingDrafts.review(id,draft.id,{confirmed:true,reviewProof:reviewed.reviewProof});
      const result=await pendingDrafts.submit(id,draft.id,{confirmed:true,revision:confirmed.draft.revision,autoCheckBoundChat:true});
      if(result.draft.stage==='preparing')wakePreparations(id);
      if(result.notDispatched)throw new ProjectError(result.error??'修图尚未提交。请在原批次核对。',409);
      return dialogueRepairStatus(result.draft);
    }finally{dialogueRepairSubmissions.delete(key);}
  }
  function wakePreparations(id,attempt=0){
    if(preparationClosed||preparationTimers.has(id)||attempt>=1500)return;
    const timer=setTimeout(async()=>{let waiting=false,release;try{release=await beginMutation();
      const value=await pendingDrafts.list(id);
      for(const draft of value.drafts.filter(item=>item.stage==='preparing')){
        if(!draft.operation.input.context?.dialogueBatchRepair&&pausedBatchVisualApproval(service.current(id),draft.operation.input.context?.approvalId))continue;
        try{
          const next=await pendingDrafts.resume(id,draft.id);
          if(preparationInProgress(next.draft))waiting=true;
        }catch{waiting=true;}
      }
    }catch{}finally{release?.();preparationTimers.delete(id);if(waiting)wakePreparations(id,attempt+1);}},attempt?1200:0);timer.unref();preparationTimers.set(id,timer);
  }
  const batchVisualJobs=new Map(),batchVisualPollTimers=new Map();
  async function batchHostActivity(id,binding){
    const current=service.conversationState(id).planning.current;
    if(!current||current.id!==binding?.planning)return;
    const {ready,availability}=await conversationAvailability.check(id,{role:'planning'});
    if(ready&&availability.bindingId===current.id&&availability.activity?.turnId)
      return {...availability.activity,threadId:current.threadId};
  }
  async function runBatchRecoveryCheck(id,entry){
    let issue;
    try{
      const draft=await pendingDrafts.readForPreflight(id,entry.draftId);
      const original=draft.preparation?.operation?.operation;
      if(original?.operationId===entry.diagnosticId){
        const activity=await batchHostActivity(id,entry.binding);
        if(activity?.state==='busy')return;
        if(activity?.state==='interrupted')throw new ProjectError('主聊天队列已暂停，请在 Codex 恢复后继续。',409);
        if(batchVisual.nextRecoveryCheck(id)?.diagnosticId!==entry.diagnosticId)return;
        const {draft:next}=await pendingDrafts.retryPreflight(id,draft.id,{confirmed:true,diagnosticId:entry.diagnosticId},async current=>{
          const {input}=current.operation,{pageId,autoRepairOf,parentCandidateId}=input.context;
          const repair=visual.automaticRepairInput(id,pageId,{allowPreflightFailure:true});
          if(autoRepairOf!==entry.requestId||repair?.requestId!==input.requestId||!isDeepStrictEqual(repair.context,input.context))
            throw new ProjectError('原审核、范围或剩余次数已变化，请核对原批次。',409);
          const project=service.current(id),candidate=project.visualDrafts.candidates.find(item=>item.id===parentCandidateId);
          if(!candidate?.autoRepairFailure)return;
          const failure=candidate.autoRepairFailure;
          delete candidate.autoRepairFailure;
          try{await service.save(id);}
          catch(error){candidate.autoRepairFailure=failure;throw error;}
        });
        if(preparationInProgress(next)){wakePreparations(id);return;}
        if(next.stage!=='submitted')issue=next.preparation?.message??'原草稿暂不能继续，请查看详情。';
      }else if(preparationInProgress(draft)){
        wakePreparations(id);return;
      }else if(draft.stage!=='submitted'){
        issue=draft.preparation?.message??'原草稿暂不能继续，请查看详情。';
      }
    }catch(error){issue=error.message;}
    await batchVisual.finishRecoveryCheck(id,entry,issue);
  }
  async function validateBatchRetry(id,project,pageId,requestId,binding){
    const saved=await confirmedUnstartedVisual(project,pageId,requestId,{retrySkipped:true});
    draftContext.run({projectId:id,binding},()=>assertDraftBinding(id,'planning',pageId));
    await visual.checkOriginalQueue(saved);
    draftContext.run({projectId:id,binding},()=>assertDraftBinding(id,'planning',pageId));
  }
  async function checkBatchVisualPage(id,input,owner,previous){
    const {context,requestId}=input;
    if(await routedRequestStore(service,'visual').snapshotRequest(requestId)||visualBridge.snapshotRequest(requestId))
      return {state:'blocked',message:'已找到本次接续请求的原记录，请先核对原请求。'};
    assertDraftBinding(id,'planning',context.pageId);
    if(previous?.operationId){
      const {operation}=await hostDiagnostics.inspect(id,previous.operationId);
      if(['prepared','submitting','waiting','unknown','pending-native'].includes(operation.state))return previous;
      if(operation.state!=='verified')return {state:'blocked',operationId:operation.operationId,message:`本页资料检查未通过。${operation.message}`};
    }
    const project=service.current(id),scope=stylePageForApproval(project,context.approvalId);
    const candidate=scope&&approvedStyleBase(project,scope.review,scope.spec);
    const base=candidate&&await requestArtifact(service,id,{id:candidate.id,file:candidate.file,sha256:candidate.sha256,path:join(service.directory(id),candidate.file)});
    const scopedContext={...context,kind:'visual-draft',...(base?{batchStyle:{base}}:{})};
    const result=await hostOperations.preflight(id,{...scopedContext,role:'planning'},{sharedMainEvidence:true});
    assertDraftBinding(id,'planning',context.pageId);
    if(result.ready)return {state:'ready'};
    if(result.conversationWait?.reason!=='capability-required'||result.checks.some(check=>check.capability&&check.status==='unavailable'))
      return {state:'batch-blocked',message:result.message??'工程主聊天当前不可用，请核对绑定和连接。'};
    if(!previous&&preflightRecovery(result).canDiagnose){
      const diagnostic=await hostDiagnostics.prepare(id,{confirmed:true,role:'planning',context:scopedContext},
        {draftIntent:'batch-retry-'+requestId,expectedBindingId:owner.binding.planning,automaticVisual:true,visualRequestId:requestId});
      const operation=diagnostic.operation;
      if(operation&&['prepared','submitting','waiting','unknown','pending-native','verified'].includes(operation.state))
        return {state:'waiting',operationId:operation.operationId,message:'正在检查本页所用资料，检查通过后继续派发。'};
      return {state:'blocked',message:operation?.message??diagnostic.message??'本页资料尚未核验，请核对主聊天。'};
    }
    return {state:'blocked',message:result.message??'本页资料读取权限尚未核验，请核对主聊天。'};
  }
  function wakeBatchVisuals(id,{restore=false}={}){
    clearTimeout(batchVisualPollTimers.get(id));batchVisualPollTimers.delete(id);
    if(preparationClosed||!service.projects.has(id)||!batchVisual.hasDispatchQueue(id))return;
    const current=batchVisualJobs.get(id);
    if(current){current.again=true;current.restore||=restore;return;}
    const job={again:false,restore};batchVisualJobs.set(id,job);
    setImmediate(async()=>{
      let release,needsPoll=false;
      try{
        if(preparationClosed)return;
        release=await beginMutation();
        // 从磁盘恢复已发出的原请求及其等待计时，不重新投递。
        for(const requestId of batchVisual.dispatchRequests(id)){
          const record=await visualBridge.inspectRequest(requestId);
          if(job.restore&&record?.status==='completed'&&record.application?.status==='review-failed')wakeVisualRepair(record);
        }
        job.restore=false;
        const origin=`http://127.0.0.1:${server.address().port}`;
        visualBridge.setOrigin(origin);batchStyleBridge.setOrigin(origin);
        const submit=draftBridgeSubmission(visualBridge,v=>({...v,targetThreadId:null}),
          {eligible:(proof,error)=>proof.phase==='resolve-target'||clearedVisualAttempts.has(error)});
        const checkActivity=binding=>batchHostActivity(id,binding),recoveryCheck=batchVisual.nextRecoveryCheck(id);
        if(recoveryCheck){
          needsPoll=true;
          await runBatchRecoveryCheck(id,recoveryCheck);
        }
        const outcome=await batchVisual.dispatchNext(id,(input,owner)=>draftContext.run({projectId:id,binding:owner.binding,draftId:owner.draftId},async()=>{
          await beforeDispatch(()=>assertDraftBinding(id,'planning',input.context.pageId));
          return submit(input);
        }),checkActivity,(pageId,requestId)=>skipBatchVisualTimeout(id,pageId,requestId),{
          inspectRequest:batchStyleBridge.inspectRequest,submit:(input,owner)=>draftContext.run({projectId:id,binding:owner.binding},()=>batchStyleBridge.submit(input))},
          ()=>hostImageCapacity(service),
          (input,owner,previous)=>draftContext.run({projectId:id,binding:owner.binding},()=>checkBatchVisualPage(id,input,owner,previous)));
        if(outcome?.continueDispatch)job.again=true;
        needsPoll||=outcome?.waitingForCapacity||outcome?.waitingForReadCheck||outcome?.waitingForHost;
      }catch{}finally{
        release?.();batchVisualJobs.delete(id);
        if(job.again)wakeBatchVisuals(id,{restore:job.restore});
        else if(needsPoll&&!preparationClosed&&batchVisual.hasDispatchQueue(id)){
          const timer=setTimeout(()=>wakeBatchVisuals(id),5000);timer.unref();batchVisualPollTimers.set(id,timer);
        }
      }
    });
  }
  const imageComparisons=createImageVersionComparisons({service,layeredImageVersions,openBrowser:openComparisonBrowser});
  const switchRequest=createSwitchRequest({pluginUpdates,dataLocation,service,batchWorkbench,batchWorkbenchExecution,prepareHandoff:updateOptions?.prepareHandoff});
  const server=createServer(async(req,res)=>{
    let imageOnly=false;
    const send=(status,body,type='application/json; charset=utf-8')=>{
      if(imageOnly&&!type.startsWith('image/')){
        status=503;body={error:'登录记录已变化，请先保存原窗口的工作，核对登录账号。'};
        type='application/json; charset=utf-8';
      }
      const headers={'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
      if(status===200&&req.method==='GET'&&/^\/[\w-]+\.(?:js|css)$/.test(req.url.split('?')[0])&&
        (type.startsWith('text/javascript')||type.startsWith('text/css'))){
        headers['Cache-Control']='private, no-cache';
        headers.ETag='"'+createHash('sha256').update(body).digest('hex')+'"';
        if(req.headers['if-none-match']===headers.ETag){res.writeHead(304,headers);return res.end();}
      }
      res.writeHead(status,headers);res.end(type.startsWith('application/json')?JSON.stringify(body):body);
    };
    let releaseMutation,endRequest;
    try {
      const host=`127.0.0.1:${server.address().port}`;
      if(req.headers.host!==host) throw new ProjectError('仅允许本机地址访问',403);
      if(req.headers.origin && req.headers.origin!==`http://${host}`) throw new ProjectError('访问来源不受信任',403);
      const url=new URL(req.url,`http://${host}`);
      const cookie=req.headers.cookie?.split('; ').find(s=>s.startsWith('layerscene_editor='))?.slice('layerscene_editor='.length);
      const opening=req.method==='GET'&&(url.pathname==='/'||url.pathname==='/batch-workbench'||url.pathname.startsWith('/deliveries/'));
      const credential=req.headers['x-layerscene-token'];
      const cookieRead=req.method==='GET'&&url.pathname.startsWith('/api/')&&!same(credential)&&same(cookie);
      const checkAccount=opening||cookieRead||req.headers['x-layerscene-client']==='mcp'||
        url.pathname.startsWith('/api/feedback/')||url.pathname==='/api/data-location'||
        url.pathname.startsWith('/api/data-location/')||
        url.pathname.startsWith('/api/updates/')&&url.pathname!=='/api/updates/window';
      const changed=checkAccount&&server.sameRegistration&&!await server.sameRegistration();
      // 登录记录发生变化时保留已打开的工作窗口。新窗口只发放独立的反馈下载凭据。
      const limited=opening?changed:same(credential,limitedToken);
      // 旧页面的 <img> 没有自定义请求头。冲突期间只让同源图片请求使用原 Cookie，响应也必须是图片。
      imageOnly=changed&&cookieRead&&credential===undefined&&req.headers['x-layerscene-client']!=='mcp'&&
        req.headers['sec-fetch-site']==='same-origin'&&req.headers['sec-fetch-dest']==='image'&&
        canvasImagePath(url.pathname);
      const accessToken=limited?limitedToken:token;
      const locationView=limited||changed?restricted:dataLocation;
      const report=limited||changed?limitedFeedback:feedback;
      if(locationView?.sessionBlocked){
        const view=req.method==='GET'&&(url.pathname==='/'||/^\/[\w-]+\.(js|css)$/.test(url.pathname)||
          ['/api/data-location','/api/feedback/environment'].includes(url.pathname));
        if(!view&&!imageOnly&&!(req.method==='POST'&&url.pathname==='/api/feedback/download'))await locationView.assertAvailable();
      }
      if(server.handoff){
        if(req.method!=='GET'||url.pathname!=='/')throw new ProjectError('正在核对画布入口',503);
        res.setHeader('X-LayerScene-Handoff',server.handoff);
      }
      if(req.method==='POST'&&['/api/updates/window','/api/updates/switch','/api/updates/preview','/api/updates/apply'].includes(url.pathname)){
        if(!same(req.headers['x-layerscene-token']))throw new ProjectError('提交凭据已失效，请刷新编辑器',403);
        const chunks=[];let size=0;
        for await(const chunk of req){
          if((size+=chunk.length)>4096)throw new ProjectError('请求过大');
          chunks.push(chunk);
        }
        let input;
        try{input=JSON.parse(Buffer.concat(chunks));}catch{throw new ProjectError('提交内容无效');}
        if(url.pathname.endsWith('/window'))return send(200,switchRequest.windowState(input));
        const mode=url.pathname.split('/').at(-1);
        if(mode==='switch')return send(202,await switchRequest.confirm(input,res));
        if(!input||typeof input!=='object'||Array.isArray(input)||'windowId' in input||
           mode==='apply'&&!input.operationId)throw new ProjectError('请核对聊天更新参数。');
        return send(mode==='preview'?200:202,await switchRequest.confirm(input,res,mode));
      }
      endRequest=switchRequest.begin();
      if(req.method==='GET'&&url.pathname===callbackPath){
        if(req.headers['sec-fetch-mode']&&req.headers['sec-fetch-mode']!=='navigate')throw new ProjectError('授权结果须从浏览器页面打开',403);
        const result=await subscription.finish(url.searchParams);
        res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
        return send(result.status,result.message+' 你可以关闭此页面并返回原 LayerScene 工程。','text/plain; charset=utf-8');
      }
      const deliveryLink=req.method==='GET'&&url.pathname.match(/^\/deliveries\/([0-9a-f-]{36})\/([0-9a-f-]{36})\/(.+)$/);
      const localNavigation=deliveryLink&&req.headers['sec-fetch-mode']==='navigate'&&req.headers['sec-fetch-dest']==='document'&&req.headers['sec-fetch-user']==='?1';
      if(req.headers['sec-fetch-site']==='cross-site'&&!localNavigation) throw new ProjectError('请从本机编辑器打开工程',403);
      if(deliveryLink){
        const [,id,exportId,path]=deliveryLink;
        const decoded=decodeURI(path);
        await service.verifyExistingAssetsExportFile(id,exportId,decoded);
        const file=`/api/projects/${id}/exports/${exportId}/${encodeURI(decoded)}`;
        res.setHeader('Set-Cookie',`layerscene_editor=${accessToken}; HttpOnly; SameSite=Strict; Path=/`);
        res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
        return send(200,`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=${file}"><title>打开正式交付</title><a href="${file}">打开原交付文件</a>`,'text/html; charset=utf-8');
      }
      const internalDraft=!!req.headers['x-layerscene-draft']&&same(req.headers['x-layerscene-internal-draft'],draftDispatchToken)&&same(req.headers['x-layerscene-token']);
      const draftBinding=req.headers['x-layerscene-draft-binding'];
      if(internalDraft)draftContext.enterWith({draftId:req.headers['x-layerscene-draft'],projectId:req.headers['x-layerscene-draft-project'],
        binding:draftBinding?JSON.parse(Buffer.from(draftBinding,'base64url').toString('utf8')):undefined,
        productionIntentId:req.headers['x-layerscene-production-intent'],productionQueuedAt:req.headers['x-layerscene-production-queued-at']});
      currentSession.setOrigin(`http://${host}`);manualBinding.setOrigin(`http://${host}`);hostDiagnostics?.setOrigin(`http://${host}`);
      const nativeSessionComplete=url.pathname.match(/^\/api\/projects\/([0-9a-f-]{36})\/current-session\/complete$/);
      if(nativeSessionComplete&&req.method==='POST'&&req.headers.authorization){
        const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>65536)throw new ProjectError('主聊天核验回写过大',413);chunks.push(chunk);}
        let input;try{input=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new ProjectError('主聊天核验回写格式无效');}
        const result=await currentSession.completeSelected(nativeSessionComplete[1],/^Bearer (.+)$/.exec(req.headers.authorization)?.[1],input);wakePreparations(nativeSessionComplete[1]);return send(200,result);
      }
      const nativeSessionClaim=url.pathname.match(/^\/api\/projects\/([0-9a-f-]{36})\/current-session\/claim$/);
      const nativeSessionAcknowledgement=url.pathname.match(/^\/api\/projects\/([0-9a-f-]{36})\/current-session\/acknowledge$/);
      const nativeSessionStatus=url.pathname.match(/^\/api\/projects\/([0-9a-f-]{36})\/current-session\/request-status$/);
      if(nativeSessionStatus&&req.method==='GET'){
        if(!/^Bearer (.+)$/.test(req.headers.authorization??''))throw new ProjectError('原请求状态查询需要受限认证',403);
        const selectors=Object.fromEntries(url.searchParams);
        if(Object.keys(selectors).some(key=>!['operationId','role','requestId'].includes(key)))throw new ProjectError('原请求状态查询选择器无效',400);
        if([...url.searchParams.keys()].length!==Object.keys(selectors).length)throw new ProjectError('原请求状态查询选择器重复',400);
        if(['operationId','role','requestId'].some(key=>!selectors[key]?.trim()))throw new ProjectError('原请求状态查询选择器不完整',400);
        return send(200,await currentSession.requestStatus(nativeSessionStatus[1],{...selectors,sessionToken:/^Bearer (.+)$/.exec(req.headers.authorization)[1]}));
      }
      if(nativeSessionClaim&&req.method==='POST'&&req.headers.authorization){
        const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>65536)throw new ProjectError('当前聊天领取请求过大',413);chunks.push(chunk);}
        let input;try{input=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new ProjectError('当前聊天领取格式无效');}
        if(Object.hasOwn(input,'sessionToken'))throw new ProjectError('原生领取凭据仅使用认证头',400);
        return send(200,await currentSession.claim(nativeSessionClaim[1],{...input,sessionToken:/^Bearer (.+)$/.exec(req.headers.authorization)?.[1]}));
      }
      if(nativeSessionAcknowledgement&&req.method==='POST'){
        const bearer=/^Bearer (.+)$/.exec(req.headers.authorization??'')?.[1];
        if(!bearer)throw new ProjectError('接收回执需要原主聊天认证',403);
        if(req.headers['content-type']?.split(';')[0]!=='application/json')throw new ProjectError('请使用 JSON 提交接收回执',415);
        const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>4096)throw new ProjectError('接收回执过大',413);chunks.push(chunk);}
        let input;try{input=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new ProjectError('接收回执格式无效',400);}
        releaseMutation=await beginMutation();
        return send(200,await currentSession.acknowledge(nativeSessionAcknowledgement[1],input,bearer));
      }
      const diagnosticReturn=url.pathname.match(/^\/api\/host\/diagnostics\/(probe-[a-f0-9]{64})\/result$/);
      if(diagnosticReturn&&req.method==='POST'){
        const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>65536)throw new ProjectError('诊断回写过大',413);chunks.push(chunk);}
        let input;try{input=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new ProjectError('诊断回写格式无效');}
        if(!hostDiagnostics)throw new ProjectError('本机宿主诊断尚未接入',503);
        const value=await hostDiagnostics.receive(diagnosticReturn[1],/^Bearer (.+)$/.exec(req.headers.authorization??'')?.[1],input);wakePreparations(value.operation.workspaceId);wakeBatchVisuals(value.operation.workspaceId);return send(200,value);
      }
      const bindingReturn=url.pathname.match(/^\/api\/manual-binding\/([0-9a-f-]{36})\/result$/);
      if(bindingReturn&&req.method==='POST'){
        const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>65536)throw new ProjectError('连接回写过大',413);chunks.push(chunk);}
        let input;try{input=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new ProjectError('连接回写格式无效');}
        await manualBinding.authenticate(bindingReturn[1],/^Bearer (.+)$/.exec(req.headers.authorization??'')?.[1]);releaseMutation=await beginMutation();
        const value=await manualBinding.receive(bindingReturn[1],/^Bearer (.+)$/.exec(req.headers.authorization??'')?.[1],input);if(value.bound){const drafts=await pendingDrafts.list(input.projectId);for(const draft of drafts.drafts)if(draft.stage==='preparing')await pendingDrafts.resume(input.projectId,draft.id);wakePreparations(input.projectId);}return send(200,value);
      }
      hostOperations?.setOrigin(`http://${host}`);
      const hostResult=url.pathname.match(/^\/api\/host\/operations\/([^/]+)\/(claim|begin-create|begin-initialize|result)$/);
      if(hostResult&&req.method==='POST'){
        const chunks=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>1024*1024)throw new ProjectError('宿主结果过大',413);chunks.push(chunk);}
        let input;try{input=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new ProjectError('宿主结果格式不正确');}
        if(!hostOperations)throw new ProjectError('宿主适配尚未启用',503);
        return send(200,await hostOperations.receive(decodeURIComponent(hostResult[1]),hostResult[2],/^Bearer (.+)$/.exec(req.headers.authorization??'')?.[1],input));
      }
      if(url.pathname.startsWith('/api/suite-codex/')) { suiteBridge.setOrigin(`http://${host}`); return suiteBridge.handle(req,res,{reportPreDispatchRejection:internalDraft&&!!draftBinding}); }
      if(url.pathname.startsWith('/api/batch-style-codex/callback/'))return batchStyleBridge.handle(req,res);
      if(url.pathname.startsWith('/api/archived-visual-review-codex/callback/')){
        archivedReviewBridge.setOrigin(`http://${host}`);
        return archivedReviewBridge.handle(req,res);
      }
      if(url.pathname.startsWith('/api/visual-codex/')) {
        visualBridge.setOrigin(`http://${host}`);
        return visualBridge.handle(req,res,{reportPreDispatchRejection:internalDraft&&((proof,input,error)=>
          !error.conversationWait||proof.phase==='resolve-target'||clearedVisualAttempts.has(error))});
      }
      if(url.pathname.startsWith('/api/component-codex/')) {
        componentBridge.setOrigin(`http://${host}`);
        return componentBridge.handle(req,res,{reportPreDispatchRejection:internalDraft&&!!draftBinding&&((proof,input,error)=>
          proof.phase==='resolve-target'&&!!error.conversationWait&&
          !service.current(input.context.projectId).componentGeneration?.tasks.some(task=>task.requestId===proof.requestId))});
      }
      if(url.pathname.startsWith('/api/planning-codex/')) {
        planningBridge.setOrigin(`http://${host}`);
        return planningBridge.handle(req,res,{reportPreDispatchRejection:internalDraft&&!!draftBinding&&
          ((proof,input,error)=>proof.phase==='resolve-target'&&!!error.conversationWait)});
      }
      if(url.pathname.startsWith('/api/codex/')) {
        bridge.setOrigin(`http://${host}`);
        return bridge.handle(req,res,{reportPreDispatchRejection:internalDraft});
      }
      if(req.method==='GET'&&url.pathname==='/') {
        const html=(await readFile(new URL('../../public/editor/index.html',import.meta.url),'utf8')).replace('__TOKEN__',accessToken).replace('__WINDOWS__',dataLocation?'on':'off');
        res.setHeader('X-LayerScene-Canvas','1');
        const installation=server.installationReply?.(req.headers);
        if(changed)res.setHeader('X-LayerScene-Registration','changed');
        if(installation)res.setHeader('X-LayerScene-Installation',installation);
        const health=locationView?.state();
        if(installation&&!changed&&!server.handoff&&health?.status==='ready'&&req.headers['x-layerscene-probe'].startsWith('u-')){
          const challenge=server.desktopOffer?.challenge();
          if(challenge)res.setHeader('X-LayerScene-Desktop',challenge);
        }
        if(health)res.setHeader('X-LayerScene-Data',health.status);
        if(health?.identity)res.setHeader('X-LayerScene-Account',health.identity.role);
        if(releaseVersion)res.setHeader('X-LayerScene-Version',releaseVersion);
        // 浏览器多个标签共享 Cookie。反馈页只用独立请求头，保留原画布的图片读取凭据。
        if(!locationView?.sessionBlocked)res.setHeader('Set-Cookie',`layerscene_editor=${token}; HttpOnly; SameSite=Strict; Path=/`);
        return send(200,html,'text/html; charset=utf-8');
      }
      if(req.method==='GET'&&url.pathname==='/batch-workbench'){
        const html=(await readFile(new URL('../../public/editor/batch-workbench.html',import.meta.url),'utf8')).replace('__TOKEN__',token).replace('__WINDOWS__',dataLocation?'on':'off');
        res.setHeader('Set-Cookie',`layerscene_editor=${accessToken}; HttpOnly; SameSite=Strict; Path=/`);
        return send(200,html,'text/html; charset=utf-8');
      }
      if(req.method==='GET'&&url.pathname==='/page-state.js')return send(200,await readFile(new URL('./page-state.js',import.meta.url)),'text/javascript; charset=utf-8');
      if(req.method==='GET'&&url.pathname==='/detail-target.js')return send(200,await readFile(new URL('../../public/editor/detail-target.js',import.meta.url)),'text/javascript; charset=utf-8');
      if(req.method==='GET'&&url.pathname==='/subscription-settings.js')return send(200,await readFile(new URL('../../public/editor/subscription-settings.js',import.meta.url)),'text/javascript; charset=utf-8');
      if(req.method==='GET'&&url.pathname==='/runtime-settings.js')return send(200,await readFile(new URL('../../public/editor/runtime-settings.js',import.meta.url)),'text/javascript; charset=utf-8');
      if(req.method==='GET'&&url.pathname==='/pending-drafts.js')return send(200,await readFile(new URL('../../public/editor/pending-drafts.js',import.meta.url)),'text/javascript; charset=utf-8');
      if(req.method==='GET'&&url.pathname==='/dialogue-production.js')return send(200,await readFile(new URL('../../public/editor/dialogue-production.js',import.meta.url)),'text/javascript; charset=utf-8');
      if(req.method==='GET'&&url.pathname==='/batch-component-production.js')return send(200,await readFile(new URL('../../public/editor/batch-component-production.js',import.meta.url)),'text/javascript; charset=utf-8');
      if(req.method==='GET'&&url.pathname==='/batch-visual-creation.js')return send(200,await readFile(new URL('../../public/editor/batch-visual-creation.js',import.meta.url)),'text/javascript; charset=utf-8');
      if(req.method==='GET'&&url.pathname==='/project-dialogue-handoff.js')return send(200,await readFile(new URL('../../public/editor/project-dialogue-handoff.js',import.meta.url)),'text/javascript; charset=utf-8');
      const staticFiles={'/project-dialogue.js':'project-dialogue.js','/business-operation.js':'business-operation.js','/batch-readiness.js':'batch-readiness.js','/project-onboarding.js':'project-onboarding.js','/client-settings.js':'client-settings.js','/data-location-settings.js':'data-location-settings.js','/saved-style-management.js':'saved-style-management.js','/assets-management.js':'assets-management.js','/workspace-navigation.js':'workspace-navigation.js','/task-recovery.js':'task-recovery.js','/production-experience.js':'production-experience.js','/batch-image-import.js':'batch-image-import.js','/scoped-references.js':'scoped-references.js','/analysis-feedback.js':'analysis-feedback.js','/disclosure-state.js':'disclosure-state.js','/batch-resource-deletion.js':'batch-resource-deletion.js','/conversation-workbench.js':'conversation-workbench.js','/text-renderer.js':'text-renderer.js','/restyle-pages.js':'restyle-pages.js','/style-pages.js':'style-pages.js','/suite-plan.js':'suite-plan.js','/version-sync.js':'version-sync.js','/portable-project.js':'portable-project.js','/scene-visuals.js':'scene-visuals.js','/export-panel.js':'export-panel.js','/app.js':'app.js','/scene-redesign.js':'scene-redesign.js','/style-versions.js':'style-versions.js','/scene-assembly.js':'scene-assembly.js','/codex-panel.js':'codex-panel.js','/reference-planning.js':'reference-planning.js','/component-generation.js':'component-generation.js','/visual-drafts.js':'visual-drafts.js','/layer-controls.js':'layer-controls.js','/style.css':'style.css'};
      staticFiles['/dialogue-layout-style.js']='dialogue-layout-style.js';
      staticFiles['/color-editor.js']='color-editor.js';
      staticFiles['/image-picker.js']='image-picker.js';
      staticFiles['/preflight-actions.js']='preflight-actions.js';
      staticFiles['/batch-task-management.js']='batch-task-management.js';
      staticFiles['/global-style-library.js']='global-style-library.js';
      for(const file of ['creative-scope.js','creative-layer-quality.js','creative-assembly.js','project-creative.js','project-creative.css'])staticFiles['/'+file]=file;
      staticFiles['/image-version-edits.js']='image-version-edits.js';
      staticFiles['/image-version-canvas.js']='image-version-canvas.js';
      staticFiles['/image-version-compare.js']='image-version-compare.js';
      staticFiles['/image-version-compare.css']='image-version-compare.css';
      staticFiles['/image-version-canvas.css']='image-version-canvas.css';
      staticFiles['/image-version-layered.js']='image-version-layered.js';
      staticFiles['/layer-layout-review.js']='layer-layout-review.js';
      staticFiles['/layer-organization.js']='layer-organization.js';
      staticFiles['/component-inheritance.js']='component-inheritance.js';
      staticFiles['/component-production-progress.js']='component-production-progress.js';
      staticFiles['/canvas-component-observation.js']='canvas-component-observation.js';
      staticFiles['/instance-presentation.js']='instance-presentation.js';
      staticFiles['/canvas-skill-results.js']='canvas-skill-results.js';
      staticFiles['/canvas-component-batches.js']='canvas-component-batches.js';
      staticFiles['/canvas-assembly.js']='canvas-assembly.js';
      staticFiles['/canvas-batch-layout.js']='canvas-batch-layout.js';
      staticFiles['/canvas-batch-export.js']='canvas-batch-export.js';
      staticFiles['/canvas-batch-overview.js']='canvas-batch-overview.js';
      staticFiles['/project-batch-attachment.js']='project-batch-attachment.js';
      staticFiles['/project-restoration-review.js']='project-restoration-review.js';
      staticFiles['/project-delivery.js']='project-delivery.js';
      staticFiles['/project-style-sample.js']='project-style-sample.js';
      staticFiles['/project-screen-review.js']='project-screen-review.js';
      staticFiles['/canvas-restyle.js']='canvas-restyle.js';
      staticFiles['/batch-workbench-style.js']='batch-workbench-style.js';
      staticFiles['/batch-workbench-restyle.js']='batch-workbench-restyle.js';
      staticFiles['/batch-workbench.js']='batch-workbench.js';
      staticFiles['/batch-workbench-host.js']='batch-workbench-host.js';
      staticFiles['/batch-workbench-resume.js']='batch-workbench-resume.js';
      staticFiles['/batch-workbench-list-review.js']='batch-workbench-list-review.js';
      staticFiles['/manual-revision.js']='manual-revision.js';
      staticFiles['/batch-workbench-component-assets.js']='batch-workbench-component-assets.js';
      staticFiles['/batch-workbench-layout.js']='batch-workbench-layout.js';
      staticFiles['/batch-workbench-art-delivery.js']='batch-workbench-art-delivery.js';
      staticFiles['/batch-workbench-adaptation.js']='batch-workbench-adaptation.js';
      staticFiles['/batch-workbench-program-delivery.js']='batch-workbench-program-delivery.js';
      staticFiles['/batch-workbench-art-revisions.js']='batch-workbench-art-revisions.js';
      staticFiles['/plugin-updates.js']='plugin-updates.js';
      staticFiles['/feedback.js']='feedback.js';
      staticFiles['/feedback-report.js']='feedback-report.js';
      staticFiles['/batch-workbench.css']='batch-workbench.css';
      if(req.method==='GET'&&staticFiles[url.pathname]) return send(200,await readFile(new URL(`../../public/editor/${staticFiles[url.pathname]}`,import.meta.url)),url.pathname.endsWith('.js')?'text/javascript; charset=utf-8':'text/css; charset=utf-8');
      if(!same(req.headers['x-layerscene-token'],accessToken)&&!same(cookie,accessToken)) throw new ProjectError('连接凭据已失效，请刷新编辑器',403);
      const update=url.pathname.match(/^\/api\/updates\/(status|trust|check|download|import)$/);
      if(update&&req.method==='POST'){
        if(!same(req.headers['x-layerscene-token']))throw new ProjectError('提交凭据已失效，请刷新编辑器',403);
        try{
          const result=await updateRequest(pluginUpdates,update[1]==='status'?'overview':update[1],req,res);
          if(result.id||result.staged?.length)Object.assign(result,await switchRequest.summary());
          return send(200,result);
        }
        catch(error){throw new ProjectError(error.message,400);}
      }
      const comparison=url.pathname.match(/^\/api\/image-version-comparisons\/([0-9a-f-]{36})(?:\/(left|right|open))?$/);
      if(comparison){
        const [,id,action]=comparison;
        if(req.method==='GET'&&!action)return send(200,imageComparisons.read(id));
        if(req.method==='GET'&&(action==='left'||action==='right')){
          const {bytes,mime}=imageComparisons.image(id,action);
          return send(200,bytes,mime);
        }
        if(!same(req.headers['x-layerscene-token']))throw new ProjectError('提交凭据已失效，请刷新编辑器',403);
        if(req.method==='PUT'&&(action==='left'||action==='right'))return send(200,await imageComparisons.capture(id,action,req));
        if(req.method==='POST'&&action==='open')return send(200,await imageComparisons.open(id,'http://'+host));
      }
      let body={};
      if(req.method==='POST') {
        if(!same(req.headers['x-layerscene-token'],accessToken)) throw new ProjectError('提交凭据已失效，请刷新编辑器',403);
        if(url.pathname==='/api/canvas/connect-desktop'){
          if(req.headers.origin||!server.desktopOffer||dataLocation?.state().status!=='ready'||
             server.sameRegistration&&!await server.sameRegistration())
            throw new ProjectError('当前入口不接受桌面连接。',403);
          const chunks=[];let size=0;
          for await(const chunk of req){
            if((size+=chunk.length)>9000)throw new ProjectError('桌面连接信息过大。',413);
            chunks.push(chunk);
          }
          let value;
          try{value=JSON.parse(Buffer.concat(chunks));}catch{throw new ProjectError('桌面连接信息无效。',400);}
          return send(200,{connected:await server.desktopOffer.accept(value)});
        }
        if(url.pathname==='/api/shared-project-import'){
          releaseMutation=await beginMutation();
          await dataLocation?.assertAvailable();
          return send(201,await importSharedProject(service,req));
        }
        const importing=url.pathname==='/api/project-import',limit=importing?Math.ceil(PORTABLE_LIMIT*1.5):35*1024*1024;
        let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>limit)throw new ProjectError(importing?'工程备份过大，请选择 256 MB 内容以内的工程':'图片过大，请选择 25 MB 以内的 PNG',413);chunks.push(chunk);}
        try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new ProjectError('提交内容无效');}
        if(url.pathname==='/api/feedback/open')return send(200,await feedback.reveal(body));
        if(url.pathname==='/api/updates/chat')return send(200,await verifyChatEvidence(body));
        if(url.pathname==='/api/feedback/download'){
          const {archive,feedbackId}=await report.download(body);
          res.setHeader('Content-Disposition','attachment; filename="LayerScene-'+feedbackId+'.zip"');
          return send(200,archive,'application/zip');
        }
        if(url.pathname==='/api/feedback/export'){
          const controller=new AbortController();
          res.once('close',()=>controller.abort());
          return send(200,await feedback.save(body,{signal:controller.signal}));
        }
        if(!url.pathname.startsWith('/api/data-location/'))releaseMutation=await beginMutation();
      }
      if(req.method==='GET'&&url.pathname==='/api/feedback/environment')return send(200,await report.environment());
      const dialogueRoute=url.pathname.match(/^\/api\/projects\/([^/]+)\/project-dialogue(?:\/(recover|references|revise|production|component-list|history|open-history-chat|batch-repair))?$/);
      if(dialogueRoute){
        const id=dialogueRoute[1];
        if(dialogueRoute[2]==='batch-repair'){
          if(req.method==='POST')return send(200,await submitDialogueRepair(id,body));
          if(req.method==='GET')return send(200,await readDialogueRepair(id,url.searchParams.get('id')));
        }
        if(req.method==='POST'&&dialogueRoute[2]==='revise')return send(200,await projectDialogue.revise(id,body));
        if(req.method==='POST'&&dialogueRoute[2]==='history')return send(200,await saveDialogueHistoryNote(service,id,body));
        if(req.method==='POST'&&dialogueRoute[2]==='open-history-chat'){
          if(!hostOperations)throw new ProjectError('当前 Codex 连接未提供聊天打开能力。',409);
          return send(200,await hostOperations.openHistory(id,body));
        }
        if(req.method==='GET'&&dialogueRoute[2]==='open-history-chat'){
          if(!hostOperations)throw new ProjectError('当前 Codex 连接未提供旧聊天打开记录。',409);
          return send(200,await hostOperations.inspectHistoryOpen(id,{operationId:url.searchParams.get('operationId'),key:url.searchParams.get('key')}));
        }
        if(req.method==='POST'&&dialogueRoute[2]==='component-list')return send(200,await projectDialogue.openComponentList(id,body));
        if(req.method==='POST'&&dialogueRoute[2]==='recover')return send(200,await projectDialogue.recover(id,body));
        if(req.method==='GET'&&dialogueRoute[2]==='references')return send(200,await projectDialogue.references(id,url.searchParams.get('sourceProjectId')));
        if(req.method==='POST'&&dialogueRoute[2]==='production')return send(200,await recordDialogueProduction(service,id,body));
        if(req.method==='GET'&&!dialogueRoute[2]){
          const production=await productionState(id);
          const state=await projectDialogue.state(id,url.searchParams.get('pageId')??undefined);
          return send(200,{...state,production});
        }
        if(req.method==='POST'&&!dialogueRoute[2]){
          const kind=productionIntentKind(body?.text);
          if(kind)
            return send(200,await recordDialogueProduction(service,id,{...body,revisionId:body.sourceRevisionId,kind,source:'message'}));
          return send(202,await projectDialogue.submit(id,body));
        }
      }
      const draftPreflightRoute=url.pathname.match(/^\/api\/projects\/([^/]+)\/pending-drafts\/([^/]+)\/(preflight|diagnose)$/);
      if(draftPreflightRoute&&req.method==='POST')return send(200,await recoverDraftPreflight(...draftPreflightRoute.slice(1),body));
      const retryPreflightRoute=url.pathname.match(/^\/api\/projects\/([^/]+)\/pending-drafts\/([^/]+)\/retry-preflight$/);
      if(retryPreflightRoute&&req.method==='POST'){
        const [,id,draftId]=retryPreflightRoute,value=await pendingDrafts.retryPreflight(id,draftId,body);
        if(value.draft.stage==='preparing')wakePreparations(id);
        return send(200,value);
      }
      const stopPreflightRoute=url.pathname.match(/^\/api\/projects\/([^/]+)\/pending-drafts\/([^/]+)\/stop-visual-preflight$/);
      if(stopPreflightRoute&&req.method==='POST'){
        const [,id,draftId]=stopPreflightRoute,value=await pendingDrafts.stopVisualPreflight(id,draftId,body??{});
        const diagnostic=value.draft.preparation.operation?.operation;
        if(diagnostic?.kind==='host-diagnostic')await hostDiagnostics?.cancel(id,diagnostic.operationId);
        return send(200,value);
      }
      const pendingDraftRoute=url.pathname.match(/^\/api\/projects\/([^/]+)\/pending-drafts(?:\/([^/]+)(?:\/(review|submit|cancel|prepare-start))?)?$/);
      if(pendingDraftRoute){const [,id,draftId,action]=pendingDraftRoute;if(req.method==='GET'){if(draftId)releaseMutation=await beginMutation();const value=draftId?await pendingDrafts.inspect(id,draftId):await pendingDrafts.list(id);if(value.draft?.stage==='preparing'||value.drafts?.some(d=>d.stage==='preparing'))wakePreparations(id);return send(200,value);}if(req.method==='POST'){if(!draftId)return send(200,await pendingDrafts.save(id,body));if(action){const value=await pendingDrafts[action==='prepare-start'?'prepareStart':action](id,draftId,body);if(action==='cancel'&&value.draft?.preparation?.operation?.operation?.kind==='host-diagnostic')await hostDiagnostics?.cancel(id,value.draft.preparation.operation.operation.operationId);if(value.draft?.stage==='preparing')wakePreparations(id);return send(200,action==='review'&&!inlineDraftPreflight(value.draft)?{...value,requiresConversationPreparation:!!hostOperations&&!await localDraft(value.draft)}:value);}}}
      if(url.pathname==='/api/data-location'&&req.method==='GET')return send(200,locationView?.state()??{status:'ready',source:'explicit',currentDirectory:service.root,canSelect:false,message:'当前服务使用显式工程目录；通过正常启动入口可配置稳定数据位置。'});
      if(url.pathname==='/api/data-location/migration/inspect'&&req.method==='POST'){
        if(!dataLocation)throw new ProjectError('当前服务未启用数据目录设置。',409);
        return send(200,await dataLocation.inspectMigration(body,service));
      }
      if(url.pathname==='/api/data-location/migration/check'&&req.method==='POST'){
        if(!dataLocation)throw new ProjectError('当前服务未启用数据目录设置。',409);
        return send(200,await dataLocation.checkMigration(body,service));
      }
      if(url.pathname==='/api/data-location/migrate'&&req.method==='POST'){
        if(!dataLocation)throw new ProjectError('当前服务未启用数据目录设置。',409);
        return send(200,await dataLocation.migrate(body,service));
      }
      if(url.pathname==='/api/data-location/existing'&&req.method==='POST'){
        if(!dataLocation)throw new ProjectError('当前服务未启用数据目录设置。',409);
        return send(200,await dataLocation.selectExisting(body,service));
      }
      if(url.pathname==='/api/subscription'&&req.method==='GET')return send(200,await subscription.state());
      if(req.method==='POST'){
        if(url.pathname==='/api/subscription/authorize')return send(200,await subscription.begin('http://'+host,body?.accountId,body?.addAccount));
        if(url.pathname==='/api/subscription/cancel')return send(200,await subscription.cancel());
        if(url.pathname==='/api/subscription/check')return send(200,await subscription.check());
        if(url.pathname==='/api/subscription/sign-out')return send(200,await subscription.signOut());
      }
      if(url.pathname==='/api/client-connection'&&req.method==='GET')return send(200,await clientConnection.check());
      if(url.pathname==='/api/client-connection/program'&&req.method==='POST')return send(200,await clientConnection.select(body.executable));
      if(development&&url.pathname==='/api/image-runtime/workflows'&&req.method==='POST'){
        try{return send(200,await development.handle(body));}
        catch(error){throw new ProjectError(error.message,error.status??409);}
      }
      if(url.pathname==='/api/canvas/open-workflow'&&req.method==='GET'){
        try{
          const {name,version,fingerprint,skillFile,files}=await componentRuntime.requireBundledWorkflow('open-canvas');
          return send(200,{workflow:{name,version,fingerprint,skillFile,files}});
        }catch(error){return send(200,{workflowIssue:error.message});}
      }
      if(url.pathname==='/api/canvas/plugin-compatibility'&&req.method==='GET')return send(200,await inspectCanvasPlugin());
      if(url.pathname==='/api/image-runtime'&&req.method==='GET')return send(200,await runtimeReport(await componentRuntime.settingsStatus(),url.searchParams.get('projectId')));
      if(url.pathname==='/api/image-runtime/prepare'&&req.method==='POST'){try{return send(200,await runtimeReport(await componentRuntime.prepareSettings(),url.searchParams.get('projectId')));}catch(error){throw new ProjectError(error.message,error.status??503);}}
      if(url.pathname==='/api/image-runtime/python'&&req.method==='POST'){try{return send(200,await runtimeReport(await componentRuntime.selectPython(body.executable),url.searchParams.get('projectId')));}catch(error){throw new ProjectError(error.message,error.status??503);}}
      if(url.pathname==='/api/component-workflow'&&req.method==='GET')return send(200,await componentRuntime.check());
      if(url.pathname==='/api/component-workflow/prepare'&&req.method==='POST'){try{return send(200,await componentRuntime.prepare());}catch(error){throw new ProjectError(error.message,error.status??503);}}
      await dataLocation?.assertAvailable({retry:req.method==='GET'&&url.pathname==='/api/projects'&&url.searchParams.get('retry')==='1'});
      if(url.pathname==='/api/global-styles'&&req.method==='GET'){releaseMutation=await beginMutation();return send(200,await service.globalStyles.list());}
      if(url.pathname==='/api/global-styles/reference-upload'&&req.method==='POST')return send(200,await service.globalStyles.uploadReference(body));
      if(url.pathname==='/api/global-styles/update'&&req.method==='POST')return send(200,await service.globalStyles.update(body));
      if(url.pathname==='/api/global-styles/delete'&&req.method==='POST')return send(200,await service.globalStyles.remove(body));
      const globalStyleImage=url.pathname.match(/^\/api\/global-styles\/([^/]+)\/image$/);
      if(globalStyleImage&&req.method==='GET')return send(200,await service.globalStyles.image(globalStyleImage[1],url.searchParams.get('referenceId')),'image/png');
      const retireBatchRoute=url.pathname.match(/^\/api\/projects\/([0-9a-f-]{36})\/retire-unstarted-batch$/);
      if(retireBatchRoute&&req.method==='GET')return send(200,unstartedBatchRetirementState(service,retireBatchRoute[1],url.searchParams.get('batchId')));
      if(retireBatchRoute&&req.method==='POST')return send(200,await retireUnstartedBatch(service,retireBatchRoute[1],body));
      const currentSessionRoute=url.pathname.match(/^\/api\/projects\/([0-9a-f-]{36})\/current-session(?:\/(begin|complete|verify-selection|claim|reuse|renew-begin|renew-complete|status))?$/);
      if(currentSessionRoute){const [,id,action]=currentSessionRoute;if(req.method==='POST'&&action&&action!=='status')return send(200,await currentSession[{'renew-begin':'renewBegin','renew-complete':'renewComplete','verify-selection':'verifySelection'}[action]??action](id,body));if(req.method==='GET'&&(!action||action==='status'))return send(200,await currentSession.inspect(id,url.searchParams.get('operationId')));}
      const onboardingAction=url.pathname.match(/^\/api\/projects\/([0-9a-f-]{36})\/onboarding$/);
      if(onboardingAction){const id=onboardingAction[1];if(req.method==='GET')return send(200,await onboarding.inspect(id));if(req.method==='POST')return send(200,await onboarding.defer(id,body));}
      const diagnosticRoute=url.pathname.match(/^\/api\/projects\/([0-9a-f-]{36})\/conversations\/diagnostics(?:\/(probe-[a-f0-9]{64})(?:\/(instructions|cancel))?)?$/);
      if(diagnosticRoute){if(!hostDiagnostics)throw new ProjectError('本机宿主诊断尚未接入',503);const [,id,operationId,action]=diagnosticRoute;if(req.method==='POST'&&!operationId)return send(200,await hostDiagnostics.prepare(id,body));if(req.method==='POST'&&operationId&&action==='cancel'){if(body.confirmed!==true)throw new ProjectError('请明确确认停止本次只读诊断',409);return send(200,await hostDiagnostics.cancel(id,operationId));}if(req.method==='GET'&&operationId&&action!=='cancel')return send(200,await hostDiagnostics[action==='instructions'?'instructions':'inspect'](id,operationId));}
      const bindingAction=url.pathname.match(/^\/api\/projects\/([0-9a-f-]{36})\/manual-binding(?:\/(begin|retry|cancel|preview|confirm))?$/);
      if(bindingAction){const [,id,action]=bindingAction;if(req.method==='GET'&&action==='preview')return send(200,await manualBinding.preview(id));if(req.method==='GET'&&!action)return send(200,await manualBinding.inspect(id));if(req.method==='POST'&&action)return send(200,await manualBinding[action](id,body));}
      const experienceImage=url.pathname.match(/^\/api\/projects\/([^/]+)\/production-experience\/([^/]+)\/evidence\/([^/]+)\/(source|result)$/);
      if(experienceImage&&req.method==='GET'){const [,id,experienceId,taskId,kind]=experienceImage;return send(200,await productionExperienceImage(service,id,{experienceId,taskId,kind}),'image/png');}
      const experienceRoute=url.pathname.match(/^\/api\/projects\/([^/]+)\/production-experience(?:\/(feedback|verify|prepare|control|acquire))?$/);
      if(experienceRoute){
        const [,id,action]=experienceRoute;
        if(req.method==='GET'&&!action)return send(200,productionExperienceState(service,id));
        if(req.method==='POST'&&action==='feedback')return send(200,await recordProductionFeedback(service,id,body));
        if(req.method==='POST'&&action==='verify')return send(200,await verifyProductionExperience(service,id,body));
        if(req.method==='POST'&&action==='prepare')return send(200,await prepareProductionExperience(service,id,body));
        if(req.method==='POST'&&action==='control')return send(200,await controlProductionExperience(service,id,body));
        if(req.method==='POST'&&action==='acquire')return send(200,await acquireProductionExperience(service,id,body));
      }
      const batchComponentsRoute=url.pathname.match(/^\/api\/projects\/([^/]+)\/batch-components(?:\/(analyze|analysis-settings|settings|review|approve|advance))?$/);
      if(batchComponentsRoute){
        const [,id,action]=batchComponentsRoute;
        if(req.method==='GET'&&!action)return send(200,{...batchComponents.state(id),project:structuredClone(service.current(id))});
        if(req.method==='POST'&&action){
          if(action==='analyze')await beforeDispatch(async()=>{
            const p=service.current(id);
            const items=p.imageImport?.batches.find(batch=>batch.id===body.batchId)?.items??componentPageItems(p);
            const pages=draftContext.getStore()?.binding&&Array.isArray(body.itemIds)?
              [...new Set(items.filter(item=>body.itemIds.includes(item.id)).map(item=>item.pageId))]:[];
            for(const pageId of pages.length?pages:[undefined])await prepareDispatch(id,'editing',pageId,'reference-analysis');
          });
          if(action==='advance'&&hostOperations){
            const review=batchComponentReview(id,body),selectedPageIds=[...new Set((review?.members??[]).map(m=>m.source.pageId))];
            const allowFull=!!draftContext.getStore()?.binding,readinessId=body.submissionMetadata?.batchReadinessId;
            const local=await batchComponents.localExecution(id,body);
            if(readinessId||allowFull||!local)await validateBatchScope(id,readinessId,selectedPageIds,body.readyPageIds??[],{allowFull});
            if(allowFull&&!local)await beforeDispatch(async()=>{
              for(const pageId of body.readyPageIds??[]){
                if(!await batchComponents.localExecution(id,{...body,readyPageIds:[pageId]})){
                  const kind=assemblyPreflightKind(id,review?.members.find(member=>member.source.pageId===pageId)?.assemblyBatchId);
                  await prepareDispatch(id,'editing',pageId,kind,undefined,{imageRead:kind==='page-closeout'});
                }
              }
            });
          }
          if(action==='advance')return send(200,await batchComponents.advance(id,body,async batchId=>{await beforeDispatch(()=>prepareBatch(id,service.current(id).sceneAssembly.batches.find(b=>b.id===batchId)));componentBridge.setOrigin(`http://${host}`);await advance(id,{batchId},{canRearm:true});await continuous.assemble(id,batchId);}));
          planningBridge.setOrigin(`http://${host}`);
          const submit=draftBridgeSubmission(planningBridge,v=>({...v,targetThreadId:componentThreadId}),{resumeMembers:true});
          return send(200,await batchComponents[action](id,body,async v=>{
            if(!draftContext.getStore()?.binding)await prepareDispatch(id,'editing',v.context.pageId,'reference-analysis');
            return submit(v);
          }));
        }
      }
      const styleReferencePlacement=url.pathname.match(/^\/api\/projects\/([^/]+)\/place-style-reference$/);
      if(req.method==='POST'&&styleReferencePlacement)return send(200,await service.placeStyleReference(styleReferencePlacement[1],body));
      const batchVisualRoute=url.pathname.match(/^\/api\/projects\/([^/]+)\/batch-visual(?:\/(settings|review|adopt|approve|advance|select|management|cancel|retry|resume|recover|dispatch-pause|supplement-review))?$/);
      if(batchVisualRoute){
        const [,id,action]=batchVisualRoute;
        if(req.method==='GET'&&!action){
          const state=batchVisual.state(id);
          if(url.searchParams.get('recovery')==='1'){
            const {reviews}=batchVisual.management(id,(await pendingDrafts.list(id)).drafts);
            state.recovery=Object.fromEntries(reviews.map(review=>[review.id,review.recovery]));
          }
          return send(200,await attachArchivedReviewState(state));
        }
        if(req.method==='POST'&&action==='supplement-review'){
          const {candidateId,job}=await service.protectHistoryDuring(id,async()=>{
            const scope=batchVisual.archivedCandidateScope(id,body),{request}=visual.archivedReviewInput(scope);
            archivedReviewBridge.setOrigin(`http://${host}`);
            return {candidateId:scope.candidateId,job:await archivedReviewBridge.submit(request)};
          });
          const review=job.pendingReturn?await archivedReviewBridge.retryReturn(job.requestId):job;
          return send(200,{status:review.status,candidateId});
        }
        if(req.method==='GET'&&action==='management')return send(200,batchVisual.management(id,(await pendingDrafts.list(id)).drafts));
        if(req.method==='POST'&&action==='dispatch-pause'){
          await batchVisual.setDispatchPaused(id,body);
          if(body.paused===false){wakePreparations(id);wakeBatchVisuals(id,{restore:true});}
          return send(200,batchVisual.management(id,(await pendingDrafts.list(id)).drafts));
        }
        if(req.method==='POST'&&action==='recover'){
          const {drafts}=await pendingDrafts.list(id),plan=batchVisual.planRecovery(id,body,drafts);
          const rejected=[];
          let retried=0;
          for(const {itemId,requestId,name} of plan.retries){
            try{
              await batchVisual.retry(id,{...body,itemId,requestId},(...args)=>validateBatchRetry(id,...args),{fromBatchRecovery:true});
              retried++;
            }catch(error){rejected.push({itemId,name,message:error.message});}
          }
          const {checks}=await batchVisual.queueRecovery(id,body,drafts);
          wakeBatchVisuals(id);
          return send(200,{retried,checks,issues:[...plan.issues,...rejected],rejected,continuing:plan.continueQueue,
            management:batchVisual.management(id,(await pendingDrafts.list(id)).drafts)});
        }
        if(req.method==='POST'&&action==='resume'){
          const value=await batchVisual.resume(id,body);
          wakeBatchVisuals(id);
          return send(200,value);
        }
        if(req.method==='POST'&&action==='retry'){
          const value=await batchVisual.retry(id,body,(...args)=>validateBatchRetry(id,...args));
          wakeBatchVisuals(id);
          return send(200,value);
        }
        if(req.method==='POST'&&action==='cancel'){
          const {approvalIds}=await batchVisual.cancel(id,body);
          wakeBatchVisuals(id);
          let cleanupPending=false;
          try{
            const {drafts}=await pendingDrafts.list(id);
            for(const draft of drafts.filter(d=>!d.requestId&&(batchVisual.matchesDraft(d,body.batchId,body.reviewId)||
              d.operation.path==='/api/visual-codex/requests'&&d.operation.input.context?.autoRepairOf&&approvalIds.includes(d.operation.input.context.approvalId)))){
              try{
                const {draft:cancelled}=await pendingDrafts.cancel(id,draft.id);
                const diagnostic=cancelled.preparation?.operation?.operation;
                if(diagnostic?.kind==='host-diagnostic')await hostDiagnostics?.cancel(id,diagnostic.operationId);
              }catch(error){if(![404,409].includes(error.status))cleanupPending=true;}
            }
          }catch{cleanupPending=true;}
          return send(200,{cleanupPending});
        }
        if(req.method==='POST'&&action&&action!=='management'){
          if(action==='advance'&&hostOperations&&codex.transport?.wake){
            const state=service.conversationState(id);
            if(state.planning.current?.currentSession||batchVisual.hasStyleWorkflow(id,body)&&state.planning.current){
              const draft=draftContext.getStore();
              await beforeDispatch(()=>assertDraftBinding(id,'planning'));
              const value=await batchVisual.queueDispatch(id,body,{draftId:draft?.draftId,binding:draft?.binding??{
                project:state.codexProject,generation:state.generation??0,planning:state.planning.current.id,editing:state.editing.current?.id??null}});
              wakeBatchVisuals(id);
              return send(200,value);
            }
          }
          if(action==='advance')await beforeDispatch(async()=>{
            const review=service.current(id).batchVisualCreation?.batches.find(batch=>batch.batchId===body.batchId)
              ?.reviews.find(review=>review.id===body.reviewId);
            if(review?.cancelledAt)throw new ProjectError('批量任务已取消。',409);
            const quick=!!review?.canvasOperationId;
            const pages=!quick&&draftContext.getStore()?.binding?body.readyPageIds:undefined;
            for(const pageId of pages?.length?pages:[undefined])await prepareDispatch(id,'planning',pageId,'visual-draft');
          });
          visualBridge.setOrigin(`http://${host}`);
          const eligible=(proof,error)=>{
            if(proof.phase!=='resolve-target'&&!clearedVisualAttempts.has(error))return false;
            const p=service.current(id),review=p.batchVisualCreation?.batches.find(batch=>batch.batchId===body.batchId)
              ?.reviews.find(review=>review.id===body.reviewId);
            return !!review?.members.some(member=>member.requestId===proof.requestId&&!member.submittedAt&&
              (!body.readyPageIds||body.readyPageIds.includes(member.source.pageId)))&&
              !p.visualDrafts?.requests.some(request=>request.requestId===proof.requestId)&&
              !p.visualDrafts?.attempts.some(attempt=>attempt.requestId===proof.requestId);
          };
          return send(200,await batchVisual[action](id,body,
            draftBridgeSubmission(visualBridge,v=>({...v,targetThreadId:hostOperations?null:codex.threadId}),{eligible,resumeMembers:true})));
        }
      }
      const imageImport=url.pathname.match(/^\/api\/projects\/([^/]+)\/(image-import-batches|image-import-items|image-import-source|image-import-decoder)(?:\/([^/]+))?$/);
      if(url.pathname==='/api/batch-workbench'){
        if(req.method==='GET')return send(200,await batchWorkbench.list());
        if(req.method==='POST')return send(200,await batchWorkbench.create(body));
      }
      const workbenchBatch=url.pathname.match(/^\/api\/batch-workbench\/([^/]+)(\/include)?$/);
      if(workbenchBatch){
        if(!workbenchBatch[2]&&req.method==='GET')return send(200,await batchWorkbench.read(workbenchBatch[1]));
        if(workbenchBatch[2]&&req.method==='POST')return send(200,await batchWorkbench.include(workbenchBatch[1],body));
      }
      const workbenchImage=url.pathname.match(/^\/api\/batch-workbench\/([^/]+)\/sources\/([^/]+)\/image$/);
      if(workbenchImage&&req.method==='GET'){
        const {bytes,mime}=await batchWorkbench.image(workbenchImage[1],workbenchImage[2]);
        return send(200,bytes,mime);
      }
      const canvasReuse=url.pathname.match(/^\/api\/batch-workbench\/([^/]+)\/project-canvas-reuse(?:\/(confirm))?$/);
      if(canvasReuse){
        if(req.method==='POST')return send(200,await projectCanvasReuse[canvasReuse[2]??'register'](canvasReuse[1],body));
        if(req.method==='GET'&&!canvasReuse[2])return send(200,await projectCanvasReuse.read(canvasReuse[1],Object.fromEntries(url.searchParams)));
      }
      const workbenchExecution=url.pathname.match(/^\/api\/batch-workbench\/([^/]+)\/chat-execution(?:\/(claim|host|receipt))?$/);
      if(workbenchExecution){
        const [,id,action]=workbenchExecution;
        if(!action&&req.method==='GET')return send(200,await batchWorkbenchExecution.read(id));
        if(action&&req.method==='POST')return send(200,await batchWorkbenchExecution[action](id,body));
      }
      const workbenchResume=url.pathname.match(/^\/api\/batch-workbench\/([^/]+)\/resume(?:\/([^/]+)\/(image|list))?$/);
      if(workbenchResume){
        const [,id,entryId,kind]=workbenchResume;
        if(!entryId&&req.method==='GET')return send(200,await batchWorkbenchResume.read(id));
        if(!entryId&&req.method==='POST')return send(200,await batchWorkbenchResume.update(id,body,workbenchComponentAssets.resolveReuse));
        if(entryId&&req.method==='GET'){
          const {bytes,mime}=await batchWorkbenchResume.artifact(id,entryId,kind==='image'?'visual':'list');
          return send(200,bytes,mime);
        }
      }
      const workbenchProduction=url.pathname.match(/^\/api\/batch-workbench\/([^/]+)\/production(?:\/(dispatch|claim|initialize|advance|sync|resume|defer-infrastructure|accept|commit|reject|review|version|handoff|progress|usage))?$/);
      if(workbenchProduction){
        const [,id,action]=workbenchProduction;
        if(req.method==='GET'&&['version','progress','usage'].includes(action)){
          const query=Object.fromEntries(url.searchParams);
          return send(200,await (action==='version'?workbenchComponentAssets.version(id,query):handoff.batchRead(id,query,action)));
        }
        if(req.method==='POST'){
          if(action==='handoff')return send(200,await handoff.batch(id,body));
          if(['version','progress','usage'].includes(action)||body?.coordinator)throw service.editError('请核对制作入口。');
          if(['initialize','advance','resume','defer-infrastructure','accept','commit','reject'].includes(action))
            return send(200,await handoff.batchOperation(id,body,action));
        }
        if(!action&&req.method==='GET')return send(200,await workbenchComponentAssets.read(id,Object.fromEntries(url.searchParams)));
        if(['review','claim'].includes(action)&&req.method==='POST'){
          const result=await workbenchComponentAssets[action](id,body);
          if(action==='claim')await projectComponentRestoration.reconnect(id,body.requestId,result);
          if(result.pages?.some(page=>page.endAt==='layout')||result.reused&&result.scope.endAt==='layout'){
            try{result.restoration=await workbenchLayout.read(id);}
            catch(error){result.restorationIssue=error.message;}
          }
          return send(200,result);
        }
        if(action&&req.method==='POST')return send(200,await workbenchComponentAssets[action](id,body));
      }
      const programDelivery=url.pathname.match(/^\/api\/batch-workbench\/([^/]+)\/program-delivery$/);
      if(programDelivery){
        const [,id]=programDelivery;
        if(req.method==='GET')return send(200,await workbenchProgramDelivery.review(id));
        if(req.method==='POST')return send(200,await workbenchProgramDelivery.deliver(id,body));
      }
      const artDelivery=url.pathname.match(/^\/api\/batch-workbench\/([^/]+)\/art-delivery(?:\/(prepare|([a-f0-9-]{36})\/(page|finish|cancel)))?$/);
      if(artDelivery){
        const [,id,step,deliveryId,action]=artDelivery;
        if(req.method==='GET'&&!step)return send(200,await workbenchArtDelivery.review(id));
        if(req.method==='POST'&&step==='prepare')return send(200,await workbenchArtDelivery.prepare(id,body));
        if(req.method==='POST'&&action)return send(200,await workbenchArtDelivery.advance(id,deliveryId,action,body));
      }
      const adaptation=url.pathname.match(/^\/api\/batch-workbench\/([^/]+)\/layout\/([^/]+)\/versions\/([^/]+)\/adaptation(?:\/([^/]+)\/([^/]+)\.png)?$/);
      if(adaptation&&req.method==='GET'){
        const [,id,itemId,versionId,confirmationId,viewportId]=adaptation;
        if(!confirmationId)return send(200,await workbenchAdaptation.read(id,itemId,versionId,url.searchParams.get('confirmationId')??undefined));
        const {bytes,mime}=await workbenchAdaptation.preview(id,itemId,versionId,confirmationId,viewportId);
        return send(200,bytes,mime);
      }
      const adaptationAction=url.pathname.match(/^\/api\/batch-workbench\/([^/]+)\/layout\/adaptation\/(rules|preview|confirm)$/);
      if(adaptationAction&&req.method==='POST'){
        const [,id,action]=adaptationAction;
        return send(200,await workbenchAdaptation[action==='preview'?'prepare':action](id,body));
      }
      const restoration=url.pathname.match(/^\/api\/batch-workbench\/([^/]+)\/layout(?:\/([^/]+)\/versions\/([^/]+)(?:\/(source|list|assets\/([^/]+)))?)?$/);
      if(restoration&&req.method==='GET'){
        const [,id,itemId,versionId,resource,assetId]=restoration;
        if(!itemId)return send(200,await workbenchLayout.read(id));
        if(!resource)return send(200,await workbenchLayout.snapshot(id,itemId,versionId));
        if(resource==='list')return send(200,await workbenchLayout.list(id,itemId,versionId),'text/markdown; charset=utf-8');
        const {bytes,mime}=await workbenchLayout.image(id,itemId,versionId,assetId);
        return send(200,bytes,mime);
      }
      const restorationAction=url.pathname.match(/^\/api\/batch-workbench\/([^/]+)\/layout\/(save|confirm|attach|project-pages)$/);
      if(restorationAction&&req.method==='POST'){
        const [,id,action]=restorationAction;
        return send(200,await workbenchLayout[action==='project-pages'?'projectPages':action](id,body));
      }
      const artRevision=url.pathname.match(/^\/api\/batch-workbench\/([^/]+)\/layout\/art-revisions(?:\/([^/]+)\/(image|adopt))?$/);
      if(artRevision){
        const [,id,candidateId,action]=artRevision,art=workbenchLayout.artRevisions;
        if(!action&&req.method==='POST')return send(200,await art.inspect(id,body));
        if(action==='image'&&req.method==='GET')return send(200,await art.image(id,candidateId),'image/png');
        if(action==='adopt'&&req.method==='POST')return send(200,await art.adopt(id,candidateId,body));
      }
      const workbenchComponentImage=url.pathname.match(/^\/api\/batch-workbench\/([^/]+)\/production\/([^/]+)\/image\/([a-f0-9]{64})$/);
      if(workbenchComponentImage&&req.method==='GET'){
        const [,id,listEntryId,artifactId]=workbenchComponentImage;
        return send(200,await workbenchComponentAssets.image(id,{listEntryId,artifactId}),'image/png');
      }
      if(url.pathname==='/api/canvas/single-image'&&req.method==='POST')return send(200,await importSingleCanvasImage(service,body));
      if(url.pathname==='/api/canvas/image-batches/prepare'&&req.method==='POST')return send(200,await canvasBatchImages.prepare(body));
      const canvasBatchEntry=url.pathname.match(/^\/api\/canvas\/image-batches\/([^/]+)(?:\/(start|retry|progress|relocate-preview|relocate))?$/);
      if(canvasBatchEntry){
        const [,operationId,action]=canvasBatchEntry;
        if(!action&&req.method==='GET')return send(200,await canvasBatchImages.state({operationId,projectId:url.searchParams.get('projectId')}));
        if(action==='progress'&&req.method==='GET')return send(200,canvasBatchImages.progress({operationId,projectId:url.searchParams.get('projectId')}));
        if(action==='progress')return send(405,{error:'导入进度只支持读取'});
        if(action==='relocate-preview'&&req.method==='POST')return send(200,await canvasMaterialRelocation.preview({...body,operationId}));
        if(action==='relocate'&&req.method==='POST')return send(200,await canvasMaterialRelocation.relocate({...body,operationId}));
        if(action&&req.method==='POST')return send(200,await canvasBatchImages[action]({...body,operationId}));
      }
      const workbenchStyle=url.pathname.match(/^\/api\/batch-workbench\/([^/]+)\/style(?:\/(propose|approve|begin|return|revise|review|lock|sync|reuse))?$/);
      const workbenchRestyle=url.pathname.match(/^\/api\/batch-workbench\/([^/]+)\/restyle(?:\/(bind|select|begin|recover|issue|adopt|reuseBase|resolveIssue|share))?$/);
      if(workbenchRestyle){
        const [,id,action]=workbenchRestyle;
        if(!action&&req.method==='GET')return send(200,await batchWorkbenchRestyle.read(id));
        if(action&&req.method==='POST')return send(200,await batchWorkbenchRestyle[action](id,body));
      }
      const workbenchRestyleImage=url.pathname.match(/^\/api\/batch-workbench\/([^/]+)\/restyle\/([^/]+)\/images\/([a-f0-9]{32})$/);
      if(workbenchRestyleImage&&req.method==='GET'){
        const {bytes,mime}=await batchWorkbenchRestyle.image(...workbenchRestyleImage.slice(1));
        return send(200,bytes,mime);
      }
      if(workbenchStyle){
        const [,id,action]=workbenchStyle;
        if(!action&&req.method==='GET')return send(200,await batchWorkbenchStyle.read(id));
        if(action&&req.method==='POST')return send(200,await batchWorkbenchStyle[action](id,body));
      }
      const workbenchStyleImage=url.pathname.match(/^\/api\/batch-workbench\/([^/]+)\/style\/(images\/([^/]+)|references\/([^/]+)\/image)$/);
      if(workbenchStyleImage&&req.method==='GET'){
        const [,id,,candidateId,referenceId]=workbenchStyleImage;
        const {bytes,mime}=await (candidateId?batchWorkbenchStyle.candidateImage(id,candidateId):batchWorkbenchStyle.referenceImage(id,referenceId));
        return send(200,bytes,mime);
      }
      const workbenchStyleInput=url.pathname.match(/^\/api\/batch-workbench\/([^/]+)\/style\/explorations\/([^/]+)\/reference$/);
      if(workbenchStyleInput&&req.method==='GET'){
        const {bytes,mime}=await batchWorkbenchStyle.inputReference(workbenchStyleInput[1],workbenchStyleInput[2]);
        return send(200,bytes,mime);
      }
      if(url.pathname==='/api/canvas/restyle/workflow'&&req.method==='POST')return send(200,await restyleWorkflow(service));
      if(url.pathname==='/api/canvas/restyle/begin'&&req.method==='POST')return send(200,await canvasRestyles.begin(body));
      if(url.pathname==='/api/canvas/restyle/return'&&req.method==='POST')return send(200,await canvasRestyles.returned(body));
      if(url.pathname==='/api/canvas/restyle/cancel'&&req.method==='POST')return send(200,await canvasRestyles.cancel(body));
      if(url.pathname==='/api/canvas/restyle/start'&&req.method==='POST')return send(200,await canvasRestyles.start(body));
      if(url.pathname==='/api/canvas/restyle/sync'&&req.method==='POST')return send(200,await canvasRestyles.sync(body));
      if(url.pathname==='/api/canvas/restyle/adopt'&&req.method==='POST')return send(200,await canvasRestyles.adopt(body));
      const batchRestyle=url.pathname.match(/^\/api\/canvas\/restyle\/batches\/(start|sync)$/);
      if(batchRestyle&&req.method==='POST')return send(200,await canvasBatchRestyles[batchRestyle[1]](body));
      const restyleImage=url.pathname.match(/^\/api\/canvas\/restyle\/batches\/([^/]+)\/images\/([^/]+)\/([a-f0-9]{32})$/);
      if(restyleImage&&req.method==='GET'){
        const {bytes}=await canvasBatchRestyles.image(restyleImage[1],restyleImage[2],restyleImage[3],url.searchParams.get('formal')==='1');
        return send(200,bytes,'image/png');
      }
      if(url.pathname==='/api/canvas/save-attachment'&&req.method==='POST')return send(200,await saveCanvasAttachment(service,body));
      if(url.pathname==='/api/canvas/context'&&req.method==='GET'){
        const context=await canvasSourceContext(service,{projectId:url.searchParams.get('projectId'),pageId:url.searchParams.get('pageId'),pageName:url.searchParams.get('pageName')});
        if(context.projectId){
          const tasks=await creativeBatches.index(context.projectId);
          if(tasks.length)context.creativeBatches=tasks;
        }
        if(context.page&&url.searchParams.get('screenReview')==='1'){
          const {pages,scopes,receipts}=await projectScreenReview.read(context.projectId);
          context.screenReview={page:pages.find(page=>page.pageId===context.page.id),scopes:scopes.filter(scope=>scope.pageIds.includes(context.page.id)),
            receipts:receipts.filter(receipt=>receipt.pages.some(page=>page.pageId===context.page.id))};
        }
        return send(200,context);
      }
      if(url.pathname==='/api/canvas/project-reuse'&&req.method==='GET')return send(200,await projectCanvasReuse.list(Object.fromEntries(url.searchParams)));
      const inheritAction=url.pathname.match(/^\/api\/canvas\/component-inheritance\/(choices|preview|apply)$/);
      if(inheritAction&&req.method==='POST')return send(200,await inheritance[inheritAction[1]](body));
      const componentRestoration=url.pathname.match(/^\/api\/canvas\/component-restoration\/(state|image|preview|export-selection|generate|generate-node|select)$/);
      if(componentRestoration){
        const [,action]=componentRestoration;
        const input=Object.fromEntries(url.searchParams);
        if(req.method==='GET'&&action==='image')return send(200,await projectComponentRestoration.image(input),'image/png');
        if(req.method==='GET'&&action==='state')return send(200,await projectComponentRestoration.state(input));
        if(req.method==='POST'&&action==='export-selection')return send(200,await projectComponentRestoration.exportSelection(body),'application/zip');
        if(req.method==='POST'&&action==='generate-node')return send(200,await projectComponentRestoration.generateNode(body));
        if(req.method==='POST'&&['generate','select','preview'].includes(action))return send(200,await projectComponentRestoration[action](body));
      }
      if(url.pathname==='/api/canvas/skill-results'){
        if(req.method==='POST')return send(200,await canvasSkillResults.register(body));
        if(req.method==='GET')return send(200,await canvasSkillResults.state(Object.fromEntries(url.searchParams)));
      }
      if(url.pathname==='/api/canvas/skill-results/file'&&req.method==='GET'){
        const {bytes,mime}=await canvasSkillResults.file(Object.fromEntries(url.searchParams));
        return send(200,bytes,mime);
      }
      if(url.pathname==='/api/canvas/skill-results/link'&&req.method==='POST')return send(200,await canvasSkillResults.link(body));
      if(url.pathname==='/api/canvas/materials-directory'&&req.method==='POST')return send(200,await rememberCanvasMaterialsDirectory(service,body));
      if(url.pathname==='/api/canvas/preview'&&req.method==='POST')return send(200,await canvasFilePreviews.create(body));
      const componentObservation=url.pathname.match(/^\/api\/canvas\/component-observation\/(state|prepare|publish|image|preview|save-position|change-order|revise-boundaries|change-members|confirm|download|reuse-choices|review-bars|recognize)$/);
      const componentBatches=url.pathname.match(/^\/api\/canvas\/component-batches\/(state|prepare|start|sync)$/);
      if(componentBatches&&req.method==='GET'&&componentBatches[1]==='state')
        return send(200,await canvasComponentBatches.state(Object.fromEntries(url.searchParams)));
      if(componentBatches&&req.method==='POST'&&componentBatches[1]!=='state')
        return send(200,await canvasComponentBatches[componentBatches[1]](body));
      const batchLayout=url.pathname.match(/^\/api\/canvas\/component-batches\/layout\/(state|preview|apply)$/);
      if(batchLayout&&batchLayout[1]==='state'&&req.method==='GET')
        return send(200,await canvasBatchLayout.state(Object.fromEntries(url.searchParams)));
      if(batchLayout&&batchLayout[1]!=='state'&&req.method==='POST')
        return send(200,await canvasBatchLayout[batchLayout[1]](body));
      const componentProduction=url.pathname.match(/^\/api\/canvas\/component-production\/(prepare|start|sync|state|image|handoff|progress|usage|execute|review)$/);
      const assembly=url.pathname.match(/^\/api\/canvas\/assembly\/(preview|apply)$/);
      if(assembly&&req.method==='POST')return send(200,await canvasAssembly[assembly[1]](body));
      if(componentProduction){
        const action=componentProduction[1],input=Object.fromEntries(url.searchParams);
        if(req.method==='GET'&&['progress','usage'].includes(action))return send(200,await handoff.canvasRead(input,action));
        if(req.method==='POST'&&action==='handoff')return send(200,await handoff.canvas(body));
        if(req.method==='POST'&&action==='execute')return send(200,await handoff.execute(body));
        if(req.method==='POST'&&action==='start')return send(200,await handoff.start(body));
        if(req.method==='POST'&&['prepare','sync','review'].includes(action))return send(200,await canvasComponentProduction[action](body));
        if(req.method==='GET'&&action==='state')return send(200,await canvasComponentProduction.state(input));
        if(req.method==='GET'&&action==='image')return send(200,await canvasComponentProduction.image(input),'image/png');
      }
      if(componentObservation){
        const [,action]=componentObservation,input=Object.fromEntries(url.searchParams);
        if(req.method==='GET'&&action==='state')return send(200,await canvasComponents.state(input));
        if(req.method==='GET'&&action==='image'){const {bytes,mime}=await canvasComponents.image(input);return send(200,bytes,mime);}
        if(req.method==='GET'&&action==='download'){
          const {bytes,name}=await canvasComponents.download(input);
          res.setHeader('Content-Disposition',`attachment; filename="components.md"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g,char=>'%'+char.charCodeAt(0).toString(16))}`);
          return send(200,bytes,'text/markdown; charset=utf-8');
        }
        if(req.method==='GET'&&action==='reuse-choices')return send(200,await projectCanvasReuse.choices(input));
        if(req.method==='POST'&&action==='review-bars')return send(200,await inheritance.reviewBars(body));
        if(req.method==='POST'&&action==='change-order')return send(200,await canvasComponents.changeOrder(body));
        if(req.method==='POST'&&action==='save-position')return send(200,await canvasComponents.savePosition(body));
        if(req.method==='POST'&&action==='recognize'){
          const {projectId,pageId,operationId,model,analysisAccountId,reasoningEffort,canvas}=body;
          const {pageDigest}=dialogueContext(service,service.current(projectId),pageId);
          const {task}=await projectDialogue.submit(projectId,{operationId,pageId,expectedPageDigest:pageDigest,
            kind:'canvas-component-analysis',canvas,model,analysisAccountId,reasoningEffort,
            text:canvas?.changes?'仅重新识别当前图版的新增和变化组件':'识别当前图版的组件和文字'});
          return send(202,{id:task.id,status:task.status});
        }
        if(req.method==='POST'&&action==='change-members')return send(200,await canvasComponents.changeMembers(body,canvasComponentProduction.validateList));
        if(req.method==='POST'&&action==='revise-boundaries')return send(200,await canvasComponents.reviseBoundaries(body,canvasComponentProduction.validateList));
        if(req.method==='POST'&&action==='confirm')return send(200,await canvasComponents.confirm(body,projectCanvasReuse.reserve,canvasComponentProduction.state));
        if(req.method==='POST'&&action==='publish'&&body.target?.batchId)return send(200,await canvasComponentBatches.publish(body));
        if(req.method==='POST'&&['prepare','publish','preview'].includes(action))return send(200,await canvasComponents[action](body));
      }
      const canvasPreview=url.pathname.match(/^\/api\/canvas\/preview\/([^/]+)(?:\/(image|list))?$/);
      if(canvasPreview&&req.method==='GET'){
        if(!canvasPreview[2])return send(200,canvasFilePreviews.state(canvasPreview[1]));
        if(canvasPreview[2]==='list'){
          const {bytes,name}=canvasFilePreviews.list(canvasPreview[1]);
          res.setHeader('Content-Disposition',`attachment; filename="components.md"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g,char=>'%'+char.charCodeAt(0).toString(16))}`);
          return send(200,bytes,'text/markdown; charset=utf-8');
        }
        const {bytes,mime}=canvasFilePreviews.image(canvasPreview[1]);
        return send(200,bytes,mime);
      }
      if(imageImport){
        const [,id,action,batchId]=imageImport;
        if(action==='image-import-batches'&&req.method==='GET')return send(200,service.imageImportState(id));
        if(action==='image-import-batches'&&req.method==='POST')return send(200,await service.startImageImport(id,body));
        if(action==='image-import-items'&&req.method==='POST')return send(200,await service.uploadImageImportItem(id,body));
        if(action==='image-import-decoder'){service.current(id);if(req.method==='GET')return send(200,await componentRuntime.imageDecoderStatus());if(req.method==='POST'){try{return send(200,await componentRuntime.prepareImageDecoder());}catch(error){throw new ProjectError(error.message,error.status??503);}}}
        if(action==='image-import-source'&&req.method==='GET'){const source=await service.imageImportSource(id,batchId,url.searchParams.get('itemId'));return send(200,source.bytes,source.mime);}
      }
      if(url.pathname==='/api/local-folders/open'&&req.method==='POST')return send(200,await openLocalFolder(service.root,body,openDirectory));
      if(url.pathname==='/api/projects'&&req.method==='GET') return send(200,await service.list({includeDeleted:url.searchParams.get('includeDeleted')==='1'}));
      if(url.pathname==='/api/projects'&&req.method==='POST') return send(201,await service.create(body));
      const creativeRoute=url.pathname.match(/^\/api\/projects\/([^/]+)\/creative\/([\w-]+)$/);
      if(creativeRoute){
        const [,id,action]=creativeRoute,query=Object.fromEntries(url.searchParams);
        if(action==='comparison'&&req.method==='GET')return send(200,await creativeBatches.comparison(id,query),'image/png');
        if(['scope','task','drift','revision'].includes(action)&&req.method==='GET')return send(200,await creativeBatches[action](id,query));
        if(action==='quick'&&req.method==='POST')return send(200,await creativeBatches.quick(id,body));
        if(action==='revision'&&req.method==='POST')return send(200,await creativeBatches.createRevision(id,body));
        if(action==='editor-control'&&req.method==='POST'){
         if(!isCreativeManagement(body?.action))throw new ProjectError('请通过执行对话领取制作。',409);
         return send(200,await creativeBatches.control(id,{...body,editor:true,executor:undefined}));
        }
        if(action==='control'&&req.method==='POST')return send(200,await creativeBatches.control(id,{...body,editor:false}));
        if(action==='layer-quality'&&req.method==='POST')return send(200,await creativeBatches.layerQuality(id,body));
        if(action==='assembly-plan'&&req.method==='POST')return send(200,await creativeBatches.assemblyPlan(id,body));
        if(action==='freeze'&&req.method==='POST')return send(200,await creativeBatches.freeze(id,body));
        if(action==='style'&&req.method==='POST')return send(200,await creative.bind(id,body));
        if(action==='rules'&&req.method==='POST')return send(200,await creative.rules(id,body));
        if(action==='layered-style'&&req.method==='POST')return send(200,await creative.layered(id,body));
        if(action==='image'&&req.method==='GET')return send(200,await creative.image(id,query),'image/png');
      }
      const projectSample=url.pathname.match(/^\/api\/projects\/([^/]+)\/style-sample$/);
      if(projectSample){
        if(req.method==='GET')return send(200,await projectStyleSample.read(projectSample[1],url.searchParams.get('pageId')));
        if(req.method==='POST')return send(200,await projectStyleSample.create(projectSample[1],body));
      }
      const updates=url.pathname.match(/^\/api\/projects\/([^/]+)\/canvas-updates$/);
      if(updates&&req.method==='GET'){
        const id=updates[1],project=service.current(id);
        return send(200,{revision:project.revision,receiptIndex:await projectDelivery.receiptIndex(id),
          ...await projectScreenReview.latestAdoption(id)});
      }
      const screenReview=url.pathname.match(/^\/api\/projects\/([^/]+)\/screen-review$/);
      if(screenReview){
        if(req.method==='GET'&&url.searchParams.get('latestAdoption')==='1')return send(200,await projectScreenReview.latestAdoption(screenReview[1]));
        if(req.method==='GET')return send(200,await projectScreenReview.read(screenReview[1],url.searchParams.get('batchId')));
        if(req.method==='POST')return send(200,await projectScreenReview.update(screenReview[1],body));
      }
      const projectDeliveryReceipt=url.pathname.match(/^\/api\/projects\/([^/]+)\/delivery\/receipts(?:\/([^/]+))?$/);
      if(projectDeliveryReceipt&&req.method==='GET'){
        const [,id,deliveryId]=projectDeliveryReceipt;
        return send(200,deliveryId?await projectDelivery.readReceipt(id,deliveryId,{details:true}):
          await projectDelivery.receipts(id,url.searchParams.get('pageId'),{summaryOnly:url.searchParams.get('summary')==='1'}));
      }
      const projectDeliveryRoute=url.pathname.match(/^\/api\/projects\/([^/]+)\/delivery(?:\/(open|scope))?$/);
      if(projectDeliveryRoute){
        const [,id,action]=projectDeliveryRoute;
        if(req.method==='GET'&&!action){
          releaseMutation=await beginMutation();
          const pageId=url.searchParams.get('pageId');
          return send(200,pageId?await projectDelivery.page(id,pageId):await projectDelivery.review(id));
        }
        if(req.method==='POST')return send(200,await projectDelivery[action??'deliver'](id,body));
      }
      const layoutReview=url.pathname.match(/^\/api\/projects\/([^/]+)\/pages\/([^/]+)\/layer-layout-review\/(preview|apply)$/);
      if(layoutReview&&req.method==='POST')return send(200,await reviewLayerLayout(service,planning,visual,layoutReview[1],layoutReview[2],body,layoutReview[3]));
      const comparisonStart=url.pathname.match(/^\/api\/projects\/([^/]+)\/pages\/([^/]+)\/image-version-comparisons$/);
      if(comparisonStart&&req.method==='POST')return send(200,await imageComparisons.create(comparisonStart[1],comparisonStart[2],body));
      const imageVersionLayoutRoute=url.pathname.match(/^\/api\/projects\/([^/]+)\/pages\/([^/]+)\/image-version-canvas\/layout$/);
      const imageVersionStyleRoute=url.pathname.match(/^\/api\/projects\/([^/]+)\/pages\/([^/]+)\/image-version-canvas\/(style-source|style-preview\.png)$/);
      if(imageVersionStyleRoute&&req.method==='GET'){
        releaseMutation=await beginMutation();
        const [,projectId,pageId,action]=imageVersionStyleRoute;
        const asImage=action==='style-preview.png';
        const target={...Object.fromEntries(url.searchParams),projectId,pageId};
        return send(200,await styleNode.preview(target,asImage),asImage?'image/png':undefined);
      }
      if(imageVersionLayoutRoute&&req.method==='POST'){
        const [,projectId,pageId]=imageVersionLayoutRoute;
        return send(200,await saveImageVersionLayout(service,projectId,pageId,body));
      }
      const originalSwitchRoute=url.pathname.match(/^\/api\/projects\/([^/]+)\/pages\/([^/]+)\/image-version-canvas\/switch-original$/);
      if(originalSwitchRoute&&req.method==='POST'){
        const [,projectId,pageId]=originalSwitchRoute;
        return send(200,await switchPageOriginal(service,planning,projectId,pageId,body));
      }
      const nodeDeletionRoute=url.pathname.match(/^\/api\/projects\/([^/]+)\/pages\/([^/]+)\/image-version-canvas\/delete-node$/);
      if(nodeDeletionRoute&&['GET','POST'].includes(req.method)){
        const [,projectId,pageId]=nodeDeletionRoute,remove=req.method==='POST';
        const input=remove?body:Object.fromEntries(url.searchParams);
        return send(200,await imageVersionNodeDeletion(service,projectId,pageId,input,{remove}));
      }
      const imageEditReturn=url.pathname.match(/^\/api\/projects\/([^/]+)\/pages\/([^/]+)\/image-edits\/([^/]+)\/([^/]+)\/(returned|reviewed)$/);
      if(imageEditReturn&&req.method==='GET'){
        const [,projectId,pageId,requestId,attemptId,kind]=imageEditReturn;
        return send(200,await imageVersionEdits.returnedImage({projectId,pageId,requestId},attemptId,kind),'image/png');
      }
      const imageEditRoute=url.pathname.match(/^\/api\/projects\/([^/]+)\/pages\/([^/]+)\/image-edits(?:\/(preview|preview\.png)|\/([^/]+)(?:\/(source|reference|begin|sync))?)?$/);
      if(imageEditRoute){
        const [,projectId,pageId,preview,requestId,asset]=imageEditRoute;
        const target={projectId,pageId,requestId};
        if(req.method==='GET'&&preview){
          const exact={...Object.fromEntries(url.searchParams),projectId,pageId};
          const png=preview==='preview.png';
          return send(200,await imageVersionEdits.preview(exact,png),png?'image/png':undefined);
        }
        if(req.method==='POST'&&requestId&&['begin','sync'].includes(asset))
          return send(200,await imageVersionEdits[asset](target,body));
        if(req.method==='GET'&&requestId&&!['begin','sync'].includes(asset))return asset?
          send(200,await imageVersionEdits.frozenImage(target,asset),'image/png'):
          send(200,await imageVersionEdits.read(target));
        if(req.method==='POST'&&!preview&&!requestId)return send(200,await imageVersionEdits.start(target,body));
      }
      const imageVersionCanvasRoute=url.pathname.match(/^\/api\/projects\/([^/]+)\/pages\/([^/]+)\/image-version-canvas$/);
      if(imageVersionCanvasRoute&&req.method==='GET'){
        releaseMutation=await beginMutation();
        const [,projectId,pageId]=imageVersionCanvasRoute;
        const project=await service.readCanvasProject(projectId);
        return send(200,await layeredImageVersions.decorateCanvas(project,service.pageFor(project,pageId)));
      }
      const versionAssetRoute=url.pathname.match(/^\/api\/projects\/([^/]+)\/image-version-canvas\/assets\/([a-f0-9]{64})\.png$/);
      if(versionAssetRoute&&req.method==='GET'){
        releaseMutation=await beginMutation();
        return send(200,await layeredImageVersions.asset(...versionAssetRoute.slice(1)),'image/png');
      }
      const imageVersionLayeredRoute=url.pathname.match(/^\/api\/projects\/([^/]+)\/pages\/([^/]+)\/image-version-canvas\/nodes\/([^/]+)\/versions\/([^/]+)\/(layers|inspect-revision|sync-revision|upload-image|save|branch|preview|preview-info|thumbnail|adopt|component-list|component-list-folder|legacy-request|legacy-reference)$/);
      if(imageVersionLayeredRoute){
        const [,projectId,pageId,nodeId,versionId,action]=imageVersionLayeredRoute;
        const ref={projectId,pageId,nodeId,versionId};
        if(req.method==='GET'){
          releaseMutation=await beginMutation();
          if(action==='preview-info')return send(200,await layeredImageVersions.previewInfo(ref));
          if(action==='legacy-request'||action==='legacy-reference'){
            if(nodeId!==versionId)throw service.editError('请选择原换风格图版。',404);
            const record=await canvasRestyles.candidateEvidence(ref,action==='legacy-reference');
            return action==='legacy-reference'?send(200,record.bytes,record.mime):send(200,record);
          }
          if(action==='layers')return send(200,await layeredImageVersions.layers(ref,{
            history:url.searchParams.get('history')==='1',design:url.searchParams.get('design')==='1'}));
          if(action==='component-list')return send(200,await layeredImageVersions.componentList(ref),'text/markdown; charset=utf-8');
          if(action==='preview'||action==='thumbnail')return send(200,await layeredImageVersions.image(ref,action==='thumbnail'),'image/png');
        }
        if(req.method==='POST'){
          if(action==='component-list-folder'){
            const folder=await layeredImageVersions.componentListFolder(ref);
            try{await openDirectory(folder.directory);}
            catch{throw service.editError('无法打开组件清单文件夹，请检查本机文件管理器及目录权限。',500);}
            return send(200,folder);
          }
          if(action==='adopt')return send(200,await adoptImageVersion(ref));
          if(action==='sync-revision')return send(200,await layeredImageVersions.syncRevision(ref,body));
          if(action==='inspect-revision')return send(200,await layeredImageVersions.inspectRevision(ref,body));
          if(action==='upload-image')return send(200,await layeredImageVersions.uploadImage(ref,body));
          if(action==='save'||action==='branch')return send(200,await layeredImageVersions.save(ref,body,action==='branch'));
          if(action==='preview'||action==='thumbnail')return send(200,await layeredImageVersions.image(ref,action==='thumbnail',body));
        }
      }
      const projectRestorationRoute=url.pathname.match(/^\/api\/projects\/([^/]+)\/pages\/([^/]+)\/restoration(?:\/(select)|\/versions\/([^/]+)(?:\/assets\/([^/]+))?)?$/);
      if(projectRestorationRoute){
        const [,id,pageId,action,versionId,assetId]=projectRestorationRoute;
        if(req.method==='GET'&&!action){
          releaseMutation=await beginMutation();
          if(assetId)return send(200,await projectRestoration.image(id,pageId,versionId,assetId),'image/png');
          return send(200,versionId?await projectRestoration.snapshot(id,pageId,versionId):await projectRestoration.state(id,pageId));
        }
        if(req.method==='POST'&&action==='select')return send(200,await projectRestoration.select(id,pageId,body));
      }
      const projectRestorationArt=url.pathname.match(/^\/api\/projects\/([^/]+)\/pages\/([^/]+)\/restoration\/art-revisions(?:\/([^/]+)\/(image|adopt))?$/);
      if(projectRestorationArt){
        const [,id,pageId,candidateId,action]=projectRestorationArt,art=projectRestoration.art;
        if(req.method==='GET'&&action==='image')return send(200,await art.image(id,pageId,candidateId),'image/png');
        if(req.method==='POST'&&!action)return send(200,await art.inspect(id,pageId,body));
        if(req.method==='POST'&&action==='adopt')return send(200,await art.adopt(id,pageId,candidateId,body));
      }
      const projectAdaptationRead=url.pathname.match(/^\/api\/projects\/([^/]+)\/pages\/([^/]+)\/restoration\/versions\/([^/]+)\/adaptation(?:\/([^/]+)\/([^/]+)\.png)?$/);
      if(projectAdaptationRead&&req.method==='GET'){
        releaseMutation=await beginMutation();
        const [,id,pageId,versionId,confirmationId,viewportId]=projectAdaptationRead,adaptation=projectRestoration.adaptation;
        if(confirmationId)return send(200,await adaptation.preview(id,pageId,versionId,confirmationId,viewportId),'image/png');
        return send(200,await adaptation.read(id,pageId,versionId,url.searchParams.get('confirmationId')));
      }
      const projectAdaptationAction=url.pathname.match(/^\/api\/projects\/([^/]+)\/pages\/([^/]+)\/restoration\/adaptation\/(rules|preview|confirm)$/);
      if(projectAdaptationAction&&req.method==='POST'){
        const [,id,pageId,action]=projectAdaptationAction;
        return send(200,await projectRestoration.adaptation[action==='preview'?'prepare':action](id,pageId,body));
      }
      const attachedList=url.pathname.match(/^\/api\/projects\/([^/]+)\/batch-attachments\/([^/]+)\/([^/]+)\/lists\/([^/]+)$/);
      if(attachedList&&req.method==='GET')return send(200,await layeredImageVersions.attachedList(...attachedList.slice(1)),'text/markdown; charset=utf-8');
      const batchAttachment=url.pathname.match(/^\/api\/projects\/([^/]+)\/batch-attachments(?:\/(preview|apply|select-layout))?$/);
      if(batchAttachment){
        const [,id,action]=batchAttachment;
        if(!action&&req.method==='GET')return send(200,await projectBatchAttachments.list(id));
        if(action&&req.method==='POST')return send(200,await projectBatchAttachments[action==='select-layout'?'selectLayout':action](id,body));
      }
      const closeAnalysis=url.pathname.match(/^\/api\/projects\/([^/]+)\/close-analysis$/);
      if(closeAnalysis&&req.method==='POST'){
        const id=closeAnalysis[1];
        let record;
        try{record=await planningBridge.closeAnalysis(body.requestId,{...body,projectId:id});}
        catch(error){throw new ProjectError(error.status?error.message:'结束分析等待失败，请保留原操作并核对本地保存。',error.status??500);}
        return send(200,structuredClone(service.current(record.context.projectId)));
      }
      const availabilityRoute=url.pathname.match(/^\/api\/projects\/([^/]+)\/conversations\/availability$/);
      if(availabilityRoute&&['GET','POST'].includes(req.method))return send(200,await conversationAvailability[req.method==='POST'?'check':'inspect'](availabilityRoute[1],req.method==='POST'?body:{role:url.searchParams.get('role'),pageId:url.searchParams.get('pageId')??undefined,interfaceId:url.searchParams.get('interfaceId')??undefined}));
      const batchReadinessRoute=url.pathname.match(/^\/api\/projects\/([^/]+)\/batch-readiness(?:\/([^/]+))?(?:\/(confirm|reconcile|scope))?$/);
      if(batchReadinessRoute){
        if(!batchReadiness)throw new ProjectError('工程角色准备尚未启用',409);
        const [,id,batchId,action]=batchReadinessRoute;
        if(req.method==='GET')return send(200,batchId?await batchReadiness.get(id,batchId):await batchReadiness.list(id));
        if(req.method==='POST')return send(200,action?await batchReadiness[action](id,batchId,body):await batchReadiness.preview(id,body));
      }
      if(hostOperations){
        if(url.pathname==='/api/host/projects'&&req.method==='GET')return send(200,await hostOperations.projects(url.searchParams.get('workspaceId')));
        if(url.pathname==='/api/host/projects'&&req.method==='POST')return send(202,{operation:await hostOperations.refresh(body)});
        const operation=url.pathname.match(/^\/api\/host\/operations\/([^/]+)$/);
        if(operation&&req.method==='GET')return send(200,await hostOperations.inspect(decodeURIComponent(operation[1])));
        const managementHistory=url.pathname.match(/^\/api\/projects\/([^/]+)\/conversations\/operations$/);
        if(managementHistory&&req.method==='GET')return send(200,await hostOperations.history(managementHistory[1]));
        const candidates=url.pathname.match(/^\/api\/projects\/([^/]+)\/conversations\/candidates$/);
        if(candidates&&req.method==='GET')return send(200,await hostOperations.candidates(candidates[1],{role:url.searchParams.get('role'),pageId:url.searchParams.get('pageId')??undefined,interfaceId:url.searchParams.get('interfaceId')??undefined}));
        if(candidates&&req.method==='POST')return send(202,{operation:await hostOperations.refreshCandidates(candidates[1],body)});
        const conversationAction=url.pathname.match(/^\/api\/projects\/([^/]+)\/conversations\/(project|ensure|continue|associate|open|reconcile)$/);
        if(conversationAction&&req.method==='POST'){
          const [,id,action]=conversationAction;
          return send(200,await hostOperations[{project:'select',ensure:'ensure',continue:'continue',associate:'associate',open:'open',reconcile:'reconcile'}[action]](id,body));
        }
      }
      const preflight=url.pathname.match(/^\/api\/projects\/([^/]+)\/conversations\/preflight$/);
      if(preflight&&req.method==='POST'){
        if(!hostOperations)throw new ProjectError('直连测试实例不提供工程能力预检',409);
        const id=preflight[1],result=await hostOperations.preflight(id,body),recovery=preflightRecovery(result);
        if(body.recoveryAction==='diagnose'){
          if(body.confirmed!==true||!recovery.canDiagnose)throw new ProjectError('当前范围尚未满足只读诊断条件，请重新核对业务能力。',409);
          const diagnostic=await hostDiagnostics.prepare(id,{confirmed:true,role:body.role,context:body},{expectedBindingId:result.binding.id});
          return send(200,{...recovery,diagnostic:diagnostic.operation});
        }
        return send(200,{...result,recovery});
      }
      const conversations=url.pathname.match(/^\/api\/projects\/([^/]+)\/conversations$/);
      if(conversations&&req.method==='GET'){
        const state=await conversationAvailability.decorate(conversations[1],service.conversationState(conversations[1],{pageId:url.searchParams.get('pageId')??undefined,interfaceId:url.searchParams.get('interfaceId')??undefined}));
        // 编辑器用同一快照核对画布内容后同步修订；原归属读取契约保持兼容。
        if(url.searchParams.get('editorContext')==='1'){state.project=structuredClone(service.current(conversations[1]));state.project.conversationBindings=structuredClone(state);delete state.project.conversationBindings.project;}
        return send(200,state);
      }
      if(url.pathname==='/api/project-import'&&req.method==='POST')return send(201,await service.importProject(body));
      const visualStatusRoute=url.pathname.match(/^\/api\/projects\/([^/]+)\/visual-request-status$/);
      if(visualStatusRoute&&req.method==='GET'){
        const pageId=url.searchParams.get('pageId'),requestId=url.searchParams.get('requestId');
        if(!pageId||requestId?.length>256)throw new ProjectError('视觉稿状态查询需要有效的界面和原请求标识。',400);
        return send(200,{original:await visualRequestStatus(visualStatusRoute[1],pageId,requestId)});
      }
      const endVisualWaitRoute=url.pathname.match(/^\/api\/projects\/([^/]+)\/visual-end-unstarted$/);
      if(endVisualWaitRoute&&req.method==='POST'){
        const id=endVisualWaitRoute[1],value=await endUnstartedVisual(id,body);
        wakeBatchVisuals(id);return send(200,value);
      }
      const recoveryRoute=url.pathname.match(/^\/api\/projects\/([^/]+)\/(task-recovery|check-generation|recover-task-return|continue-task|task-control)$/);
      if(recoveryRoute){
        if(!same(req.headers['x-layerscene-token']))throw new ProjectError('编辑器连接已失效，请刷新后重试。',403);
        const id=recoveryRoute[1],p=service.current(id),bridges={visual:visualBridge,analysis:planningBridge,component:componentBridge};
        const recoverySummary=async(pageId)=>{
          const current=service.current(id);
          if(pageId)service.pageFor(current,pageId);
          const [drafts,analysisTasks,projectReuse]=await Promise.all([
            pendingDrafts.list(id),projectDialogue.taskStates(id),projectCanvasReuse.list({projectId:id,pageId},{projectWide:true})
          ]);
          const assemblies=(current.sceneAssembly?.batches??[]).map(batch=>service.assemblyState(id,batch.id));
          const value={...await taskRecovery(current,bridges,{service,drafts:drafts.drafts,assemblies,
            reviews:batchVisual.management(id,drafts.drafts,{includeMembers:true}).reviews}),analysisTasks,
            imageEdits:(current.visualDrafts?.imageVersionEdits??[]).filter(edit=>!pageId||edit.source.pageId===pageId)
              .map(edit=>({...imageVersionEditSummary(current,edit),resultNodeId:edit.attempts.at(-1)?.result?.nodeId})),
            imageImports:service.imageImportState(id).batches,reuseRecords:projectReuse.records};
          if(pageId){
            value.tasks=value.tasks.filter(task=>task.pageId===pageId);
            value.analysisTasks=value.analysisTasks.filter(task=>task.context.pageId===pageId);
            value.summaries=value.summaries.filter(summary=>summary.pageId===pageId);
            value.imageImports=value.imageImports.filter(batch=>batch.items.some(item=>(item.pageId??item.duplicateOf?.pageId)===pageId));
          }
          return value;
        };
        if(req.method==='GET'&&recoveryRoute[2]==='task-recovery')return send(200,await recoverySummary(url.searchParams.get('pageId')));
        if(req.method==='POST'&&recoveryRoute[2]==='task-control'){
          const input=taskControlInput(service,body);
          if(input.stage===analysisStage)return send(200,await projectDialogue.control(id,input));
          assertRequestExecution(service,id,input.requestId);
          const {drafts}=await pendingDrafts.list(id);
          let verifiedRestart,checkedComponent;
          const locate=project=>{
            const entry=productionRecords(project).find(item=>item.stage===input.stage&&item.requestId===input.requestId);
            if(!entry||!linkedProduction(entry,drafts))throw new ProjectError('未找到当前工程对话交接的原制作任务。',404);
            return entry;
          };
          const check=async project=>{
            const entry=locate(project);
            if(!productionControlActions(project,entry).includes(input.action))
              throw new ProjectError('原制作的当前状态不支持此控制，请刷新后核对。',409);
            if(input.action==='resume'){
              const original=await bridges[input.stage].inspectRequest(input.requestId);
              if(!original||original.context?.projectId!==id||original.status==='unknown')
                throw new ProjectError('原制作请求待核对，保留暂停决定。',409);
              if(productionRestartRequired(service,input.stage,original)){
                if(input.stage==='component'&&checkedComponent?.requestId===original.requestId&&checkedComponent.revision===original.revision){
                  verifiedRestart=original;
                }else if(input.stage!=='visual'||!productionNotClaimed(original)){
                  throw new ProjectError('原制作的领取或执行状态待核对，原暂停决定已保留。',409);
                }else{
                  await verifyProductionConnection(original,input.stage);
                  await visual.checkOriginalQueue(original);
                  verifiedRestart=original;
                }
              }else if(original.restored)throw new ProjectError('原制作请求待核对，保留暂停决定。',409);
            }
          };
          if(input.action==='replace'){
            const existing=p.directionReplacements?.records.some(record=>record.operationId===input.operationId);
            if(existing)locate(p);
            else await check(p);
            return send(200,await directions.submit(id,{operationId:input.operationId,intent:'replace',confirmed:true,requirements:input.requirements,targets:[{requestId:input.requestId}]}));
          }
          if(input.stage==='component'&&input.action==='resume'&&taskControlFor(p,input.stage,input.requestId)?.state==='paused'){
            locate(p);
            const original=await bridges.component.inspectRequest(input.requestId);
            if(productionRestartRequired(service,input.stage,original)){
              const task=locate(p).task,pause=taskControlFor(service.current(id),input.stage,input.requestId);
              if(original.execution?.executorId||p.componentImageCoordination?.images.find(image=>image.id===task.imageCoordinationId)?.owner?.executorId){
                return send(200,await taskContinuation.begin(id,input,`http://${host}`,{pauseOperationId:pause.operationId,input}));
              }
              await taskContinuation.checkPausedComponentQueue(id,original);
              checkedComponent=original;
            }
          }
          const control=await service.candidateOperation(id,()=>withWorkflowAdmission(service,id,async()=>{
            const result=await saveTaskControl(service,id,input,check);
            if(verifiedRestart){
              rememberProductionExecution(service,input.stage,verifiedRestart);
              if(directHandoffKind(verifiedRestart)==='component'&&verifiedRestart.responseWait?.directHandoff&&!verifiedRestart.responseWait.handoffReceived)
                currentSession.activateComponentHandoff(input.requestId);
            }
            return result;
          }));
          projectDialogue.wake(id);
          wakeComponentQueue(id);
          return send(200,{control,dispatchGranted:false});
        }
        if(req.method==='POST'&&recoveryRoute[2]==='continue-task')return send(200,await taskContinuation.begin(id,body,`http://${host}`));
        if(req.method==='POST'&&recoveryRoute[2]==='check-generation'){
          assertRequestExecution(service,id,body.requestId);
          await generation.recover(id,{requestId:body.requestId});
          return send(200,await recoverySummary());
        }
        if(req.method==='POST'&&recoveryRoute[2]==='recover-task-return'){
          assertRequestExecution(service,id,body.requestId);
          const bridge=bridges[body.stage],tasks=(await taskRecovery(p,bridges)).tasks;
          if(!bridge||!tasks.some(t=>t.stage===body.stage&&t.requestId===body.requestId))throw new ProjectError('原返回不属于当前工程与阶段',409);
          await bridge.retryReturn(body.requestId);return send(200,await recoverySummary());
        }
      }
      const portable=url.pathname.match(/^\/api\/projects\/([^/]+)\/(backup|recovery-status)$/);
      if(portable&&req.method==='POST'&&portable[2]==='backup'){const archive=await service.backupProject(portable[1]);await retainLocalBackup(service.root,archive);return send(200,archive);}
      if(portable&&req.method==='GET'&&portable[2]==='recovery-status')return send(200,await service.recoveryStatus(portable[1]));
      const suite=url.pathname.match(/^\/api\/projects\/([^/]+)\/(suite-scope|suite-confirm-scope|suite-state|suite-request|suite-export|suite-revise)$/);
      if(suite){const [,id,action]=suite;
        if(req.method==='GET'&&action==='suite-state')return send(200,await service.suiteState(id));
        if(req.method==='GET'&&action==='suite-export'){const exported=service.exportSuitePlan(id),file=url.searchParams.get('file');if(!file)return send(200,exported);if(!Object.hasOwn(exported.files,file))throw new ProjectError('规划文件不存在',404);return send(200,exported.files[file],file.endsWith('.json')?'application/octet-stream':'text/markdown; charset=utf-8');}
        if(req.method==='POST'&&action==='suite-scope')return send(200,await service.saveSuiteScope(id,body));
        if(req.method==='POST'&&action==='suite-revise')return send(200,await service.reviseSuitePlan(id,body));
        if(req.method==='POST'&&action==='suite-confirm-scope')return send(200,await service.confirmSuiteScope(id,body));
        if(req.method==='POST'&&action==='suite-request'){
          const expectedBinding=body.expectedBinding;
          if(expectedBinding!==undefined&&body.phase!=='design-advice')throw new ProjectError('冻结双职责仅适用于本页设计建议',409);
          const advice=body.phase==='design-advice',bindings=advice&&Array.isArray(body.referenceBindings)?body.referenceBindings:[];
          const referenceIds=[...new Set(bindings.map(binding=>binding?.referenceId).filter(id=>typeof id==='string'&&id))];
          await beforeDispatch(()=>prepareDispatch(id,'planning',advice?body.pageId:undefined,'suite-plan',expectedBinding,{imageRead:!advice||bindings.length>0,referenceIds}));
          suiteBridge.setOrigin(`http://${host}`);
          return send(200,await service.suiteRequest(id,body,
            draftBridgeSubmission(suiteBridge,v=>({...v,expectedBinding,targetThreadId:expectedBinding?.targetThreadId??componentThreadId}))));
        }
      }
      const directionRoute=url.pathname.match(/^\/api\/projects\/([^/]+)\/direction-replacements$/);
      if(directionRoute&&req.method==='GET')return send(200,directions.list(directionRoute[1]));
      if(directionRoute&&req.method==='POST')return send(200,await directions.submit(directionRoute[1],body));
      const fallbackSuccessor=url.pathname.match(/^\/api\/projects\/([^/]+)\/fallback-successor(?:\/(proposal|approve|start))?$/);
      if(fallbackSuccessor){const [,id,action]=fallbackSuccessor;
        if(req.method==='GET')return send(200,generation.successors.list(id));
        if(req.method==='POST'&&action==='proposal')return send(200,await generation.successors.propose(id,body));
        if(req.method==='POST'&&action==='approve')return send(200,await generation.successors.approve(id,body));
        if(req.method==='POST'&&action==='start'){
          const request=await startIndependentComponent(id,body.approvalId,host,generation.successors);
          return send(200,{request,project:structuredClone(service.current(id)),dispatchGranted:false});
        }
      }
      const alphaIntermediate=url.pathname.match(/^\/api\/projects\/([^/]+)\/alpha-intermediate(?:\/(proposal|approve|start))?$/);
      if(alphaIntermediate){const [,id,action]=alphaIntermediate;
        if(req.method==='GET')return send(200,generation.intermediates.list(id));
        if(req.method==='POST'&&action==='proposal')return send(200,await generation.intermediates.propose(id,body));
        if(req.method==='POST'&&action==='approve')return send(200,await generation.intermediates.approve(id,body));
        if(req.method==='POST'&&action==='start'){
          const request=await startIndependentComponent(id,body.approvalId,host,generation.intermediates);
          return send(200,{request,project:structuredClone(service.current(id)),dispatchGranted:false});
        }
      }
      const alphaSingle=url.pathname.match(/^\/api\/projects\/([^/]+)\/alpha-single(?:\/(proposal|approve|start))?$/);
      if(alphaSingle){const [,id,action]=alphaSingle;
        if(req.method==='GET')return send(200,generation.singles.list(id));
        if(req.method==='POST'&&action==='proposal')return send(200,await generation.singles.propose(id,body));
        if(req.method==='POST'&&action==='approve')return send(200,await generation.singles.approve(id,body));
        if(req.method==='POST'&&action==='start'){
          const request=await startIndependentComponent(id,body.approvalId,host,generation.singles);
          return send(200,{request,project:structuredClone(service.current(id)),dispatchGranted:false});
        }
      }
      const alphaSolidSingle=url.pathname.match(/^\/api\/projects\/([^/]+)\/alpha-solid-single(?:\/(proposal|approve|start))?$/);
      if(alphaSolidSingle){const [,id,action]=alphaSolidSingle;
        if(req.method==='GET')return send(200,generation.solidSingles.list(id));
        if(req.method==='POST'&&action==='proposal')return send(200,await generation.solidSingles.propose(id,body));
        if(req.method==='POST'&&action==='approve')return send(200,await generation.solidSingles.approve(id,body));
        if(req.method==='POST'&&action==='start'){
          const request=await startIndependentComponent(id,body.approvalId,host,generation.solidSingles);
          return send(200,{request,project:structuredClone(service.current(id)),dispatchGranted:false});
        }
      }
      const imageCoordination=url.pathname.match(/^\/api\/projects\/([^/]+)\/image-coordination(?:\/([^/]+))?$/);
      if(imageCoordination){const [,id,imageId]=imageCoordination;
        if(req.method==='GET'&&imageId==='batches')return send(200,{batches:componentBatchScheduling.list(id),capacity:await hostImageCapacity(service),dispatchGranted:false});
        if(req.method==='GET'&&imageId==='capacity')return send(200,await hostImageCapacity(service));
        if(req.method==='GET'&&imageId==='occupancy')return send(200,await imageOccupancy(service,id));
        if(req.method==='POST'&&imageId==='occupancy')return send(200,await releaseImageOccupancy(service,id,body,()=>visualBridge.snapshotRequest(body.id)));
        if(req.method==='POST'&&imageId==='batch')return send(200,await componentBatchScheduling.register(id,body));
        if(req.method==='GET')return send(200,imageId?componentImages.get(id,imageId):{images:componentImages.list(id),dispatchGranted:false});
        if(req.method==='POST'&&imageId==='confirmation')return send(200,await componentImages.confirmation(id,body));
      }
      const continuousMatch=url.pathname.match(/^\/api\/projects\/([^/]+)\/continuous-analysis$/);
      if(continuousMatch&&req.method==='POST'){
        if(body.batchSource!==undefined)throw new ProjectError('请从批量组件入口指定批次分析来源');
        await beforeDispatch(()=>prepareDispatch(continuousMatch[1],'editing',body.pageId,'reference-analysis'));
        planningBridge.setOrigin(`http://${host}`);
        return send(200,await continuous.analyze(continuousMatch[1],body,draftBridgeSubmission(planningBridge,v=>({...v,targetThreadId:componentThreadId}))));
      }
      const existingAssetsDraft=url.pathname.match(/^\/api\/projects\/([^/]+)\/existing-assets-draft\/([^/]+)$/);
      if(existingAssetsDraft&&req.method==='GET'){
        const [,id,pageId]=existingAssetsDraft,project=service.current(id);
        service.pageFor(project,pageId);
        const draft=pageDraft(project,pageId);
        return send(200,{revision:project.revision,draft:draft&&belongsToCurrentVersion(project,pageId,draft.basis)?draft:null});
      }
      const continuousState=url.pathname.match(/^\/api\/projects\/([^/]+)\/continuous-state\/([^/]+)$/);
      if(continuousState&&req.method==='GET'){const [_,id,pageId]=continuousState;return send(200,service.current(id).stylePages?.creations.some(c=>c.pageId===pageId)?stylePages.listState(id,pageId):continuous.inspect(id,pageId));}
      const continuousReuse=url.pathname.match(/^\/api\/projects\/([^/]+)\/continuous-reuse$/);
      if(continuousReuse&&req.method==='POST'){const id=continuousReuse[1];return send(200,await (service.current(id).stylePages?.creations.some(c=>c.pageId===body.pageId)?stylePages:continuous).selectReuse(id,body));}
      const continuousCreate=url.pathname.match(/^\/api\/projects\/([^/]+)\/continuous-create$/);
      if(continuousCreate&&req.method==='POST'){const id=continuousCreate[1],c=service.current(id).stylePages?.creations.find(c=>c.pageId===body.pageId),result=await localCreation(id,()=>c?stylePages.create(id,{...body,creationId:c.id}):continuous.create(id,body));await prepareBatch(continuousCreate[1],result.batch);componentBridge.setOrigin(`http://${host}`);result.state=await advance(continuousCreate[1],{batchId:result.batch.id});result.project=structuredClone(service.current(continuousCreate[1]));return send(200,result);}
      const stylePageRoute=url.pathname.match(/^\/api\/projects\/([^/]+)\/(style|restyle)-page-(start|analysis|preview|store-preview|confirm-content|confirm-visual|confirm-plan|explore|use-visual|create|assemble|review|state)(?:\/([^/]+))?$/);
      if(stylePageRoute){
        const [,id,kind,action,creationId]=stylePageRoute, uploaded=kind==='restyle';
        if(req.method==='GET'&&action==='state')return send(200,(uploaded?restylePages:stylePages).inspect(id,creationId));
        if(req.method==='POST'){
          if(uploaded&&action==='start')return send(200,await restylePages.start(id,body));
          if(uploaded)restylePages.inspect(id,body.creationId);
          if(uploaded&&action==='confirm-content')return send(200,await restylePages.confirmContent(id,body));
          if(action==='analysis'){await beforeDispatch(()=>prepareDispatch(id,'editing',service.current(id).stylePages?.creations.find(c=>c.id===body.creationId)?.pageId,'style-page-analysis'));planningBridge.setOrigin(`http://${host}`);return send(200,await stylePages.analyze(id,body,
            draftBridgeSubmission(planningBridge,v=>({...v,targetThreadId:componentThreadId}))));}
          const methods={'start':'start','preview':'preview','store-preview':'storePreview','confirm-visual':'confirmVisual','confirm-plan':'confirmPlan','explore':'explore','use-visual':'useGeneratedVisual','create':'create','assemble':'assemble','review':'review'};
          if(methods[action]){const result=action==='create'?await localCreation(id,()=>stylePages.create(id,body)):await stylePages[methods[action]](id,body);if(action==='create'&&result.batch.members.some(m=>m.kind!=='qualified-version')){await prepareBatch(id,result.batch);componentBridge.setOrigin(`http://${host}`);result.state=await advance(id,{batchId:result.batch.id});result.project=structuredClone(service.current(id));}return send(200,result);}
        }
      }
      const deliveryState=url.pathname.match(/^\/api\/projects\/([^/]+)\/existing-assets-exports(?:\/([^/]+))?$/);
      if(deliveryState&&req.method==='GET'){
        const [,id,exportId]=deliveryState;
        return send(200,await service.existingAssetsExportState(id,exportId,Object.fromEntries(url.searchParams)));
      }
      const canvasBatchExport=url.pathname.match(/^\/api\/projects\/([^/]+)\/canvas-batch-exports\/(start|prepare-page|write-page|finish|cancel|open)$/);
      if(canvasBatchExport&&req.method==='POST')return send(200,await canvasBatchExports(canvasBatchExport[1],canvasBatchExport[2],body));
      const selection=url.pathname.match(/^\/api\/projects\/([^/]+)\/export-selection$/);
      if(selection&&req.method==='POST'){
        const id=selection[1];
        const zip=await service.candidateOperation(id,()=>exportLibrarySelection(service,id,body));
        return send(200,zip,'application/zip');
      }
      const exporting=url.pathname.match(/^\/api\/projects\/([^/]+)\/(prepare-export|finish-export|exports)(?:\/([^/]+)\/(.+))?$/);
      if(exporting){
        const [,id,action,exportId,path]=exporting;
        if(req.method==='POST'&&action==='prepare-export')return send(200,await service.preparePageExport(id,body));
        if(req.method==='POST'&&action==='finish-export')return send(200,await service.finishPageExport(id,body));
        if(req.method==='GET'&&action==='exports'&&exportId&&path){
          const decoded=decodeURI(path),file=await service.exportFile(id,exportId,decoded),name=decoded.split('/').at(-1);
          if(imageOnly)return send(200,file.bytes,file.type);
          const disposition=name===encodeURIComponent(name)?`inline; filename="${name}"`:`inline; filename*=UTF-8''${encodeURIComponent(name)}`;
          res.writeHead(200,{'Content-Type':file.type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Disposition':disposition});return res.end(file.bytes);
        }
      }
      const colors=url.pathname.match(/^\/api\/projects\/([^/]+)\/color-variants$/);
      if(colors&&req.method==='POST')return send(200,await deriveColorVariants(service,colors[1],body));
      const projectPurgePreview=url.pathname.match(/^\/api\/projects\/([^/]+)\/preview-project-purge$/);
      if(projectPurgePreview&&req.method==='POST')return send(200,await service.previewProjectPurge(projectPurgePreview[1],body));
      const match=url.pathname.match(/^\/api\/projects\/([^/]+)(?:\/(preview-resource-batch|delete-resource-batch|preview-resource-purge|purge-resource|purge-project|delete-project|restore-project|reference-presence|reference-usage|preview-version-sync|apply-version-sync|pages|delete-page|rename-page|resize-page|restore-page|place-version|place-imported-version|place-page-source|redesign-proposal|reconcile-redesign-source|approve-redesign|redesign-visual|redesign-plan|adopt-redesign|activate-redesign|restore-redesign-source|open|save|import|library|transform|assets|text|layers|undo|redo|references|plan|approve-plan|visual-input|approve-visual|visual-images|visual-original-images|prepare-visual-composition|finish-visual-composition|review-visual|select-visual|restore-visual-input|fork-visual-detail|instance-candidates|adopt-candidate|restore-version|revision-proposal|approve-revision|reuse-proposal|approve-reuse|review-reuse|generation-recovery|generation-candidate|recover-generation|continue-generation|saved-styles|saved-style-sources|saved-style-source-image|import-saved-style|save-style|saved-style-image|style-reference|style-versions|finalize-style|select-style|scene-visuals-proposal|approve-scene-visuals|advance-scene-visuals|scene-visuals-state|assembly-batches|assembly-state|assembly-plan|apply-assembly|review-assembly|advance-assembly)(?:\/([^/]+))?)?$/);
      if(match){ const [,id,action,assetId]=match;
        if(req.method==='POST'&&action==='preview-resource-batch')return send(200,await service.previewResourceBatch(id,body));
        if(req.method==='POST'&&action==='delete-resource-batch')return send(200,await service.deleteResourceBatch(id,body));
        if(req.method==='POST'&&action==='preview-resource-purge')return send(200,await service.previewResourcePurge(id,body));
        if(req.method==='POST'&&action==='purge-resource')return send(200,await service.purgeResource(id,body));
        if(req.method==='POST'&&action==='purge-project')return send(200,await service.purgeProject(id,body));
        if(req.method==='POST'&&action==='delete-project')return send(200,await service.changeProjectPresence(id,body,true));
        if(req.method==='POST'&&action==='restore-project')return send(200,await service.changeProjectPresence(id,body,false));
        if(req.method==='POST'&&action==='reference-presence')return send(200,await service.changeReferencePresence(id,body));
        if(req.method==='POST'&&action==='preview-version-sync')return send(200,await service.previewVersionSync(id,body));
        if(req.method==='POST'&&action==='apply-version-sync')return send(200,await service.applyVersionSync(id,body));
        if(req.method==='POST'&&action==='pages')return send(200,await service.createPage(id,body));
        if(req.method==='POST'&&action==='delete-page')return send(200,await service.deletePage(id,body));
        if(req.method==='POST'&&action==='rename-page')return send(200,await service.renamePage(id,body));
        if(req.method==='POST'&&action==='resize-page')return send(200,await service.resizePage(id,body));
        if(req.method==='POST'&&action==='restore-page')return send(200,await service.restorePage(id,body));
        if(req.method==='POST'&&action==='place-imported-version')return send(200,await service.placeImportedVersion(id,body));
        if(req.method==='POST'&&action==='place-version')return send(200,await service.placeVersion(id,body));
        if(req.method==='POST'&&action==='redesign-proposal')return send(200,await redesign.propose(id,body));
        if(req.method==='POST'&&action==='reconcile-redesign-source')return send(200,await (body.reviewOnly?redesign.reviewSource(id,body):redesign.reconcileSource(id,body)));
        if(req.method==='POST'&&action==='approve-redesign')return send(200,await redesign.approve(id,body));
        if(req.method==='POST'&&action==='redesign-visual')return send(200,await redesign.confirmVisual(id,body));
        if(req.method==='POST'&&action==='redesign-plan')return send(200,await redesign.confirmPlan(id,body));
        if(req.method==='POST'&&action==='adopt-redesign')return send(200,await redesign.adopt(id,body));
        if(req.method==='POST'&&action==='activate-redesign')return send(200,await redesign.activate(id,body));
        if(req.method==='POST'&&action==='restore-redesign-source')return send(200,await redesign.restoreSource(id,body));
        if(req.method==='GET'&&!action){
          const current=structuredClone(service.current(id));let savedRevision;
          try{savedRevision=JSON.parse(await readFile(join(service.directory(id),'project.json'),'utf8')).revision;}catch{}
          return send(200,{...current,editorDirty:savedRevision!==current.revision});
        }
        if(req.method==='POST'&&action==='scene-visuals-proposal')return send(200,await sceneVisuals.propose(id,body));
        if(req.method==='POST'&&action==='approve-scene-visuals')return send(200,await sceneVisuals.approve(id,body));
        if(req.method==='GET'&&action==='scene-visuals-state')return send(200,sceneVisuals.inspect(id,assetId));
        if(req.method==='POST'&&action==='advance-scene-visuals'){const p=service.current(id),proposal=p.sceneVisuals?.proposals.find(v=>v.id===body.proposalId);if(body.enabled!==false&&proposal?.members.some(m=>!m.submittedAt&&!p.componentGeneration?.tasks.some(t=>t.requestId===m.requestId)))await beforeDispatch(()=>prepareDispatch(id,'editing',proposal.pageId));componentBridge.setOrigin(`http://${host}`);return send(200,await advanceVisuals(id,body));}
        if(req.method==='GET'&&action==='generation-recovery')return send(200,await generation.recoverAll(id));
        if(req.method==='GET'&&action==='generation-candidate'&&assetId)return send(200,await generation.candidateImage(id,assetId,url.searchParams.get('background')),'image/png');
        if(req.method==='POST'&&action==='continue-generation'){
          assertRequestExecution(service,id,body.requestId);
          if(service.current(id).componentImageCoordination?.images.some(image=>image.owner&&image.members.some(m=>m.requestId===body.requestId)))return send(200,await taskContinuation.begin(id,{...body,stage:'component'},`http://${host}`));
          const recovery=await generation.recover(id,body);
          if(recovery.canContinue!==true)throw new ProjectError('当前原任务未通过原预算续作核对，请先核对原调用、证据与剩余额度',409);
          const record=await generation.coordinationRecord(id,body);
          if(!hostOperations&&record.targetThreadId!==componentThreadId)throw new ProjectError('原任务聊天与当前绑定聊天不符，请核对原聊天',409);
          componentBridge.setOrigin(`http://${host}`);
          const coordination=await componentBridge.continueCoordination(record.requestId,{record,evidence:body.evidence,mode:'production'});
          return send(200,{...recovery,...coordination,dispatchGranted:false});
        }
        if(req.method==='POST'&&action==='recover-generation'){
          assertRequestExecution(service,id,body.requestId);
          if(service.current(id).componentImageCoordination?.images.some(image=>image.owner&&image.members.some(m=>m.requestId===body.requestId)))return send(200,await taskContinuation.begin(id,{...body,stage:'component'},`http://${host}`));
          const recovery=await generation.recover(id,body);
          const record=await generation.coordinationRecord(id,body);
          if(!hostOperations&&record.targetThreadId!==componentThreadId)throw new ProjectError('原任务聊天与当前绑定聊天不符，请核对原聊天',409);
          componentBridge.setOrigin(`http://${host}`);
          const coordination=await componentBridge.continueCoordination(record.requestId,{record,evidence:body.evidence});
          return send(200,{...recovery,...coordination,dispatchGranted:false});
        }
        if(req.method==='GET'&&action==='saved-style-sources')return send(200,await service.savedStyleSources(id));
        if(req.method==='POST'&&action==='import-saved-style')return send(200,await service.importSavedStyle(id,body));
        if(req.method==='GET'&&action==='saved-style-source-image')return send(200,await service.savedStyleSourceImage(id,{styleId:assetId,sourceProjectId:url.searchParams.get('sourceProjectId'),referenceId:url.searchParams.get('referenceId')}),'image/png');
        if(req.method==='GET'&&action==='saved-styles'){service.current(id);releaseMutation=await beginMutation();return send(200,await service.globalStyles.list());}
        if(req.method==='POST'&&action==='save-style')return send(200,await service.saveGlobalStyle(id,body,styleNode));
        if(req.method==='GET'&&action==='saved-style-image'){
          service.current(id);
          const referenceId=url.searchParams.get('referenceId'),legacy=service.current(id).savedStyles?.styles.some(style=>style.id===assetId);
          return send(200,legacy?await service.savedStyleImage(id,{styleId:assetId,referenceId}):await service.globalStyles.image(assetId,referenceId),'image/png');
        }
        if(req.method==='GET'&&action==='style-reference')return send(200,await service.styleReference(id,{versionId:assetId,referenceId:url.searchParams.get('referenceId')}),'image/png');
        if(req.method==='GET'&&action==='style-versions')return send(200,await service.styleVersions(id,{pageId:url.searchParams.get('pageId')??undefined,batchId:url.searchParams.get('batchId')??undefined}));
        if(req.method==='POST'&&action==='finalize-style')return send(200,await service.finalizeStyle(id,body));
        if(req.method==='POST'&&action==='select-style')return send(200,await service.selectStyleVersion(id,body));
        if(req.method==='POST'&&action==='assembly-batches'){
          const expected=body.confirmation?.expectedBinding;
          if(expected===undefined)return send(200,await service.createAssemblyBatch(id,body));
          checkExpectedBinding(id,body.pageId,expected);
          if(body.confirmation.maxNewCalls!==0||!Array.isArray(body.members)||!body.members.length||body.members.some(m=>m?.kind!=='qualified-version'))throw new ProjectError('冻结双职责的装配批次仅能复用合格版本，新增图片调用为零',409);
          const frozen=body.confirmation.frozenLayout;
          if(!frozen||!Array.isArray(frozen.images)||!Array.isArray(frozen.texts)||[...frozen.images,...frozen.texts].some(item=>!item?.placement))throw new ProjectError('已有素材批次须保存原布局和文字样式',409);
          return send(200,await service.createAssemblyBatch(id,body));
        }
        if(req.method==='GET'&&action==='assembly-state')return send(200,service.assemblyState(id,assetId));
        if(req.method==='POST'&&action==='assembly-plan'){const plan=await service.planAssembly(id,body);if(body.autoApply===true)await continuous.assemble(id,body.batchId);return send(200,plan);}
        if(req.method==='POST'&&action==='apply-assembly')return send(200,await service.applyAssembly(id,body));
        if(req.method==='POST'&&action==='review-assembly')return send(200,await service.reviewAssembly(id,body));
        if(req.method==='POST'&&action==='advance-assembly'){
          const batch=service.current(id).sceneAssembly?.batches.find(b=>b.id===body.batchId);
          if(body.onlyIfUnstarted===true||body.onlyIfReviewUnstarted===true){
            if(!batch?.confirmation?.existingAssets||body.enabled!==undefined||body.automatic!==undefined)throw new ProjectError('只可继续同一已有素材批次的原装配与整屏审核',409);
            const state=service.assemblyState(id,batch.id);
            if(batch.enabled===false||body.onlyIfUnstarted===true&&batch.closeout?.requests?.length||body.onlyIfReviewUnstarted===true&&!state.closeout.reviewReady)return send(200,state);
          }
          await beforeDispatch(()=>prepareBatch(id,batch,body));componentBridge.setOrigin(`http://${host}`);return send(200,await advance(id,body,{canRearm:true}));
        }
        if(req.method==='GET'&&action==='instance-candidates')return send(200,service.instanceCandidates(id,{pageId:url.searchParams.get('pageId'),instanceId:url.searchParams.get('instanceId')}));
        if(req.method==='POST'&&action==='adopt-candidate')return send(200,await service.adoptCandidate(id,body));
        if(req.method==='POST'&&action==='restore-version')return send(200,await service.restoreVersion(id,body));
        if(req.method==='POST'&&action==='revision-proposal')return send(200,await generation.proposeRevision(id,body));
        if(req.method==='POST'&&action==='approve-revision')return send(200,await generation.approveRevision(id,body));
        if(req.method==='POST'&&action==='reuse-proposal')return send(200,await generation.proposeReuse(id,body));
        if(req.method==='POST'&&action==='approve-reuse')return send(200,await generation.approveReuse(id,body));
        if(req.method==='POST'&&action==='review-reuse')return send(200,await generation.reviewReuse(id,body));
        if(req.method==='POST'&&action==='open'){
          const result=await service.candidateOperation(id,()=>service.open(id,{onlyIfClosed:body.onlyIfClosed===true}));
          wakeBatchVisuals(id,{restore:true});return send(200,result);
        }
        if(req.method==='POST'&&action==='save')return send(200,await service.saveEditorProject(id,body.expectedRevision));
        if(req.method==='POST'&&action==='visual-input')return send(200,await visual.saveInput(id,body));
        if(req.method==='POST'&&action==='approve-visual')return send(200,await visual.approve(id,body));
        if(req.method==='POST'&&action==='restore-visual-input')return send(200,await visual.restoreInput(id,body));
        if(req.method==='POST'&&action==='fork-visual-detail')return send(200,await visual.forkDetail(id,body));
        if(req.method==='POST'&&action==='prepare-visual-composition')return send(200,await visual.composition(id,body));
        if(req.method==='POST'&&action==='finish-visual-composition')return send(200,await visual.finishComposition(id,body));
        if(req.method==='GET'&&action==='visual-original-images'&&assetId)return send(200,await visual.image(id,assetId,{original:true}),'image/png');
        if(req.method==='POST'&&action==='review-visual')return send(200,await visual.review(id,body));
        if(req.method==='POST'&&action==='select-visual')return send(200,await visual.select(id,body));
        if(req.method==='GET'&&action==='visual-images'&&assetId)return send(200,await visual.image(id,assetId),'image/png');
        if(req.method==='POST'&&action==='reference-usage')return send(200,await saveReferenceUsage(service,planning,id,body));
        if(req.method==='POST'&&action==='references')return send(200,body.canvasAction===undefined?await planning.upload(id,body):await uploadPageSourceLayer(service,planning,id,body));
        if(req.method==='POST'&&action==='plan'){
         const project=service.current(id),dialogueList=project.referencePlanning?.versions.some(d=>d.digest===body.baseDigest&&d.basis.kind==='image-component-analysis');
         return send(200,!dialogueList&&project.stylePages?.creations.some(c=>c.pageId===body.pageId)?(await stylePages.revisePlan(id,body)).project:await planning.revise(id,body));
        }
        if(req.method==='POST'&&action==='approve-plan')return send(200,await planning.approve(id,body));
        if(req.method==='GET'&&action==='references'&&assetId){
          const project=service.current(id);
          const ref=project.artDelivery?.referenceId===assetId&&project.referencePlanning?.references.find(item=>item.id===assetId);
          return send(200,await planning.image(id,assetId),['image/jpeg','image/webp'].includes(ref?.mime)?ref.mime:'image/png');
        }
        if(req.method==='POST'&&action==='place-page-source')return send(200,await placePageSource(service,planning,id,body));
        if(req.method==='POST'&&action==='import')return send(200,await service.importPng(id,{name:body.name,bytes:Buffer.from(body.png||'','base64'),artworkText:body.artworkText,pageId:body.pageId}));
        if(req.method==='POST'&&['text','transform'].includes(action)&&body.expectedRevision!==undefined)
          service.checkEditorRevision(id,body.expectedRevision);
        if(req.method==='POST'&&action==='text'){const {pageId,expectedRevision,...changes}=body;return send(200,assetId ? await service.updateText(id,assetId,changes,pageId) : await service.addText(id,body));}
        if(req.method==='POST'&&action==='transform')return send(200,await service.transform(id,body.instanceId,body.changes,body.pageId));
        if(req.method==='POST'&&action==='layers')return send(200,await service.layers(id,body));
        if(req.method==='POST'&&action==='library'&&body.action==='rename')return send(200,await service.renameComponent(id,body));
        if(req.method==='POST'&&action==='library')return send(200,await service.library(id,body));
        if(req.method==='POST'&&action==='undo')return send(200,await service.undo(id,body));
        if(req.method==='POST'&&action==='redo')return send(200,await service.redo(id,body));
        if(req.method==='GET'&&action==='assets'&&assetId)return send(200,await service.asset(id,assetId),'image/png');
      }
      send(404,{error:'未找到此页面或工程入口'});
    }catch(error){send(error.status||500,{error:error instanceof ProjectError?error.message:(error.code==='ENOENT'?'未找到工程文件，请检查工程目录':'工程操作失败，请检查工程文件或本地目录权限'),...(error instanceof ProjectError&&error.errorCode?{errorCode:error.errorCode}:{}),...((error.partialSubmission||error.notDispatched)&&draftContext.getStore()?{dispatchStatus:error.partialSubmission?'partially-dispatched':'not-dispatched'}:{}),...(error.conversationWait?{conversationWait:error.conversationWait}:{}),...(error.preflight?{preflight:error.preflight}:{}),...(error.draftChanges?{draftChanges:error.draftChanges}:{}),...(error.batchExportPages?{batchExportPages:error.batchExportPages}:{})});}
    finally{releaseMutation?.();endRequest?.();}
  });
  server.checkUpdate=async()=>{
    const status=await componentRuntime.settingsStatus();
    if(!status.ready||status.workflows.some(item=>!item.ready))throw new Error('新版依赖或工作流未就绪。');
  };
  server.on('close',()=>service.globalStyles.clearUploads());
  server.on('close',()=>{visualRepairsClosed=true;projectDialogue.close();bridge.dispose();planningBridge.dispose();suiteBridge.dispose();componentBridge.dispose();visualBridge.dispose();batchStyleBridge.dispose();archivedReviewBridge.dispose();});
  server.on('close',()=>{preparationClosed=true;for(const timers of [preparationTimers,batchVisualPollTimers]){for(const timer of timers.values())clearTimeout(timer);timers.clear();}});
  if(!dataLocation?.sessionBlocked)installComponentAutoSync({server,service,canvasComponentProduction,workbenchComponentAssets,batchWorkbench,beginMutation});
  return server;
}
