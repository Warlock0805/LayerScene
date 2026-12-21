import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';

// 240 × 160 原图，按指定的实际显示宽度从源图坐标发出鼠标事件。
export async function observationPointer(edge,prefix){
 const obs=id=>'document.getElementById("'+prefix+'-observation-'+id+'")';
 const picture=obs('picture');
 await edge.wait(obs('box-C02')+'?.getClientRects().length && '+obs('image')+'.naturalWidth===240');
 const point=async(x,y,hit,scale=2)=>{
  const p=await edge.evaluate(`(()=>{
   const el=${picture};
   el.style.width='${240*scale}px';
   el.scrollIntoView({block:'center'});
   const r=el.getBoundingClientRect(),x=Math.round(r.left+${x*scale}),y=Math.round(r.top+${y*scale});
   return {x,y,hit:document.elementFromPoint(x,y)?.id,width:r.width};
  })()`);
  assert.equal(p.width,240*scale);
  assert.equal(p.hit,prefix+'-observation-box-'+hit);
  return {x:p.x,y:p.y};
 };
 const mouse=(type,p,dx=0)=>edge.call('Input.dispatchMouseEvent',{type,x:p.x+dx,y:p.y,button:'left',clickCount:1,buttons:type==='mouseReleased'?0:1});
 const gesture=async(p,...moves)=>{
  await mouse('mousePressed',p);
  for(const dx of moves)await mouse('mouseMoved',p,dx);
  await mouse('mouseReleased',p,moves.at(-1));
 };
 const click=async id=>{
  const p=await edge.evaluate(`(()=>{
   const el=${obs(id)};el.scrollIntoView({block:'center'});
   const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
   return el.contains(document.elementFromPoint(x,y))?{x,y}:null;
  })()`);
  assert.ok(p,id+' 可点击');
  await gesture(p);
 };
 const capture=async stage=>{
  if(!process.env.LS_OBSERVATION_SHOTS)return;
  const {data}=await edge.call('Page.captureScreenshot',{format:'png'});
  await writeFile(join(process.env.LS_OBSERVATION_SHOTS,prefix+'-'+stage+'.png'),Buffer.from(data,'base64'));
 };
 return {obs,point,mouse,gesture,click,capture};
}
