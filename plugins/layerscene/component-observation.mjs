import {randomUUID} from 'node:crypto';
import {canvasTarget} from './canvas-sources.mjs';
import {ensureCanvasEditor} from './editor-launch.mjs';

const uuid='^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$';
const sha256={type:'string',pattern:'^[a-f0-9]{64}$'};
const id={type:'string',pattern:uuid};
const componentId={type:'string',pattern:'^C[0-9]{2,3}$'};
const nullable=schema=>({anyOf:[schema,{type:'null'}]});
const path={type:'string',description:'本机文件的完整绝对路径'};
const object=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
const targetFields={projectId:id,pageId:id,sourceVersionId:id,sourceSha256:sha256,filePath:path,
 baseRevisionId:nullable(id),baseListSha256:nullable(sha256),componentId:nullable(componentId)};
const layer={type:'string',maxLength:100};
const analysisTarget=object({layer,exclude:{type:'array',items:layer,maxItems:200}});
const target=object({...targetFields,batchId:id,analysisTarget,requestId:sha256,workflowVersion:{type:'string'},workflowFingerprint:sha256,baseObservationVersion:{type:'integer',minimum:0}},Object.keys(targetFields));
const referenceBBox={type:'array',minItems:4,maxItems:4,items:{type:'integer'},description:'实际观察框的原图像素坐标 [左,上,右,下]，右下边界可等于原图尺寸'};
const detail={type:'string',minLength:1,maxLength:1000};
const appearance=object({structure:detail,color:detail,material:detail,direction:detail,effects:detail,bounds:detail});
const progress=object({visibleBBox:nullable(referenceBBox),value:{type:'number',minimum:0,maximum:1},
 direction:{type:'string',enum:['left-to-right','right-to-left','top-to-bottom','bottom-to-top']}});
const textObservation={content:nullable({type:'string'}),purpose:{type:'string'},referenceBBox,evidence:{type:'string'}};
const z={type:'integer',minimum:-10000,maximum:10000,description:'已实际核对的图层顺序，数字小的在底层'};
const identifier={type:'string',minLength:1,maxLength:128};
const state={placementId:identifier,controlId:identifier,presentation:object({grayscale:{type:'number',minimum:0,maximum:1}}),
 interactable:nullable({type:'boolean'}),condition:detail,actionHint:detail,restoreWhen:detail};
const ratio={type:'number',minimum:0,maximum:1};
const instanceDetails={type:'array',maxItems:101,items:object({z,occlusion:ratio,completeness:ratio,owner:detail,ownerInstance:{type:'integer',minimum:0},progress,...state},[])};
const color={type:'string',pattern:'^#[0-9a-fA-F]{6}$'};
const axis={type:'integer',minimum:0},size={type:'integer',minimum:1};
const palette=object({group:identifier,difference:{type:'string',const:'color'},target:color,evidence:detail,
 protect:{type:'array',maxItems:100,items:object({x:axis,y:axis,width:size,height:size})},
 structureChanged:{type:'boolean'},materialChanged:{type:'boolean'}},['group','difference','target','evidence']);
const offset={type:'number',minimum:-100,maximum:100};
const style=object({stroke:nullable(object({width:{type:'number',minimum:0,maximum:20},color})),
 shadow:nullable(object({offsetX:offset,offsetY:offset,blur:{type:'number',minimum:0,maximum:100},color})),appearance:{type:'string',maxLength:300},fontFamily:{type:'string',maxLength:200},
 fontSize:{type:'number',minimum:1,maximum:1000},color:{type:'string',pattern:'^#[0-9a-fA-F]{6}$'},
 textAlign:{type:'string',enum:['left','center','right']},fontWeight:{type:'integer',minimum:100,maximum:900}},[]);

