import metadata from '../../package.json' with {type:'json'};
import {fileURLToPath} from 'node:url';

export const releaseVersion=metadata.layersceneRelease?metadata.version:null;
export const installationRoot=new URL(releaseVersion?'../../../':'../../',import.meta.url);
export const pluginRoot=new URL(releaseVersion?'./':'plugins/layerscene/',installationRoot);
export const bundledPython=releaseVersion?fileURLToPath(new URL('runtime/python/python.exe',pluginRoot)):null;
export const launchModule=new URL('editor-launch.mjs',pluginRoot);
