import {radialDirection} from './progress-fill.js';
export const manualRevisionFeature='manual-revision-v1';
export const legacyFeatures=['instance-grayscale-v1','recolor-v1','recolor-v2'];
export const layerFrameFeature='layer-frames-v1',controlStateFeature='control-state-v1';
export const projectFeatures=[...legacyFeatures,manualRevisionFeature,layerFrameFeature,controlStateFeature];

export function layerFeatures(layers){
 const features=[];
 if(layers.some(l=>l.trimFrame||l.progress?.sector||l.progress?.fullFrame||radialDirection(l.progress?.direction)))features.push(layerFrameFeature);
 if(layers.some(l=>l.presentation?.state))features.push(controlStateFeature);
 return features;
}

export function layerCapabilities(layers){
 const requiredFeatures=layerFeatures(layers);
 return requiredFeatures.length?{requiredFeatures}:{};
}

export function addedLayerFeatures(project){
 const used=new Set();
 for(const page of project.pages){
  for(const name of layerFeatures(page.instances??[]))used.add(name);
  for(const node of page.imageVersionCanvas?.nodes??[]){
   for(const name of node.requiredFeatures??[])used.add(name);
  }
 }
 for(const list of project.canvasComponentLists??[]){
  const states=[...(list.observations??[]),...(list.seriesReview??[])].flatMap(o=>[o,...(o.instanceDetails??[])]);
  for(const name of layerFeatures([...states,...(list.ordinaryTexts??[])].filter(Boolean)))used.add(name);
 }
 return [layerFrameFeature,controlStateFeature].filter(name=>used.has(name)&&!project.requiredFeatures?.includes(name));
}

export function supportsProject({schemaVersion=1,requiredFeatures=[]},supported=projectFeatures){
 return schemaVersion===1&&Array.isArray(requiredFeatures)&&Array.isArray(supported)&&
  requiredFeatures.every(feature=>projectFeatures.includes(feature)&&supported.includes(feature));
}
