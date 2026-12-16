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
const target=object({...targetFields,baseObservationVersion:{type:'integer',minimum:0}},Object.keys(targetFields));
const referenceBBox={type:'array',minItems:4,maxItems:4,items:{type:'integer'},description:'实际观察框的原图像素坐标 [左,上,右,下]，右下边界可等于原图尺寸'};
const textObservation={content:nullable({type:'string'}),purpose:{type:'string'},referenceBBox,evidence:{type:'string'}};
const z={type:'integer',minimum:-10000,maximum:10000,description:'已实际核对的图层顺序，数字小的在底层'};
const color={type:'string',pattern:'^#[0-9a-fA-F]{6}$'};
const offset={type:'number',minimum:-100,maximum:100};
const style=object({stroke:nullable(object({width:{type:'number',minimum:0,maximum:20},color})),
 shadow:nullable(object({offsetX:offset,offsetY:offset,blur:{type:'number',minimum:0,maximum:100},color})),appearance:{type:'string',maxLength:300},fontFamily:{type:'string',maxLength:200},
 fontSize:{type:'number',minimum:1,maximum:1000},color:{type:'string',pattern:'^#[0-9a-fA-F]{6}$'},
 textAlign:{type:'string',enum:['left','center','right']},fontWeight:{type:'integer',minimum:100,maximum:900}},[]);

export const componentObservationTool={
 name:'layerscene_component_observation',
 description:'prepare 从当前画布定位并冻结所选图片版本、清单修订及组件。原 skill 完成分析和权威清单校验后，publish 把原文件与实际观察登记到发起的界面。共用底座、加号和角标用 repeatBoxes 记录其余实际位置。进度槽与填充分开，五列清单中明确填充按 100% 满条制作，fillBounds 记完整内槽，referenceBBox 记实际可见段。普通文字填写 style 的 color、stroke、shadow。只交付文件时用 preview 临时查看源图、实际观察和原清单。',
 inputSchema:object({
  action:{type:'string',enum:['prepare','publish','preview']},
  canvasUrl:{type:'string',description:'当前右侧画布的完整地址，点选组件后可从组件观察面板复制定位'},
  sourceVersionId:{...id,description:'仅在用户明确指定图版时传入；默认使用画布选择'},
  target:{...target,description:'原样传入 prepare 返回的冻结目标'},
  filePath:{...path,description:'preview 用的实际源图文件路径'},
  sourceSha256:{...sha256,description:'preview 用的实际源图原字节 SHA-256'},
  listPath:{...path,description:'原 skill 已保存并校验的同级五列权威清单路径'},
  listSha256:{...sha256,description:'五列权威清单原字节 SHA-256'},
  backupPath:{...path,description:'原 skill 修订权威清单后保存的旧修订原字节备份路径'},
  observations:{type:'array',items:object({componentId,
   referenceBBox,repeatBoxes:{type:'array',items:referenceBBox,maxItems:100,description:'共用素材的其他实际出现位置，不重复主框'},
   fillBounds:{...referenceBBox,description:'填充层 100% 满条的原图范围，主框为实际显示部分，清单描述须要求制作满条'},
   includes:{type:'string'},excludes:{type:'string'},evidence:{type:'string',description:'实际查看原图得到的可核对观察依据'},
   observationMethod:{type:'string',const:'actual-image-review'},status:{type:'string',const:'observed'},z,
  },['componentId','referenceBBox','includes','excludes','evidence','observationMethod','status']),description:'仅提交已核对位置的实际观察，尚无证据的清单成员不填观察'},
  ordinaryTexts:{type:'array',items:object({...textObservation,classification:{type:'string',enum:['fixed','variable','uncertain']},z,style:nullable(style)},['content','classification'])},
  artworkTexts:{type:'array',items:object({...textObservation,componentId},['content','componentId'])}
 },['action']),
 annotations:{readOnlyHint:false,destructiveHint:false}
};

export async function useComponentObservation(origin,args,api){
 const {action,canvasUrl,sourceVersionId,...body}=args;
 const content=['listPath','listSha256','observations','ordinaryTexts','artworkTexts'];
 const allowed={prepare:[],publish:['target','backupPath',...content],preview:['filePath','sourceSha256',...content]};
 if(!Object.hasOwn(allowed,action)||Object.keys(body).some(key=>!allowed[action].includes(key))||
  sourceVersionId!==undefined&&(action!=='prepare'||typeof sourceVersionId!=='string'||!new RegExp(uuid).test(sourceVersionId)))
  throw new Error('请提供明确的组件观察操作及其对应的输入。');
 const canvas=canvasUrl===undefined&&action!=='prepare'?null:canvasTarget(origin,canvasUrl);
 const {url=new URL(origin),projectId,pageId}=canvas??{};
 const endpoint='/api/canvas/component-observation',signal=AbortSignal.timeout(45000);
 if(action==='prepare'){
  if(!projectId||!pageId||url.searchParams.has('canvasPreview'))throw new Error('请打开要分析的工程界面，或退出临时预览后再定位组件。');
  const source=url.searchParams.get('componentSource'),usesSelection=!sourceVersionId||sourceVersionId===source;
  await ensureCanvasEditor(origin);
  return api(endpoint+'/prepare',{projectId,pageId,sourceVersionId:sourceVersionId??source,
   componentRevision:usesSelection?url.searchParams.get('componentRevision'):null,componentId:usesSelection?url.searchParams.get('componentId'):null},{},signal);
 }
 if(action==='publish'){
  if(!body.target||canvas&&(projectId!==body.target.projectId||pageId!==body.target.pageId))
   throw new Error('请使用发起分析时冻结的工程、界面和图片版本。');
  await ensureCanvasEditor(origin);
  const result=await api(endpoint+'/publish',body,{},signal);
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
