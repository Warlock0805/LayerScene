// 修正草稿只在弹窗内存在。每次将原图坐标和配方交给与保存相同的本机像素处理。
export function openColorEditor({version,trackId,versions,componentId,base,api,pageId,expectedRevision,el,field,input,button,options,canEdit,onSave}){
 const dialog=el('dialog',null,'color-editor'),recipe=version?.recipe;
 const bases=versions.flatMap((v,i)=>v.origin!=='recolor'&&(v.generation||v.canvasDelivery||v.preferredVersion||v.id===recipe?.baseVersionId)?
  [[v.id,'版本 '+(i+1)+' · '+v.width+' × '+v.height+' · '+v.id.slice(0,8)]]:[]);
 const origin=options('color-origin',bases),region=options('color-region',[]),source=input('color-source'),target=input('color-target');
 if(recipe)origin.value=recipe.baseVersionId;
 source.placeholder='自动识别';
 const picker=input('color-picker','#37A565','color'),radius=input('color-radius','3','number'),softness=input('color-softness','0','range');
 radius.min=1;radius.max=256;softness.min=0;softness.max=100;
 const zoom=options('color-zoom',[.25,.5,1,2,4,8,16].map(n=>[String(n),n*100+'%']));
 const tool=options('color-tool',[['source','吸管取原色'],['target','吸管取目标色'],['paint','画笔补选'],['erase','排除当前色区'],['protect','保护'],['unlock','解除保护']]);
 const controls=el('fieldset'),views=el('div'),footer=el('footer'),feedback=el('span',null,'color-feedback');
 feedback.setAttribute('role','status');
 const panes=['original','result','mask','diff'].map((key,i)=>{
  const figure=el('figure'),pane=el('div'),canvas=el('canvas',null,'color-'+key);
  pane.append(canvas);
  figure.append(el('figcaption',['母版 · 在此取色或涂画','改色结果','青色为当前区，橙色为保护区','差异 · 仅显示变化像素'][i]),pane);
  views.append(figure);return canvas;
 });
 const [original,result,mask,diff]=panes;
 for(const {parentElement:pane} of panes)pane.onscroll=()=>{
  for(const {parentElement:other} of panes)if(other!==pane)other.scrollTo(pane.scrollLeft,pane.scrollTop);
 };
 views.className='color-views';
 const regions=recipe?.regions.map(r=>({sourceColor:r.sourceColor??recipe.sourceColor??null,target:r.target}))??[{sourceColor:null,target:'#37A565'}];
 let strokes=structuredClone(recipe?.strokes??[]),protect=structuredClone(recipe?.protect??[]);
 let revision=0,timer,index=0,rebuildMask=false,saving=false,active,originalImage,dragTimer;
 const request=body=>api(base+'/color-variants',{pageId,expectedRevision,...body});
 const draft=()=>({componentId,editVersionId:version?.id,trackId,baseVersionId:origin.value,difference:'color',
  regions,strokes,protect,rebuildMask});
 const add=button('color-add','添加色区',()=>{
  regions.push({sourceColor:null,target:target.value});tool.value='source';tool.oninput();select(regions.length-1);
 });
 const remove=button('color-remove','删除色区',()=>{
  regions.splice(index,1);
  strokes=strokes.filter(s=>s.region!==index||['protect','unlock'].includes(s.mode));
  for(const s of strokes)s.region=s.region===index?0:s.region>index?s.region-1:s.region;
  select(Math.min(index,regions.length-1));
 });
 const undo=button('color-undo','撤回笔触',()=>{strokes.pop();preview();});
 const rebuild=button('color-rebuild','重建蒙版',()=>{
  rebuildMask=true;
  const next=versions.find(v=>v.id===origin.value);
  if(next&&(next.width!==recipe?.width||next.height!==recipe?.height)){protect=[];strokes=[];}
  preview();
 });
 const retry=button('color-retry','重试预览',()=>preview());
 const cancel=button('color-cancel','取消',()=>dialog.close());
 const save=button('color-save','保存配色版本',async()=>{
  if(saving||save.disabled)return;
  saving=true;controls.disabled=cancel.disabled=save.disabled=retry.disabled=true;
  try{
   canEdit?.();
   const {project,results}=await request({items:[draft()]});
   if(results[0].status!=='ready')throw new Error(results[0].reason);
   dialog.close();onSave(project);
  }catch(error){feedback.textContent=error.message;}
  finally{saving=false;controls.disabled=cancel.disabled=retry.disabled=false;}
 });
 controls.append(field('母版来源',origin),field('显示缩放',zoom),field('当前色区',region),add,remove,
  field('原色 #RRGGBB',source),field('目标色 #RRGGBB',target),field('选择颜色',picker),
  field('工具',tool),field('半径（原图像素）',radius),field('软边',softness),undo,rebuild);
 const heading=el('h2','修正配色');
 heading.id='color-heading';dialog.setAttribute('aria-labelledby',heading.id);
 footer.append(feedback,retry,cancel,save);
 dialog.append(heading,controls,views,footer);
 document.body.append(dialog);dialog.showModal();
 dialog.oncancel=e=>{if(saving)e.preventDefault();};
 dialog.onclose=()=>{clearTimeout(timer);clearTimeout(dragTimer);revision++;dialog.remove();};

 function select(i){
  index=i;
  region.replaceChildren(...regions.map((_,i)=>new Option('色区 '+(i+1),String(i))));
  region.value=String(i);source.value=regions[i].sourceColor??'';target.value=regions[i].target;
  picker.value=target.value;add.disabled=regions.length>=16;remove.disabled=regions.length<2;
  preview();
 }
 function scale(){
  for(const canvas of panes)canvas.style.width=canvas.width*Number(zoom.value)+'px';
 }
 function loadSource(){
  const v=versions.find(v=>v.id===origin.value);
  for(const canvas of panes){canvas.width=v?.width??1;canvas.height=v?.height??1;}
  scale();
  const image=new Image();originalImage=image;
  image.onload=()=>{if(image===originalImage)original.getContext('2d').drawImage(image,0,0);};
  if(v)image.src=base+'/assets/'+v.id;
 }
 async function decode(encoded){
  const image=new Image();image.src='data:image/png;base64,'+encoded;
  await image.decode();return image;
 }
 function showMask(image){
  const ctx=mask.getContext('2d');
  ctx.drawImage(image,0,0);
  const frame=ctx.getImageData(0,0,mask.width,mask.height),data=frame.data;
  for(let i=0;i<data.length;i+=4){
   if(data[i+1])data.set([255,155,48,255],i);
   else if(data[i+2]===index+1)data.set([48,212,226,data[i]],i);
   else data.set([177,166,232,data[i]>>1],i);
  }
  ctx.putImageData(frame,0,0);
 }
 function preview(){
  const tick=++revision;clearTimeout(timer);
  save.disabled=true;undo.disabled=!strokes.length;
  feedback.textContent='正在从母版重算…';
  timer=setTimeout(async()=>{
   try{
    const response=await request({action:'preview',item:draft()});
    if(tick!==revision)return;
    if(response.status!=='ready')throw new Error(response.reason);
    const [after,weights,delta]=await Promise.all([response.png,response.mask,response.diff].map(decode));
    if(tick!==revision)return;
    for(const [canvas,image] of [[result,after],[diff,delta]]){
     const ctx=canvas.getContext('2d');ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0);
    }
    showMask(weights);save.disabled=!!active;
    feedback.textContent=response.warnings.join(' ')||'已按母版原尺寸预览。保存保留所有旧绑定。';
   }catch(error){
    if(tick!==revision)return;
    for(const canvas of [result,mask,diff])canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);
    feedback.textContent=error.message;
   }
  },active?0:60);
 }
 region.oninput=()=>select(Number(region.value));
 source.oninput=()=>{regions[index].sourceColor=source.value.trim()||null;preview();};
 target.oninput=()=>{regions[index].target=target.value.trim();if(/^#[a-f0-9]{6}$/i.test(target.value))picker.value=target.value;preview();};
 picker.oninput=()=>{target.value=picker.value;target.oninput();};
 origin.oninput=()=>{rebuildMask=false;loadSource();preview();};
 zoom.oninput=scale;
 tool.oninput=()=>{
  const brush=['paint','erase','protect','unlock'].includes(tool.value);
  radius.disabled=!brush;
  softness.disabled=!['paint','erase'].includes(tool.value);
 };
 const adjust=()=>{
  softness.parentElement.firstChild.textContent='软边 '+softness.value+'%';
  const last=strokes.at(-1);
  if(last&&last.mode===tool.value&&last.region===index){
   last.radius=Number(radius.value);last.softness=Number(softness.value)/100;preview();
  }
 };
 radius.oninput=softness.oninput=adjust;tool.oninput();
 function point(e){
  const rect=original.getBoundingClientRect();
  const axis=(n,start,length,size)=>Math.max(0,Math.min(size-1,Math.floor((n-start)*size/length)));
  return [axis(e.clientX,rect.left,rect.width,original.width),axis(e.clientY,rect.top,rect.height,original.height)];
 }
 original.onpointerdown=e=>{
  if(e.button!==0||active||saving||!originalImage.naturalWidth)return;
  const [x,y]=point(e),mode=tool.value;
  if(mode==='source'||mode==='target'){
   const rgba=original.getContext('2d').getImageData(x,y,1,1).data;
   if(!rgba[3]){feedback.textContent='请在母版的可见区域取色。';return;}
   const field=mode==='source'?source:target;
   field.value='#'+[...rgba.slice(0,3)].map(v=>v.toString(16).padStart(2,'0')).join('').toUpperCase();
   field.oninput();return;
  }
  original.setPointerCapture(e.pointerId);
  active={pointer:e.pointerId,points:[[x,y]]};
  strokes.push({mode,region:index,radius:Number(radius.value),softness:Number(softness.value)/100,points:active.points});
  preview();
 };
 original.onpointermove=e=>{
  if(e.pointerId!==active?.pointer)return;
  const [x,y]=point(e),[a,b]=active.points.at(-1),steps=Math.max(Math.abs(x-a),Math.abs(y-b));
  if(!steps)return;
  for(let i=1;i<=steps;i++)active.points.push([Math.round(a+(x-a)*i/steps),Math.round(b+(y-b)*i/steps)]);
  if(!dragTimer)dragTimer=setTimeout(()=>{dragTimer=null;preview();},90);
 };
 original.onpointerup=e=>{
  if(e.pointerId!==active?.pointer)return;
  original.onpointermove(e);active=null;clearTimeout(dragTimer);dragTimer=null;preview();
 };
 original.onpointercancel=original.onlostpointercapture=e=>{
  if(e.pointerId===active?.pointer){active=null;clearTimeout(dragTimer);dragTimer=null;strokes.pop();preview();}
 };
 zoom.value=(version?.width??versions[0]?.width)<100?'4':'1';
 loadSource();select(0);
}
