import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compareComponents,compareRasters,mapBox} from '../../src/editor/component-differences.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';

const canvas={width:170,height:100},full=[0,0,170,100];
function picture(...rectangles){
 const bytes=Buffer.alloc(canvas.width*canvas.height*4);
 for(const [l,t,r,b,color] of rectangles)for(let y=t;y<b;y++)for(let x=l;x<r;x++)
  bytes.writeUInt32BE((color??(100+(x-l)*7+(y-t)*11)%255)*16777216+255,(y*canvas.width+x)*4);
 return bytes;
}

test('手动观察框叠加位移，多个选区的变化不连带重做背景，滤除小幅色差',()=>{
 const box=[105,58,125,78],moved=[125,58,145,78],icon=[7,7,23,23],still=[49,10,63,23];
 const items=[box,icon,still,full].map(box=>({box}));
 const result=compareRasters(canvas,picture(box,[...icon,140],[...still,110]),picture(moved,[...icon,40],[...still,115]),
  items,[[100,50,150,85],[5,5,25,25]]);
 assert.deepEqual(items.map(i=>i.kind),['move','appearance','same','same']);
 assert.deepEqual(items[0].nextBox,moved);assert.deepEqual(result.clusters,[]);
});

test('整图变化区分缩放、清除、新增、遮挡与无法唯一匹配的位移',()=>{
 const old=[12,10,32,30],larger=[12,10,42,40],removed=[80,68,95,84],added=[120,42,136,58];
 const items=[old,removed].map(box=>({box}));
 const result=compareRasters(canvas,picture([...old,100],[...removed,200]),picture([...larger,100],[...added,80]),items);
 assert.deepEqual(items.map(i=>i.kind),['resize','removed']);
 assert.deepEqual(items[0].nextBox,larger);assert.deepEqual(result.clusters,[added]);
 const same=[{box:old},{box:[13,10,33,30]}];
 compareRasters(canvas,picture(old),picture([...old,50]),same);
 assert.deepEqual(same.map(i=>i.kind),['review','review']);
 const ambiguous=[{box:old}];
 compareRasters(canvas,picture(old),picture([34,10,54,30],[12,32,32,52]),ambiguous);
 assert.equal(ambiguous[0].kind,'review');
});

test('高清版本按设计画布映射，宽高相差两像素的整图贴合边缘',()=>{
 const source={width:342,height:200},target={width:170,height:100};
 assert.deepEqual(mapBox([0,0,342,200],canvas,source,target),full);
 const items=[{box:full}];
 const result=compareComponents({canvas,source,target,from:solidPng(342,200,255),to:solidPng(170,100,255),items});
 assert.equal(result.changed,0);assert.equal(items[0].kind,'same');
});