export const componentObservationTool={
 name:'layerscene_component_observation',
 description:'prepare 取得原图、清单、冻结目标与已验证组件规则。仅按 workflowSource 指向的 workflowRoot 下的 workflow.stage 核对实际图像，禁止读取个人 Skill。publish 传回原 target 和逐件观察，appearance 记录外观，overlays 列独立覆盖物英文名，question 记疑问，repeatBoxes 列其余位置，instanceDetails 从主框起逐个记录。同用途同造型同材质仅换色时，每种配色一行，palette 用相同 group、difference=color、目标中间色 target、同款依据 evidence 与可选母版像素保护区 protect。实例遮挡率 occlusion 与轮廓完整度 completeness 取 0 到 1。正常与纯置灰共用一行，正常框优先，observations 和 seriesObservations 的 instanceDetails[] 支持 placementId、z、owner、ownerInstance、progress、presentation.grayscale、controlId、interactable、condition、actionHint、restoreWhen。ordinaryTexts 支持同样的状态字段。交互未知用 interactable:null。缺字段时暂停相关写回并重开聊天。填充 referenceBBox 为满条内沿，fill 描述补全依据，progress 记录实际亮段、方向和比例。普通文字记录 style 和 z。preview 临时查看文件。probe 仅回显合成样本的逐实例、配色与文字状态，每类至多两项，用于重开聊天后核对字段，禁止传画布或文件目标。',
 inputSchema:object({
  action:{type:'string',enum:['prepare','publish','preview','probe']},
  canvasUrl:{type:'string',description:'当前右侧画布的完整地址，点选组件后可从组件观察面板复制定位'},
  sourceVersionId:{...id,description:'仅在用户明确指定图版时传入；默认使用画布选择'},
  analysisTarget,
  target:{...target,description:'原样传入 prepare 返回的冻结目标'},
  filePath:{...path,description:'preview 用的实际源图文件路径'},
  sourceSha256:{...sha256,description:'preview 用的实际源图原字节 SHA-256'},
  listPath:{...path,description:'原 skill 已保存并校验的同级五列权威清单路径'},
  listSha256:{...sha256,description:'五列权威清单原字节 SHA-256'},
  backupPath:{...path,description:'原 skill 修订权威清单后保存的旧修订原字节备份路径'},
  seriesObservations:{type:'array',maxItems:400,description:'同名系列逐图核对。新增和状态变化项用本图英文名，共用项用前图英文名并填写本图 referenceBBox、repeatBoxes 和 evidence。subject 写主体造型和用途，固定画面文字单列，状态与装饰据实填写。',items:object({
   englishName:detail,subject:detail,color:detail,material:detail,fixedText:detail,decoration:detail,state:detail,
   referenceBBox,repeatBoxes:{type:'array',maxItems:100,items:referenceBBox},z,instanceDetails,evidence:detail,question:detail,layer
  },['englishName','subject','color','material','fixedText','decoration','state'])},
  observations:{type:'array',items:object({componentId,layer,
   referenceBBox,repeatBoxes:{type:'array',items:referenceBBox,maxItems:100,description:'共用素材的其他实际出现位置，不重复主框'},
   appearance,palette,question:detail,overlays:{type:'array',maxItems:200,items:detail},
   instanceDetails,
   fill:object({track:detail,ends:detail,texture:detail,basis:detail},['track']),progress,
   fillBounds:{...referenceBBox,description:'早期观察中记录的满条范围'},
   includes:{type:'string'},excludes:{type:'string'},evidence:{type:'string',description:'实际查看原图得到的可核对观察依据'},
   observationMethod:{type:'string',const:'actual-image-review'},status:{type:'string',const:'observed'},z,
  },['componentId','referenceBBox','includes','excludes','evidence','observationMethod','status']),description:'逐项提交原图观察。限定层或选中单件时只提交指定范围，证据不足在 question 说明。'},
  ordinaryTexts:{type:'array',items:object({...textObservation,...state,layer,classification:{type:'string',enum:['fixed','variable','uncertain']},z,style:nullable(style)},['content','classification'])},
  artworkTexts:{type:'array',items:object({...textObservation,componentId},['content','componentId'])}
 },['action']),
 annotations:{readOnlyHint:false,destructiveHint:false}
};

