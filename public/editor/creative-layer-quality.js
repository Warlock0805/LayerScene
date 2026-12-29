import {deliveryProof} from './project-delivery.js';
import {creativeDefectLabels,reviewGuidance} from './creative-scope.js';
import {renderLayeredImageVersion} from './image-version-layered.js';

const decisions={pass:'复核通过',repair:'待局部返修',hold:'暂不处理',corrected:'已生成修正版'};
function progressSummary(probe){
 const {samples,direction,basis,underMask,hidden,value,startAngle}=probe;
 const state=[basis,underMask&&'遮罩下',hidden&&'隐藏',direction,Number.isFinite(value)&&'当前 '+Math.round(value*1000)/10+'%'].filter(Boolean);
 if(samples?.length){
  if(Number.isFinite(samples[0]?.sweep)){
   const {cx,cy}=samples[0];
   if(Number.isFinite(cx)&&Number.isFinite(cy))state.push('圆心 ('+cx.toFixed(1)+', '+cy.toFixed(1)+') · 起点 '+(startAngle??0)+'°');
  }
  const measures=samples.map(b=>Number.isFinite(b?.sweep)?b.sweep.toFixed(1)+'°':
   Number.isFinite(b?.width)&&Number.isFinite(b?.height)?b.width.toFixed(1)+'×'+b.height.toFixed(1):'待核对');
  state.push('空 / 当前 / 半满 / 满格 '+measures.join(' / '));
 }
 return state.join(' · ');
}

