import { ProjectError } from './project-service.js';
import { visualPageState } from './page-state.js';

export function freezePixelRectangle(region, source) {
 if(!region||!['x','y','width','height'].every(key=>Number.isInteger(region[key])))
  throw new ProjectError('圈选区域须位于原图范围内，使用原图像素的有效整数坐标');
 const {x,y,width,height}=region;
 if(x<0||y<0||width<1||height<1||x+width>source.width||y+height>source.height)
  throw new ProjectError('圈选区域须位于原图范围内，使用原图像素的有效整数坐标');
 return {x,y,width,height};
}

export function freezeDetailTarget(value, source) {
 if(!value||!['description','region'].includes(value.kind))throw new ProjectError('请选择文字描述或图片圈选作为细节目标');
 if(typeof value.description!=='string'||!value.description.trim()||value.description.length>4000)throw new ProjectError('请填写4000字以内的细节目标与修改意见');
 if(!source)throw new ProjectError('细节修改需要原界面截图或本界面的视觉稿版本');
 const target={kind:value.kind,description:value.description.trim(),source:structuredClone(source),preserveOutside:{content:true,layout:true,style:true}};
 if(value.kind==='region')target.region=freezePixelRectangle(value.region,source);
 return target;
}

export function detailTargetPrompt(target) {
 if(!target)return [];
 return [`局部细节修改：${target.description}。`,
  '以选定的局部源图为准。',
  target.kind==='region'?`图片圈选区域（原图像素）：x=${target.region.x}，y=${target.region.y}，width=${target.region.width}，height=${target.region.height}；修改限定在该区域内。`:'根据文字精确定位指定细节，仅对明确描述的目标作出修改。',
  '区域外必须保留原图的全部功能内容、普通文字与数值、布局、位置比例及风格（配色、造型、材质和效果）。输出保留完整界面，禁止因局部修改重排或重绘外围内容。'];
}

export function layerDetailTarget(project,page,instance,targetVersion,description) {
 return {kind:'layer',description,projectId:project.id,pageId:page.id,interfaceVersionId:visualPageState(project,page.id).selection?.candidateId??page.id,instanceId:instance.id,targetVersion,
  sourceVersionId:instance.versionId??null,bounds:{x:instance.x,y:instance.y,width:instance.width,height:instance.height,rotation:instance.rotation??0},
  targetSnapshot:structuredClone(instance),preserveOutside:{content:true,layout:true,style:true},instanceScope:'selected-instance'};
}