export async function useComponentObservation(origin,args,api){
 const {action,canvasUrl,sourceVersionId,...body}=args;
 const content=['listPath','listSha256','observations','ordinaryTexts','artworkTexts'];
 const allowed={probe:['observations','seriesObservations','ordinaryTexts'],prepare:['analysisTarget'],publish:['target','backupPath','seriesObservations',...content],preview:['filePath','sourceSha256',...content]};
 if(!Object.hasOwn(allowed,action)||Object.keys(body).some(key=>!allowed[action].includes(key))||
  sourceVersionId!==undefined&&(action!=='prepare'||typeof sourceVersionId!=='string'||!new RegExp(uuid).test(sourceVersionId)))
  throw new Error('请提供明确的组件观察操作及其对应的输入。');
 if(action==='probe'){
  if(canvasUrl!==undefined||!Object.keys(body).length)throw new Error('请仅传入合成观察样本。');
  return Object.fromEntries(Object.entries(body).map(([key,values])=>{
   if(!Array.isArray(values)||!values.length||values.length>2)throw new Error('每类请传入一到两条合成观察样本。');
   return [key,values.map(value=>{
    const text=key==='ordinaryTexts',details=text?[value]:value?.instanceDetails;
    if(!Array.isArray(details)||!details.length)throw new Error('未收到 instanceDetails，请重开聊天核对。');
    for(const item of details){
     const gray=item?.presentation?.grayscale;
     if(typeof gray!=='number'||gray<0||gray>1)throw new Error('请核对 presentation.grayscale，重开聊天后重试。');
    }
    if(key==='observations'&&value.palette!==undefined&&!new RegExp(color.pattern).test(value.palette?.target))
     throw new Error('请核对 palette.target 的 #RRGGBB 色值，重开聊天后重试。');
    if(text)return Object.fromEntries(Object.keys(state).filter(k=>Object.hasOwn(value,k)).map(k=>[k,value[k]]));
    return {instanceDetails:details,...(key==='observations'?{palette:value.palette}:{})};
   })];
  }));
 }
 const canvas=canvasUrl===undefined&&action!=='prepare'?null:canvasTarget(origin,canvasUrl);
 const {url=new URL(origin),projectId,pageId}=canvas??{};
 const endpoint='/api/canvas/component-observation',signal=AbortSignal.timeout(45000);
 if(action==='prepare'){
  if(!projectId||!pageId||url.searchParams.has('canvasPreview'))throw new Error('请打开要分析的工程界面，或退出临时预览后再定位组件。');
  const source=url.searchParams.get('componentSource'),usesSelection=!sourceVersionId||sourceVersionId===source;
  await ensureCanvasEditor(origin);
  return api(endpoint+'/prepare',{chatAnalysis:true,analysisTarget:body.analysisTarget,projectId,pageId,sourceVersionId:sourceVersionId??source,
   componentRevision:usesSelection?url.searchParams.get('componentRevision'):null,componentId:usesSelection?url.searchParams.get('componentId'):null},{},signal);
 }
 if(action==='publish'){
  if(!body.target?.requestId||!body.target.workflowVersion||!body.target.workflowFingerprint)
   throw new Error('请通过 prepare 重新核对原请求、冻结目标和随附工作流版本。');
  if(canvas&&(projectId!==body.target.projectId||pageId!==body.target.pageId))
   throw new Error('请使用发起分析时冻结的工程、界面和图片版本。');
  await ensureCanvasEditor(origin);
  const result=await api(endpoint+'/publish',{...body,chatAnalysis:true},{},signal);
  if(!canvas)return result;
  url.searchParams.delete('canvasPreview');
  url.searchParams.delete('canvasBatch');
  url.searchParams.set('componentSource',result.sourceVersionId);
  url.searchParams.set('componentRevision',result.revisionId);
  url.searchParams.delete('componentId');
  return {...result,url:url.href};
 }
 await ensureCanvasEditor(origin);
 const result=await api(endpoint+'/preview',body,{},signal);
 if(!canvas)url.searchParams.set('canvas',randomUUID());
 url.searchParams.delete('canvasBatch');
 url.searchParams.set('canvasPreview',result.previewId);
 return {...result,url:url.href};
}