export function initLayerQuality({batch,node,request,checkSaved,api,path,acceptProject,current,refresh}){
 const el=id=>batch('quality-'+id),dialog=el('dialog'),status=el('status');
 const list=el('list'),findings=el('findings'),images=el('images'),marker=el('marker');
 let plan,origin,active,loading=false,serial=0,ready=false;
 const buttons=['adopt','pass','repair','hold'];
 const checks=Object.entries(creativeDefectLabels).map(([id,text])=>{
  const label=node('label'),input=node('input');
  input.type='checkbox';input.value=id;label.append(input,node('span',text));el('defects').append(label);
  return input;
 });
 const version=row=>row.candidate??row;
 function reviewTarget(row){
  const {nodeId,versionId}=version(row);
  return {pageId:row.pageId,nodeId,versionId,expectedAdopted:row.adopted??null};
 }
 const states={pending:'待审核',repair:'需返修',pass:'已通过',adopted:'已采用未单独审核',skip:'已跳过'};
 el('filter').replaceChildren(...Object.entries({all:'全部',...states}).map(([value,text])=>{
  const option=node('option',text);option.value=value;return option;
 }));
 el('filter').value='all';
 const state=row=>{
  if(row.skip)return 'skip';
  const decision=row.decision?.decision;
  if(decision==='repair'||decision==='hold')return decision==='repair'?'repair':'pending';
  if(decision==='pass')return 'pass';
  return row.adopted&&row.adopted===version(row).versionId?'adopted':'pending';
 };
 const passed=()=>plan?.rows.filter(r=>!r.skip&&r.decision?.decision==='pass')??[];
 function enable(){
  const count=passed().length;
  el('bulk').hidden=!count;el('bulk').disabled=loading;
  el('bulk').textContent='采用已通过并核对适配（'+count+'）';
  for(const key of [...buttons,'check-page'])el(key).disabled=loading||!active||!ready;
  const same=active?.adopted&&active.adopted===version(active)?.versionId;
  const conflict=!!active?.adopted&&!same;
  el('replace-field').hidden=!conflict;
  const done=same&&state(active)==='pass';
  el('adopt').textContent=done?'已采用分层稿':same?'通过当前采用版':'通过并采用分层稿';
  if(done||conflict&&!el('replace').checked)el('adopt').disabled=true;
  for(const key of ['close','filter','search','before','replace','note'])el(key).disabled=loading;
  if(!active?.candidate&&!active?.before)el('before').disabled=true;
  el('before').parentElement.hidden=!active?.candidate&&!active?.before;
  for(const check of checks)check.disabled=loading;
 }
 el('replace').onchange=enable;
 function filtered(){
  const q=el('search').value.trim().toLowerCase(),filter=el('filter').value;
  return (plan?.rows??[]).filter(r=>(filter==='all'||filter===state(r))&&
   (!q||[r.name,...r.changes??[],...r.applied??[],...r.issues??[]].some(x=>(typeof x==='string'?x:x.name+' '+x.reason).toLowerCase().includes(q))));
 }
 function render(){
  const rows=filtered();
  list.replaceChildren(...rows.map(row=>{
   const line=node('div'),open=node('button',row.name);
   if(row===active)line.className='selected';
   const label=row.decision?.decision==='hold'&&!row.skip?'暂不处理':states[state(row)];
   open.append(node('small',label+(state(row)==='adopted'?'':row.adopted===version(row).versionId&&row.adopted?' · 已采用':row.saved?' · 修正候选':'')));
   open.disabled=loading;open.onclick=()=>{if(!loading)inspect(row);};line.append(open);return line;
  }));
  if(!rows.length)list.append(node('p','无匹配界面'));
  if(plan)el('summary').textContent=plan.rows.length+' 页 · '+Object.entries(states).map(([s,label])=>label+' '+plan.rows.filter(r=>state(r)===s).length).join(' · ');
  enable();
 }
 function zoom(box){
  marker.hidden=!box;
  const {width,height}=active?.design??{};
  if(box){
   for(const [k,v] of Object.entries({left:box.x/width,top:box.y/height,width:box.width/width,height:box.height/height}))
    marker.style[k]=100*v+'%';
   el('zoom').value=String(Math.max(150,Math.min(500,Math.floor(40*width/box.width))));
  }
  const x=box?(box.x+box.width/2)/width:.5,y=box?(box.y+box.height/2)/height:.5;
  for(const pane of images.children){
   pane.children[0].style.width=el('zoom').value+'%';
   pane.scrollLeft=x*pane.scrollWidth-pane.clientWidth/2;
   pane.scrollTop=y*pane.scrollHeight-pane.clientHeight/2;
  }
 }
 el('zoom').oninput=()=>zoom();
 for(const pane of images.children)pane.onscroll=()=>{
  for(const other of images.children)if(other!==pane){
   other.scrollLeft=pane.scrollLeft;other.scrollTop=pane.scrollTop;
  }
 };
 el('reset').onclick=()=>{el('zoom').value='100';zoom();};
 el('mode').onchange=()=>{images.dataset.mode=el('mode').value;zoom();};
 images.dataset.mode=el('mode').value||'pair';
 el('before').onchange=()=>{if(active&&!loading)inspect(active,true);};
 async function inspect(row,keep=false){
  const key=++serial;
  active=row;ready=false;render();
  images.hidden=true;findings.replaceChildren();el('preview').textContent='';
  el('actions').hidden=el('record').hidden=el('reasons').hidden=!row||!!row.skip;
  el('name').textContent=row?.name??'无匹配界面';
  if(!row)return;
  if(!keep){
   el('replace').checked=false;el('record').open=el('more').open=el('reasons').open=false;
   el('note').value=row.decision?.comment??row.decision?.note??'';
   for(const check of checks)check.checked=row.decision?.defects?.includes(check.value)??false;
   el('before').checked=!!(row.candidate||row.before);
  }
  el('count').textContent='检查记录 · 已修正 '+(row.changes?.length||row.applied?.length||0)+' 项 · 待核对 '+(row.issues?.length??0)+' 项';
  el('reset').onclick();
  const before=el('before');before.disabled=!row.candidate&&!row.before;
  if(before.disabled)before.checked=false;
  if(row.skip){el('preview').textContent=row.skip;return;}
  const version=row.candidate??row;
  el('name').textContent+=' · '+(row.candidate||row.before?'修正候选':'分层稿')+' '+version.versionId.slice(0,8);
  const design=row.design;
  const route=r=>path()+'/pages/'+row.pageId+'/image-version-canvas/nodes/'+r.nodeId+'/versions/'+r.versionId+'/layers?design=1';
  const picture=async r=>'data:image/png;base64,'+await renderLayeredImageVersion(api,route(r),design);
  for(const [title,items] of [[row.saved?'已修正':'可修正',row.changes.length?row.changes:row.applied??[]],['目视核对',row.issues]]){
   for(const item of items){
    const b=node('button',title+' · '+item.name+'　'+item.reason);
    b.onclick=()=>zoom(item.box);findings.append(b);
    if(item.choices?.length&&!row.candidate&&!row.protectedPage){
     const d=node('details'),pick=node('select'),preview=node('img'),bind=node('button','仅替换此实例并另存');
     d.append(node('summary','从本页已有同类素材选择变体'),pick,preview,bind);
     pick.append(node('option','选择素材版本'));bind.disabled=true;
     for(const c of item.choices){
      const option=node('option',c.name+' · '+c.versionId.slice(0,8));option.value=c.id;pick.append(option);
     }
     let choice;
     pick.onchange=()=>{
      choice=item.choices.find(c=>c.id===pick.value);
      bind.disabled=true;preview.hidden=!choice;
      if(choice)preview.src=path()+'/image-version-canvas/assets/'+choice.sha256+'.png';
     };
     preview.onload=()=>{bind.disabled=!choice;};
     preview.width=76;preview.alt='替换素材';preview.hidden=true;
     bind.onclick=()=>{if(choice&&active===row)run('variant',{instanceId:item.id,assetVersion:choice.versionId,sha256:choice.sha256,sourceId:choice.id});};
     findings.append(d);
    }
    if(item.shared?.length>1){
     const d=node('details');d.append(node('summary','原件共用 '+item.shared.length+' 页 · 各实例独立保留布局'),node('p',item.shared.join('、')));findings.append(d);
    }
   }
  }
  const details=node('details');
  details.append(node('summary','进度实测 '+row.probes.length+' 项 · 配置及动态文字 '+(row.summary.configuration??0)+' 层 · 原修正项 '+row.corrections.length+' 条'));
  for(const p of row.probes)details.append(node('p',progressSummary(p)));
  for(const c of row.corrections){
   const match=row.summary.config?.find(x=>c.id?x.id===c.id:x.target===c.target&&x.expected===c.expected);
   details.append(node('p',(c.target||c.kind)+' · '+(c.expected??c.note??'待核对')+(match?' · '+match.status:'')));
  }
  for(const group of row.summary.groups??[]){
   details.append(node('p',group.name+' · 清单 '+group.slots.length+' 个位置 · 分层稿 '+group.count+' 个实例 · '+Math.max(...group.slots.map(s=>s.row))+' 行'));
  }
  findings.append(details);
  const queue=node('details'),repairs=plan.repairs??[];
  queue.append(node('summary','全批待核实素材 '+repairs.length+' 组 · 本次 0 次生图'));
  for(const item of repairs){
   const b=node('button',item.name+' · '+item.width.toFixed(1)+' × '+item.height.toFixed(1)+' · '+item.pages.join('、')+' · 如需重制最多 '+item.maximum+' 次');
   b.onclick=()=>{el('search').value=item.name;el('filter').value='all';el('search').oninput();};
   queue.append(b);
  }
  if(repairs.length)queue.append(node('p','同一原件和尺寸合并列出。先核对高清原件，仅缺件时另行确认制作预算。'));
  findings.append(queue);
  const history=node('details');history.append(node('summary','三画幅与复核记录'));
  if(row.inspectionVersion)history.append(node('p','制作依据 '+(row.productionVersion??'历史分层稿')+' · 本次检查 '+row.inspectionVersion));
  for(const v of row.viewports)history.append(node('p',v.width+' × '+v.height+' · '+(v.issues.map(i=>i.message||i.kind).join('、')||'未发现越界')));
  for(const r of row.history)history.append(node('p',r.versionId.slice(0,8)+' · '+decisions[r.decision]+' · '+r.at+' '+(r.note??'')));
  findings.append(history);
  el('preview').textContent='正在合成对照图…';
  try{
   const [left,right]=await Promise.all([before.checked?picture(row.before??row):row.source.url,picture(version)]);
   if(key!==serial)return;
   el('left').src=left;el('right').src=right;
   await Promise.all([el('left').decode(),el('right').decode()]);
   if(key!==serial)return;
   images.hidden=false;ready=true;enable();
   el('preview').textContent=(before.checked?'原分层稿':'采用整图')+' / '+(row.candidate||row.before?'修正候选':'当前分层稿')+' · 展开检查记录可定位问题。';
  }catch(e){if(key===serial)el('preview').textContent='预览失败 · '+e.message;}
 }
 async function run(action,selection){
  if(loading)return;
  const review=buttons.includes(action),opening=action==='list'||action==='auto';
  if(!opening&&(!ready||!active||active.skip))return;
  loading=true;
  try{
   const pageOnly=action==='auto'&&selection?.pageId;
   if(opening&&!pageOnly){
    const task=current();
    origin={batchId:task.batchId,hash:task.hash};
    plan=active=null;ready=false;serial++;
    for(const id of ['list','findings'])el(id).replaceChildren();
    el('name').textContent=el('summary').textContent=el('preview').textContent=el('search').value='';
    el('filter').value='all';images.hidden=true;el('actions').hidden=el('reasons').hidden=el('record').hidden=true;
    dialog.showModal();
   }
   checkSaved();
   if(current()?.batchId!==origin.batchId)throw Error('批次已变化，请重新检查。');
   const args={...origin,action,revision:opening&&!pageOnly?current().projectRevision:plan.revision};
   if(action==='auto')args.inspection='latest';
   if(pageOnly)args.pageIds=[selection.pageId];
   if(review){
    const adopt=action==='adopt',selected=checks.filter(c=>c.checked).map(c=>c.value);
    const comment=el('note').value.trim(),repair=action==='repair';
    if(repair&&(!selected.length||selected.every(k=>k==='other'))&&!comment){
     el('reasons').open=true;el('reasons').scrollIntoView?.({block:'nearest'});throw Error('请选择返修缺陷或填写意见。仅选择「其他」时请说明问题。');
    }
    if(adopt&&active.adopted&&active.adopted!==version(active).versionId&&!el('replace').checked)throw Error('请先确认替换当前采用版。');
    const note=repair?reviewGuidance(selected,false,comment).note:comment;
    Object.assign(args,{action:'review',decision:adopt?'pass':action,...reviewTarget(active),
     note,comment,defects:repair?selected:[],adopt,replace:adopt&&el('replace').checked});
   }
   if(action==='variant')Object.assign(args,selection,{pageId:active.pageId,nodeId:active.nodeId,versionId:active.versionId});
   status.textContent=action==='list'?'正在读取已保存分层稿…':action==='auto'?'正在检查并另存独立修正候选，保留原稿与当前采用。大批次可能需要几分钟。':'正在保存…';
   render();
   const result=await request('layer-quality',args);
   if(action!=='list'&&result.revision!==(plan?.revision??current().projectRevision)){
    try{acceptProject(await api(path()));}
    catch{throw Error('结果已保存，工程刷新失败。请重新打开工程查看已保存版本。');}
   }
   if(action==='variant'){
    plan.revision=result.revision;
    active.candidate=result.candidate;active.saved=true;active.changes=[result.change];active.issues=active.issues.filter(i=>i.id!==selection.instanceId);
    active.decision=null;status.textContent='已另存此实例的换件候选。';inspect(active);return;
   }
   if(review){
    plan.revision=result.revision;active.decision={decision:args.decision,note:args.note,comment:args.comment,defects:args.defects};
    active.adopted=result.adopted;active.history=result.history;
    status.textContent=active.name+' · '+(args.adopt?'已通过并采用分层稿':decisions[args.decision]);
    const i=plan.rows.indexOf(active),remaining=filtered();
    const next=[...plan.rows.slice(i+1),...plan.rows.slice(0,i)].find(r=>remaining.includes(r)&&state(r)==='pending'&&r.decision?.decision!=='hold');
    inspect(next??(remaining.includes(active)?active:remaining[0]));return;
   }
   plan=pageOnly?await request('layer-quality',{...origin,action:'list'}):result;
   const rows=plan.rows;
   status.textContent=action==='auto'?'已另存 '+result.count+' 页修正候选，保留原稿与当前采用。生图 0 次。':'审核操作仅作用于当前页。';
   inspect(rows.find(r=>r.pageId===selection?.pageId)??rows.find(r=>state(r)==='pending'&&r.decision?.decision!=='hold')??rows.find(r=>!r.skip)??rows[0]);
  }catch(e){status.textContent=e.message;}
  finally{loading=false;render();}
 }
 el('bulk').onclick=async()=>{
  const rows=passed();
  if(loading||!rows.length)return;
  const pages=rows.map(reviewTarget);
  const changes=rows.filter(r=>r.adopted!==version(r).versionId);

  loading=true;enable();
  const base=path(),token=document.querySelector('meta[name="editor-token"]').content;
  const sheet=node('dialog'),journal=node('div'),summary=node('p'),confirm=node('button','确认本批三画幅'),cancel=node('button','稍后确认');
  async function consent(title,label){
   summary.textContent=title;confirm.textContent=label;
   journal.style.cssText='max-height:68vh;overflow:auto';sheet.style.width='90vw';
   confirm.id='creative-quality-approve-bulk';
   sheet.append(summary,journal,confirm,cancel);dialog.append(sheet);sheet.showModal();
   const agree=await new Promise(resolve=>{
    confirm.onclick=()=>resolve(true);cancel.onclick=()=>resolve(false);sheet.oncancel=e=>{e.preventDefault();resolve(false);};
   });
   sheet.close();journal.replaceChildren();
   return agree;
  }
  const staged=[],blocked=[];
  let reused=0,approved=0;
  try{
   checkSaved();
   if(current()?.batchId!==origin.batchId)throw Error('批次已变化，请刷新。');
   if(changes.length){
    for(const r of changes)journal.append(node('p',r.name+' · '+(r.adopted?'替换 '+r.adopted.slice(0,8):'首次采用')+' → '+version(r).versionId.slice(0,8)));
    if(!await consent('将采用 '+changes.length+' 页已通过分层稿。原版留在历史中，跳过未通过和暂不处理页。','确认采用并核对适配'))return;
    checkSaved();
   }
   status.textContent='正在核对审核记录及采用版本…';
   const result=await request('layer-quality',{...origin,action:'adoptPassed',pages,replace:true,revision:plan.revision});
   if(result.count){
    acceptProject(await api(base));plan.revision=result.revision;
    for(const r of rows)r.adopted=version(r).versionId;
   }
   for(const [index,r] of rows.entries()){
    status.textContent='核对三画幅 '+(index+1)+' / '+rows.length+' · '+r.name;
    try{
     const versionId=version(r).versionId,route=base+'/pages/'+r.pageId+'/restoration';
     const review=await api(route+'/versions/'+versionId+'/adaptation');
     if(review.confirmationId){reused++;continue;}
     if(review.needsSave||review.viewports.some(v=>v.issues.length))throw Error('请核对保存版和适配边界');
     const section=node('section');section.append(node('h3',r.name));
     const proof=await deliveryProof({itemId:r.pageId,versionId,reviewDigest:review.reviewDigest},base,api,token,(view,png)=>{
      const img=node('img');img.style.width='32%';img.src='data:image/png;base64,'+png;img.alt=view.width+' × '+view.height;section.append(img);
     });
     const saved=await api(route+'/adaptation/confirm',{...proof,reuseOnly:true});
     if(saved.id){reused++;continue;}
     journal.append(section);staged.push({name:r.name,route,proof});
    }catch(e){blocked.push(r.name+' · '+e.message);}
   }
   if(staged.length){
    const agree=await consent('请核对 '+staged.length+' 页的三种画幅。已确认 '+reused+' 页，待处理 '+blocked.length+' 页。','确认本批三画幅');
    if(agree)for(const {name,route,proof} of staged){
     status.textContent='保存适配确认 · '+name;
     try{await api(route+'/adaptation/confirm',proof);approved++;}catch(e){blocked.push(name+' · '+e.message);}
    }
   }
   status.textContent='采用 '+result.count+' 页 · 沿用确认 '+reused+' 页 · 新确认 '+approved+' 页 · 待确认 '+(rows.length-reused-approved)+' 页。'+blocked.join('；');
  }catch(e){status.textContent=e.message;}
  finally{if(sheet.parentElement)sheet.remove();loading=false;render();}
 };
 el('check-page').onclick=()=>{if(active&&ready)run('auto',{pageId:active.pageId});};
 for(const a of buttons)el(a).onclick=()=>run(a);
 el('close').onclick=()=>{if(!loading)dialog.close();};
 dialog.oncancel=e=>{if(loading)e.preventDefault();};
 dialog.onclose=()=>{serial++;if(plan&&plan.revision!==current()?.projectRevision)refresh(origin.batchId);};
 el('search').oninput=el('filter').onchange=()=>{
  const rows=filtered();
  if(!loading&&!rows.includes(active))inspect(rows[0]);else render();
 };
 return {open:(pageId,auto=false)=>run(auto?'auto':'list',{pageId})};
}
