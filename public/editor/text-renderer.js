const textXml=value=>String(value).replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[c]));
const textGenericFonts=new Set(['serif','sans-serif','monospace','cursive','fantasy','system-ui','ui-serif','ui-sans-serif','ui-monospace','ui-rounded']);
// Escape a single font name as a CSS string, including backslashes and quotes.
const textFont=name=>textGenericFonts.has(name)?name:`"${name.replace(/\\/g,'\\\\').replace(/"/g,'\\"')}"`;
export async function observePageFonts(layout){
 await document.fonts?.ready;
 return layout.layers.filter(layer=>layer.type==='text').map(({id,style:{fontFamily}})=>({
  instanceId:id,fontFamily,available:fontAvailable(fontFamily),
 }));
}

export function fontAvailable(name){
  if(textGenericFonts.has(name))return true;
  const context=document.createElement('canvas').getContext('2d');
  const sample='mmmmmmmmlliWW0123456789 游戏界面';
  return ['monospace','serif','sans-serif'].some(fallback=>{
    context.font=`72px ${fallback}`;const baseline=context.measureText(sample).width;
    context.font=`72px ${textFont(name)},${fallback}`;return context.measureText(sample).width!==baseline;
  });
}
function textPresentation(layer){
  const s=layer.style;
  const container={display:'block',position:'relative',width:'100%',height:'100%',whiteSpace:'pre-wrap',overflowWrap:'anywhere',overflow:s.gradient||s.stroke?.width||s.shadow?'visible':'hidden',pointerEvents:'none',fontFamily:textFont(s.fontFamily),fontSize:`${s.fontSize}px`,textAlign:s.textAlign,fontWeight:s.fontWeight,lineHeight:s.lineHeight};
  const common={display:'block',width:'100%',height:'100%',whiteSpace:'inherit',overflowWrap:'inherit',overflow:'visible'};
  const passes=[];
  if(s.stroke?.width||s.shadow)passes.push({className:'text-outline',style:{...common,position:'absolute',left:'0',top:'0',color:s.stroke?.color??s.color,webkitTextStroke:s.stroke?`${s.stroke.width}px ${s.stroke.color}`:'0px transparent',textShadow:s.shadow?`${s.shadow.offsetX}px ${s.shadow.offsetY}px ${s.shadow.blur}px ${s.shadow.color}`:'none'}});
  // Paint fill last: text-shadow on a gradient-filled glyph otherwise obscures its fill.
  passes.push({className:'text-fill',style:{...common,position:'relative',color:s.gradient?'transparent':s.color,backgroundImage:s.gradient?`linear-gradient(${s.gradient.angle}deg, ${s.gradient.startColor}, ${s.gradient.endColor})`:'none',backgroundClip:s.gradient?'text':'border-box',webkitBackgroundClip:s.gradient?'text':'border-box',webkitTextFillColor:s.gradient?'transparent':s.color,webkitTextStroke:'0px transparent',textShadow:'none'}});
  return {container,passes};
}
export function renderTextContent(node,layer){
  const {container,passes}=textPresentation(layer);Object.assign(node.style,container);
  node.replaceChildren(...passes.map(pass=>{const span=document.createElement('span');span.className=pass.className;span.textContent=layer.content;Object.assign(span.style,pass.style);if(pass.className==='text-outline')span.setAttribute('aria-hidden','true');return span;}));
}
export function renderTextMarkup(layer){
  const css=style=>Object.entries(style).map(([key,value])=>`${key.replace(/[A-Z]/g,c=>'-'+c.toLowerCase()).replace(/^webkit-/,'-webkit-')}:${value}`).join(';');
  const {container,passes}=textPresentation(layer);
  return `<span class="text-content" style="${textXml(css(container))}">${passes.map(pass=>`<span class="${pass.className}"${pass.className==='text-outline'?' aria-hidden="true"':''} style="${textXml(css(pass.style))}">${textXml(layer.content)}</span>`).join('')}</span>`;
}
