// 裁边只改变贴图的显示框。原实例的锚点和点击范围以裁后尺寸为单位，随用户移动、缩放和旋转。
export function croppedFrame(before,width,height,dx,dy){
 const frame=before.trimFrame??{x:0,y:0,width:1,height:1};
 const originalClip=before.trimFrame?frame.clip:before.clip&&{
  x:before.clip.x/before.width,y:before.clip.y/before.height,width:before.clip.width/before.width,height:before.clip.height/before.height
 };
 return {x:(frame.x*before.width-dx)/width,y:(frame.y*before.height-dy)/height,
  width:frame.width*before.width/width,height:frame.height*before.height/height,...(originalClip?{clip:originalClip}:{})};
}

export function anchorLayer(layer){
 const frame=layer.trimFrame;
 if(!frame)return layer;
 const width=frame.width*layer.width,height=frame.height*layer.height;
 const dx=frame.x*layer.width+(width-layer.width)/2,dy=frame.y*layer.height+(height-layer.height)/2;
 const angle=(layer.rotation??0)*Math.PI/180,cos=Math.cos(angle),sin=Math.sin(angle);
 const x=layer.x+(layer.width-width)/2+cos*dx-sin*dy;
 const y=layer.y+(layer.height-height)/2+sin*dx+cos*dy;
 const clip=frame.clip&&{x:frame.clip.x*width,y:frame.clip.y*height,width:frame.clip.width*width,height:frame.clip.height*height};
 const {trimFrame,...original}=layer;
 return {...original,x,y,width,height,clip};
}

export function controlBounds(layer){
 const {x,y,width,height,rotation=0,clip}=anchorLayer(layer);
 return {x,y,width,height,rotation,clip};
}
