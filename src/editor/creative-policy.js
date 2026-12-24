import {installationRoot} from './installation.js';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {digest} from './reference-planning.js';
import {samplePng} from './png.js';
import {readStyleImage} from './saved-styles.js';
import {currentImageAdoption} from './page-state.js';

export const defaults={layout:'reflow',language:'zh-CN',glossary:'Loading...=加载中…\nVIP=贵宾\nLv.=等级\nEXP=经验',
 art:'按目标游戏题材重设计角色、场景、道具、图标、文字、按钮、面板和特效。保留业务职责、功能和状态，替换原 IP 造型与标志。',qualityLimit:3,repeatLimit:2};
export const legacyBinding={version:'project-restyle-v1',sha256:'8c91514100d65e271b06f3e21355de809541f3fc48f2711e93ad566ae4859949'};
export const designBinding={version:'project-restyle-v9',sha256:'5b4c435a5797e30b16004969c620b4cd16e74aacd486092ab818516cd861c6d1'};
const eighthBinding={version:'project-restyle-v8',sha256:'010ca333bc2d38d0da765505387102216e1e1f4d5f6cb5410a91bca795a25c3c'};
const seventhBinding={version:'project-restyle-v7',sha256:'bf348c6b6c3038fe49b9ce89a53e9955d81b944fdd42b17f5a44e2a7660e0454'};
const sixthBinding={version:'project-restyle-v6',sha256:'d470435cc6e350694ea74756f956b0096f8981b6c975b8bc979cda63fbbfedb7'};
export const gradedContinuationBinding={version:'project-restyle-v5',sha256:'f88c497638081427b5b2807deefa2327022c7fd09d865dde01cba43ec63dbbef'};
const fourthBinding={version:'project-restyle-v4',sha256:'c48b7441bc8bd8f34c392aa188071cea5e7c3392cba6f4f6df76f6e32ea2de66'};
const thirdBinding={version:'project-restyle-v3',sha256:'7fca8d0a79230b9d728cd44a8f01bfa650c8821219484480a1f783df19ac17dd'};
const secondBinding={version:'project-restyle-v2',sha256:'ab405c32565900678ff83528e5b7966b69e2820c26fc195fc57491cc173ef868'};
export const currentArt=art=>art==='角色、场景、图标、文字、按钮、面板和特效按目标风格完整重设计，保留身份与功能。'?defaults.art:art;

