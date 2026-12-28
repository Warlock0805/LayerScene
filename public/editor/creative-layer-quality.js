import {renderLayeredImageVersion} from './image-version-layered.js';

const decisions={pass:'复核通过',repair:'待局部返修',hold:'暂不处理',corrected:'已生成修正版'};
export function initLayerQuality({batch,node,request,checkSaved,api,path,acceptProject,current}){
 const el=id=>batch('quality-'+id),launch=batch('quality'),dialog=el('dialog'),status=el('status');
 const apply=el('apply'),list=el('list'),findings=el('findings'),images=el('images'),marker=el('marker');
 let plan,origin,active,loading=false,serial=0,ready=false;
 const chosen=new Set(),available=r=>!!plan?.planHash&&!r.skip&&!r.protectedPage&&!r.saved&&r.changes.length;
 const buttons=['pass','repair','hold'];
 function enable(){
  apply.disabled=loading||!chosen.size;
  apply.textContent='保存修正候选 · '+chosen.size+' 页';
  for(const key of buttons)el(key).disabled=loading||!active||!ready;
  for(const key of ['close','select','clear'])el(key).disabled=loading;
 }
 function filtered(){
  const q=el('search').value.trim().toLowerCase();
  return (plan?.rows??[]).filter(r=>{
   if(q&&![r.name,...r.changes??[],...r.applied??[],...r.issues??[]].some(x=>(typeof x==='string'?x:x.name+' '+x.reason).toLowerCase().includes(q)))return false;
   switch(el('filter').value){
    case 'fix':return available(r);
    case 'check':return r.issues?.length;
    case 'protected':return r.protectedPage||r.skip;
    case 'saved':return r.saved;
    default:return true;
   }
  });
 }
 function render(){
  const rows=filtered();
  list.replaceChildren(...rows.map(row=>{
   const line=node('div'),open=node('button',row.name);
   if(row===active)line.className='selected';
   const check=node('input');check.type='checkbox';check.checked=chosen.has(row.pageId);check.disabled=!available(row)||loading;
   check.setAttribute('aria-label','修正'+row.name);
   check.onchange=()=>{if(check.checked)chosen.add(row.pageId);else chosen.delete(row.pageId);enable();};
   const label=decisions[row.decision?.decision]??(row.skip?'跳过':row.protectedPage?'保护中':row.saved?'已保存':row.changes.length?'可修正 '+row.changes.length+' 项':'已检查');
   open.append(node('small',label+(row.issues?.length?' · 核对 '+row.issues.length+' 项':'')));
   open.onclick=()=>{if(!loading)inspect(row);};line.append(check,open);return line;
  }));
  if(!rows.length)list.append(node('p','无匹配界面'));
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
 el('before').onchange=()=>{if(active&&!loading)inspect(active);};
 async function inspect(row){
  const key=++serial;
  active=row;ready=false;render();
  images.hidden=true;findings.replaceChildren();el('preview').textContent='';
  el('actions').hidden=!!row.skip;el('name').textContent=row.name;
  el('note').value=row.decision?.note??'';
  el('reset').onclick();
  const before=el('before');before.disabled=!row.candidate&&!row.before;
  if(before.disabled)before.checked=false;
  if(row.skip){el('preview').textContent=row.skip;return;}
  const version=row.candidate??row;
  el('name').textContent+=' · '+(row.candidate?'修正候选':'分层稿')+' '+version.versionId.slice(0,8);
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
     const d=node('details');d.append(node('summary','原件共用 '+item.shared.length+' 页 · 仅修正勾选实例所在页'),node('p',item.shared.join('、')));findings.append(d);
    }
   }
  }
  const details=node('details');
  details.append(node('summary','进度实测 '+row.probes.length+' 项 · 配置及动态文字 '+row.summary.configuration+' 层 · 原修正项 '+row.corrections.length+' 条'));
  for(const p of row.probes)details.append(node('p',p.basis+(p.underMask?' · 遮罩下':'')+(p.hidden?' · 隐藏':'')+' · '+p.direction+' · 当前 '+Math.round(p.value*1000)/10+'%'+
   (p.samples?' · 空 / 当前 / 半满 / 满格 '+p.samples.map(b=>b.width.toFixed(1)+'×'+b.height.toFixed(1)).join(' / '):'')));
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
   b.onclick=()=>{el('search').value=item.name;el('filter').value='check';el('search').oninput();};
   queue.append(b);
  }
  if(repairs.length)queue.append(node('p','同一原件和尺寸合并列出。先核对高清原件，仅缺件时另行确认制作预算。'));
  findings.append(queue);
  const history=node('details');history.append(node('summary','三画幅与复核记录'));
  for(const v of row.viewports)history.append(node('p',v.width+' × '+v.height+' · '+(v.issues.map(i=>i.message||i.kind).join('、')||'未发现越界')));
  for(const r of row.history)history.append(node('p',r.versionId.slice(0,8)+' · '+decisions[r.decision]+' · '+r.at+' '+(r.note??'')));
  findings.append(history);
  el('preview').textContent='正在合成对照图…';
  try{
   const [left,right]=await Promise.all([before.checked?picture(row.candidate?row:row.before):row.source.url,picture(version)]);
   if(key!==serial)return;
   el('left').src=left;el('right').src=right;
   await Promise.all([el('left').decode(),el('right').decode()]);
   if(key!==serial)return;
   images.hidden=false;ready=true;enable();
   el('preview').textContent=(before.checked?'原分层稿':'采用整图')+' / '+(row.candidate?'修正候选':'当前分层稿')+' · 点击问题定位。复核只记录意见，采用请到图版确认。';
  }catch(e){if(key===serial)el('preview').textContent='预览失败 · '+e.message;}
 }
 async function run(action,selection){
  if(loading)return;
  loading=true;enable();
  try{
   checkSaved();
   if(action==='preview'){
    origin={batchId:current().batchId,hash:current().hash};
    chosen.clear();plan=active=null;ready=false;serial++;
    for(const id of ['list','findings'])el(id).replaceChildren();
    el('name').textContent=el('summary').textContent=el('preview').textContent=el('search').value='';
    el('filter').value='all';images.hidden=true;el('actions').hidden=true;
    dialog.showModal();
   }
   if(current()?.batchId!==origin.batchId)throw Error('批次已变化，请重新检查。');
   const review=buttons.includes(action),args={...origin,action,revision:plan?.revision};
   if(review)Object.assign(args,{action:'review',decision:action,pageId:active.pageId,nodeId:(active.candidate??active).nodeId,versionId:(active.candidate??active).versionId,note:el('note').value});
   if(action==='variant')Object.assign(args,selection,{pageId:active.pageId,nodeId:active.nodeId,versionId:active.versionId});
   if(action==='apply')Object.assign(args,{pageIds:[...chosen],planHash:plan.planHash});
   status.textContent=action==='preview'?'正在核对整图、分层保存版和共用原件…':review?'正在保存复核记录…':'正在重新校验并生成独立修正候选…';
   render();
   const result=await request('layer-quality',args);
   if(action!=='preview')acceptProject(await api(path()));
   if(action==='variant'){
    plan.revision=result.revision;plan.planHash=null;chosen.clear();
    active.candidate=result.candidate;active.saved=true;active.changes=[result.change];active.issues=active.issues.filter(i=>i.id!==selection.instanceId);
    active.decision=null;status.textContent='已另存此实例的换件候选，请对照核实。';inspect(active);return;
   }
   if(review){
    plan.revision=result.revision;active.decision={decision:action,note:args.note};active.history=result.history;
    status.textContent=active.name+' · '+decisions[action]+'。重新检查后可保存新的修正候选。';
    chosen.clear();plan.planHash=null;return;
   }
   plan=result;chosen.clear();
   const rows=plan.rows,fix=rows.filter(available),skipped=rows.filter(r=>r.skip).length;
   el('summary').textContent=rows.length+' 页 · 可修正 '+fix.length+' 页 · 待核对 '+rows.filter(r=>r.issues?.length).length+' 页 · 跳过 '+skipped+' 页';
   if(action==='preview')for(const r of fix)chosen.add(r.pageId);
   status.textContent=(result.count?'已保存 '+result.count+' 页候选。':'检查完成。')+'不替换原稿，不自动采用，新增生图 0 次。';
   const target=rows.find(r=>r.pageId===(active?.pageId??selection?.pageId))??fix[0]??rows.find(r=>!r.skip)??rows[0];
   if(target)inspect(target);
  }catch(e){status.textContent=e.message;}
  finally{loading=false;render();}
 }
 launch.onclick=()=>run('preview');apply.onclick=()=>run('apply');
 el('clear').onclick=()=>{chosen.clear();render();};
 el('select').onclick=()=>{for(const r of filtered().filter(available))chosen.add(r.pageId);render();};
 el('close').onclick=()=>{serial++;dialog.close();};
 dialog.oncancel=e=>{if(loading)e.preventDefault();else serial++;};
 el('search').oninput=el('filter').onchange=()=>{
  const rows=filtered();
  if(!loading&&rows.length&&!rows.includes(active))inspect(rows[0]);else render();
 };
 for(const a of buttons)el(a).onclick=()=>run(a);
 return {open:pageId=>run('preview',{pageId}),show(task){launch.hidden=!!task.cancelled||!task.assembly&&!['restyle','restore','full'].includes(task.stage);}};
}
