import {fullBar} from './restoration-details.js';
import {fillIssue,fillSpec} from './progress-fill.js';

const inside=(b,outer)=>outer&&b?.every((v,i)=>i<2?v>=outer[i]:v<=outer[i]);
const position=(list,row)=>list.observations.find(item=>item.componentId===row.id);

export function legacyBars(list){
 const rows=list.rows.filter(row=>row.outputType==='透明PNG');
 const tracks=rows.filter(row=>/槽|(?:^|-)(?:track|trough)$/.test(row.name+' '+row.englishName));
 const items=[];
 for(const row of rows){
  const item=position(list,row);
  if(!item?.fill&&!item?.fillBounds&&!/(?:^|-)fill$/.test(row.englishName)&&
    !/填充|血量$|经验条$|血条$|进度条$/.test(row.name))continue;
  const possible=tracks.filter(track=>row!==track&&inside(item?.referenceBBox,position(list,track)?.referenceBBox));
  const track=item?.fill?rows.find(r=>r.englishName===item.fill.track):possible.length===1?possible[0]:null;
  const full=!!item?.fill&&!item.question;
  items.push({id:row.id,name:row.name,key:row.englishName,trackId:track?.id,trackBox:track&&position(list,track)?.referenceBBox,
   visibleBBox:(item?.progress??item?.instanceDetails?.[0]?.progress??{visibleBBox:item?.referenceBBox}).visibleBBox,referenceBBox:full?item.referenceBBox:item?.fillBounds,
   progress:item?.progress,fill:item?.fill,status:full?'full':'review',
   reason:item?.question??(full?'已有满条规格':!item?'缺少亮段位置':!track?possible.length?'底槽依据冲突':'缺少匹配底槽':'请核对底槽内沿与两端')});
 }
 return items;
}

export function applyBarChanges(list,items,changes,inheritance,key,error){
 const rows=list.rows.slice(),observations=list.observations.slice(),keys=[];
 for(const change of changes){
  const item=items.find(i=>i.id===change?.id);
  if(item?.status!=='review'||keys.includes(item.key)||!item.trackId||change.trackId!==item.trackId)
   throw error('所选范围重复、已是满条或缺少可核对的底槽。');
  const index=observations.findIndex(o=>o.componentId===item.id);
  const previous=observations[index],track=rows.find(r=>r.id===item.trackId);
  const {referenceBBox:b,fill,progress,repeatBoxes=[],instanceDetails}=change;
  const single=!previous?.repeatBoxes?.length;
  const valid=box=>Array.isArray(box)&&box.length===4&&box.every(Number.isInteger)&&box[0]<box[2]&&box[1]<box[3];
  if(!previous||!Array.isArray(repeatBoxes)||repeatBoxes.length!==(previous.repeatBoxes?.length??0)||
    ![b,...repeatBoxes].every(valid)||fill?.track!==track.englishName||
    !single&&(!Array.isArray(instanceDetails)||instanceDetails.length!==repeatBoxes.length+1))
   throw error(item.id+' 请逐项核对填充两端、亮段与底槽。');
  const clean=state=>({direction:state?.direction,value:state?.value,visibleBBox:state?.visibleBBox});
  const {fillBounds,question,progress:oldProgress,...rest}=previous;
  const next={...rest,referenceBBox:b,fill:{track:fill.track,ends:fill.ends,texture:fill.texture,basis:fill.basis}};
  if(single){
   next.progress=clean(progress);
   if(next.instanceDetails)next.instanceDetails=next.instanceDetails.map(({progress,...detail})=>detail);
  }else{
   next.repeatBoxes=repeatBoxes;
   next.instanceDetails=instanceDetails.map((detail,i)=>({...previous.instanceDetails?.[i],progress:clean(detail?.progress)}));
  }
  const issue=fillIssue(next,rows,observations);
  if(issue)throw error(item.id+' '+issue);
  const rowIndex=rows.findIndex(r=>r.id===item.id);
  const includes=fillSpec(next),excludes='底槽、外框、文字、独立标记及其他组件';
  rows[rowIndex]={...rows[rowIndex],description:'包含'+includes+'；不包含'+excludes};
  observations[index]={...next,includes,excludes,evidence:fill.basis};
  const link=inheritance.items.find(m=>m.key===item.key);
  const {asset}=link;
  delete link.asset;
  // 旧稿按可见段或历史推算框摆放。只用旧框分离人工偏移，满条位置始终来自本次实测。
  if(link.layerId){
   const layer=inheritance.layout?.layers.find(l=>l.id===link.layerId);
   link.previousBarBox=previous.referenceBBox;
   if(previous.repeatBoxes?.length)link.repeatBoxes=previous.repeatBoxes;
   if(layer?.clip){
    const old=list.rows.map(row=>({row,...position(list,row)})).filter(o=>o.referenceBBox);
    link.previousBarBox=fillBounds??fullBar({row:list.rows[rowIndex],...previous},old)??previous.referenceBBox;
   }
  }
  Object.assign(link,{referenceAsset:asset,referenceBBox:b,kind:'appearance',action:'generate',recognitionId:key,manual:true});
  keys.push(item.key);
 }
 return {...list,rows,observations,inheritance:{...inheritance,key,
  barReview:{keys,revisionId:list.id,listSha256:list.listSha256,observationVersion:list.observationVersion}}};
}
