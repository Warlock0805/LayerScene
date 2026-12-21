export const manualRevisionFeature='manual-revision-v1';
export const legacyFeatures=['instance-grayscale-v1','recolor-v1','recolor-v2'];
export const projectFeatures=[...legacyFeatures,manualRevisionFeature];

export function supportsProject({schemaVersion=1,requiredFeatures=[]},supported=projectFeatures){
 return schemaVersion===1&&Array.isArray(requiredFeatures)&&Array.isArray(supported)&&
  requiredFeatures.every(feature=>projectFeatures.includes(feature)&&supported.includes(feature));
}
