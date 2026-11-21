let activeImagePicker, imagePickerPreview;

function imagePickerNode(tag, text, id) {
 const node=document.createElement(tag);
 if(text)node.textContent=text;
 if(id)node.id=id;
 return node;
}

function imagePreview() {
 if(imagePickerPreview)return imagePickerPreview;
 const box=imagePickerNode('div'),image=imagePickerNode('img'),caption=imagePickerNode('span');
 box.className='image-picker-preview';box.hidden=true;image.alt='';
 box.append(image,caption);document.body.append(box);
 const hide=()=>{box.hidden=true;};
 image.onerror=()=>{image.hidden=true;caption.textContent='图片无法预览';};
 const dismiss=event=>{if(activeImagePicker&&!activeImagePicker.root.contains(event.target))activeImagePicker.close();};
 document.addEventListener('pointerdown',dismiss);
 document.addEventListener('focusin',dismiss);
 window.addEventListener('scroll',hide,true);
 window.addEventListener('resize',hide);
 imagePickerPreview={hide,hidden:()=>box.hidden,show(id,row,option){
  if(!option.url){hide();return;}
  box.id=id+'-preview';
  caption.textContent=`${option.name} · ${option.width} × ${option.height}`;
  if(image.getAttribute('src')!==option.url){image.hidden=false;image.src=option.url;}
  else if(image.hidden)caption.textContent='图片无法预览';
  box.hidden=false;
  const bounds=row.getBoundingClientRect(),gap=8,width=box.offsetWidth,height=box.offsetHeight;
  const left=bounds.left-width-gap;
  box.style.left=`${left>=gap?left:Math.max(gap,Math.min(bounds.right+gap,window.innerWidth-width-gap))}px`;
  box.style.top=`${Math.max(gap,Math.min(bounds.top,window.innerHeight-height-gap))}px`;
 }};
 return imagePickerPreview;
}

export function referenceImageOption(ref,base){
 return {value:ref.id,id:ref.id,kind:'reference',name:ref.name,width:ref.width,height:ref.height,url:base+'/references/'+ref.id};
}

export function createImagePicker({id,label,placeholder='请选择图片',rowPrefix=id,onChange,onDelete}){
 const root=imagePickerNode('div',null,id+'-field'),caption=imagePickerNode('label',label,id+'-label');
 const trigger=imagePickerNode('button',placeholder,id),list=imagePickerNode('div',null,id+'-list');
 root.className='image-picker';trigger.className='image-picker-trigger';list.className='image-picker-list';
 caption.setAttribute('for',id);
 Object.assign(trigger,{type:'button',value:''});
 trigger.setAttribute('aria-controls',list.id);
 trigger.setAttribute('aria-labelledby',caption.id+' '+id);
 trigger.setAttribute('aria-expanded','false');
 root.append(caption,trigger,list);list.hidden=true;
 let renderKey='',options=[],disabled=false;
 function close(){
  list.hidden=true;trigger.setAttribute('aria-expanded','false');
  if(activeImagePicker===picker){imagePreview().hide();activeImagePicker=null;}
 }
 function open(){
  if(trigger.disabled||!options.length)return;
  if(activeImagePicker&&activeImagePicker!==picker)activeImagePicker.close();
  imagePreview();
  activeImagePicker=picker;list.hidden=false;trigger.setAttribute('aria-expanded','true');
 }
 trigger.onclick=()=>list.hidden?open():close();
 root.onkeydown=event=>{
  if(event.key==='Escape'&&!list.hidden){event.stopPropagation();event.preventDefault();close();trigger.focus();}
  if(event.key==='ArrowDown'&&event.target===trigger){event.preventDefault();open();if(!list.hidden)list.querySelector('button')?.focus();}
 };
 function render(items,value,missing=placeholder){
  options=items;
  trigger.disabled=disabled||!items.length;
  trigger.value=value;
  trigger.textContent=items.find(option=>option.value===value)?.name??missing;
  const key=JSON.stringify([items,value]);
  if(key===renderKey)return;
  renderKey=key;if(activeImagePicker===picker)imagePreview().hide();
  if(!items.length)close();
  list.replaceChildren(...items.map(option=>{
   const row=imagePickerNode('div');row.className='image-picker-row';
   const choose=imagePickerNode('button',option.name,rowPrefix+'-option-'+option.value);
   const show=()=>{if(!list.hidden)imagePreview().show(id,row,option);};
   const hide=()=>{if(activeImagePicker===picker)imagePreview().hide();};
   choose.type='button';choose.value=option.value;
   choose.onclick=()=>{close();trigger.focus();render(options,option.value);onChange(option.value);};
   choose.onfocus=show;choose.onblur=hide;
   choose.setAttribute('aria-pressed',String(option.value===value));row.append(choose);
   if(option.kind&&onDelete){
    const remove=imagePickerNode('button','删除',rowPrefix+'-delete-'+option.value);
    remove.type='button';remove.onclick=()=>{close();trigger.focus();return onDelete(option.kind,option.id,trigger);};
    remove.onfocus=show;remove.onblur=hide;
    remove.setAttribute('aria-label','删除'+option.name);row.append(remove);
   }
   row.onpointerenter=show;row.onpointerleave=hide;
   row.onpointermove=()=>{if(!list.hidden&&imagePreview().hidden())show();};
   return row;
  }));
 }
 const picker={root,trigger,render,close,disable(value){disabled=value;trigger.disabled=disabled||!options.length;if(disabled)close();}};
 return picker;
}