export function themeDesign(service,input,step,edge,rules,baseTheme){
 const theme=input.theme??step.theme;
 const text=value=>typeof value==='string'&&value.trim().length>=2&&value.length<=400;
 if(!theme||!['role','scene','props'].every(k=>text(theme[k]))||!Array.isArray(theme.retire)||
    theme.retire.length>24||!theme.retire.every(x=>text(x)&&x.length<=50))
  throw service.editError('请先核对目标题材，填写角色职责、场景、道具及需替换的原题材标志。',409);
 const delta=input.delta??step.delta,preserve=input.preserve??step.preserve;
 if(edge&&(!text(delta)||!text(preserve)||delta===preserve))
  throw service.editError('请对照合格底图，分别说明实际状态差异和需继承的区域。',409);
 const {role,scene,props}=theme;
 const list=s=>(s??'').split(/[、,，\n]/).map(x=>x.trim()).filter(Boolean);
 const locked=list(rules.direction?.exceptions);
 const retire=[...new Set([...(baseTheme?.retire??[]),...theme.retire,...list(rules.direction?.forbidden)].map(t=>t.trim()).filter(t=>!locked.includes(t)))];
 if(retire.length>48)throw service.editError('请精简原题材替换清单。',400);
 const positive=[role,scene,props,step.designNote,step.supplementPlan,rules.art,edge?.delta,delta,preserve].join('\n');
 if(retire.some(term=>positive.toLowerCase().includes(term.trim().toLowerCase())))
  throw service.editError('设计说明仍要求绘制已列为替换的原题材标志，请改用目标题材的正向描述。',409);
 step.theme={role,scene,props,retire};
 if(edge)Object.assign(step,{delta,preserve});
 return [edge?'仅对变化部分应用以下题材要求，未变部分直接继承。':'按目标题材设计当前层，保留业务功能和状态。',
  '角色职责与造型：'+role,'场景：'+scene,'道具与图标：'+props,
  retire.length?'排除原题材标志：'+retire.join('、'):'',
  edge?'本次实际变化：'+delta+'。保持不变：'+preserve:''].filter(Boolean).join('\n');
}
export async function designGuide(service,binding=legacyBinding){
 const known=binding.version===legacyBinding.version?legacyBinding:binding.version===secondBinding.version?secondBinding:binding.version===thirdBinding.version?thirdBinding:binding.version===fourthBinding.version?fourthBinding:binding.version===gradedContinuationBinding.version?gradedContinuationBinding:binding.version===sixthBinding.version?sixthBinding:binding.version===seventhBinding.version?seventhBinding:binding.version===eighthBinding.version?eighthBinding:designBinding;
 const path=fileURLToPath(new URL('resources/style-workflow/'+known.version+'/SKILL.md',installationRoot));
 if(binding.version!==known.version||binding.sha256!==known.sha256||
    digest((await readFile(path,'utf8')).replaceAll('\r\n','\n'))!==binding.sha256)
  throw service.editError('工程换风格设计规则版本不符，请恢复原内置规则。',409);
 return {...binding,path};
}
export function directionSuggestion(style,profile){
 const rules=style?.rules??{};
 return {world:[style?.name||'工程参考',rules.palette,profile?.palette?.slice(0,3).join(' ')].filter(Boolean).join(' · ').slice(0,600),
  roles:('原创职业与轮廓，保留人物业务职责。'+(rules.shape??'')).slice(0,600),
  scene:('按参考的光线与环境重构场景。'+(rules.effects??'')).slice(0,600),
  props:('统一道具和资源图标。'+(rules.material??'')).slice(0,600),
  source:'替换原题材人物、服饰、阵营与场景标志',protect:'保留功能、状态、数值、文字与操作路径',forbidden:'',exceptions:''};
}
export function projectRules(service,project){
 const settings=project.projectStyles??{};
 const rules=rulesFor(service,{firstReview:'batch',direction:directionSuggestion(settings.default,settings.profile),...settings.production});
 rules.art=currentArt(rules.art);
 return rules;
}
export function rulesFor(service,input={}){
 const {layout,language,glossary,art,qualityLimit,repeatLimit}={...defaults,...input};
 if(!['reflow','in_place'].includes(layout)||!['zh-CN','original'].includes(language)||
   ![qualityLimit,repeatLimit].every(n=>Number.isInteger(n)&&n>=1&&n<=20)||
   ![art,glossary].every(t=>typeof t==='string'&&t.length<=1500)||
   glossary.split(/\r?\n/).some(line=>line.trim()&&!/^[^=\n]+=[^=\n]+$/.test(line.trim())))
  throw service.editError('请核对制作规则，阈值为 1 到 20，词表每行填写原文=译文。',400);
 const {direction,firstReview='auto'}=input;
 if(!['manual','auto','batch'].includes(firstReview)||direction&&Object.keys(directionSuggestion()).some(k=>typeof direction[k]!=='string'||direction[k].length>600))
  throw service.editError('请核对首图审核方式及题材各项内容，每项最多 600 字。',400);
 return {layout,language,glossary,art,qualityLimit,repeatLimit,firstReview,...(direction?{direction}: {})};
}
export async function styleProfile(service,project,style){
 if(!style)return null;
 const ref=style.references.find(r=>r.id===style.previewReferenceId);
 const pixels=samplePng(await readStyleImage(service,project.id,ref),80,60);
 const counts=new Map();
 for(let i=0;i<pixels.length;i+=4){
  if(pixels[i+3]<128)continue;
  const key=(pixels[i]>>5)*64+(pixels[i+1]>>5)*8+(pixels[i+2]>>5);
  const bin=counts.get(key)??[0,0,0,0];
  for(let c=0;c<3;c++)bin[c]+=pixels[i+c];
  bin[3]++;counts.set(key,bin);
 }
 const bins=[...counts.values()].sort((a,b)=>b[3]-a[3]).map(bin=>({
  rgb:bin.slice(0,3).map(n=>Math.round(n/bin[3])),count:bin[3]}));
 const hex=bin=>bin&&'#'+bin.rgb.map(n=>n.toString(16).padStart(2,'0')).join('');
 const primary=bins[0],secondary=bins.find(b=>b.rgb.some((n,i)=>Math.abs(n-primary.rgb[i])>=75))??bins[1];
 // 在有一定面积的颜色中找高饱和强调色，避免背景的多个近似色占满样本。
 const chroma=b=>Math.max(...b.rgb)-Math.min(...b.rgb);
 const accent=bins.filter(b=>b.count>=8&&b!==primary&&b!==secondary).sort((a,b)=>chroma(b)-chroma(a))[0];
 const colors={primary:hex(primary),secondary:hex(secondary),accent:hex(accent)};
 const palette=[...new Set([primary,secondary,accent,...bins].filter(Boolean).map(hex))].slice(0,8);
 const profile={styleDigest:style.digest,palette,colors,rules:style.rules,shared:style.shared,components:[],texts:[]};
 const page=project.pages.find(p=>p.id===style.baselineId),layer=page&&currentImageAdoption(page,true);
 if(!layer)return profile;
 const target={projectId:project.id,pageId:page.id,nodeId:layer.nodeId,versionId:layer.versionId};
 const snap=await service.layeredImageVersions.layers(target,{design:true}).catch(()=>null);
 if(!snap)return {...profile,warning:'基准分层稿暂不可读取，已保留主图色板。'};
 profile.basis=target;
 for(const l of snap.layout.layers){
  if(l.visible===false||l.effectiveVisible===false)continue;
  if(l.type==='text'){profile.texts.push({name:l.name,style:l.style});continue;}
  const asset=snap.assets.find(a=>a.versionId===l.versionId);
  if(!asset)continue;
  const existing=profile.components.find(a=>a.sha256===asset.sha256);
  if(existing){existing.count++;continue;}
  profile.components.push({name:l.name,width:l.width,height:l.height,sha256:asset.sha256,url:asset.url,versionId:l.versionId,count:1,
   state:/选中|禁用|锁定|按下|激活|高亮|普通/.exec(l.name)?.[0]});
 }
 return profile;
}
export function productionNote(rules,profile,variant=false){
 const d=rules.direction;
 return [d&&['目标题材 '+d.world,d.roles,d.scene,d.props,d.source,d.protect,'用户锁定例外 '+d.exceptions].join('。'),variant?'继承底图的构图、题材与全部未变化视觉，禁止重新设计共享区域。'+(rules.art===defaults.art?'':'仅新增内容适用：'+rules.art):rules.art,variant?'仅对明确变动的新增内容使用目标风格。':'当前层角色重塑五官、体型、服饰与武器，逐一重绘小头像、徽章、图标、字形、描边与交互状态。核对弹窗遮罩、进度与选中态。',
  rules.language==='zh-CN'?'英文全部中文化，核对缩写、角标、图标及装饰字，保留数值。词表\n'+rules.glossary:'保留原文和数值。',
  profile?.palette?.length?'主参考采样色 '+profile.palette.join(' '):'',
  profile?.components?.length?'沿用基准共用件及字效，按工作单的原图存档核对。':''].filter(Boolean).join('。');
}
