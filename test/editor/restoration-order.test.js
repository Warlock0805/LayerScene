import {test} from 'node:test';
import assert from 'node:assert/strict';
import {suggestOrder} from '../../src/editor/restoration-order.js';

const source={width:1280,height:720};
const part=(id,name,referenceBBox,z)=>({row:{id,name},referenceBBox,z});

test('重叠分析保留人工层序，将导航放在底栏和角标之间，独立文字在前景',()=>{
 const selected=[
  part('C01','提醒角标',[110,590,144,623]),
  part('C02','底部导航栏',[0,615,1280,720]),
  part('C03','云山天幕',[0,0,1280,720]),
  part('C04','活动入口',[40,600,140,700],1),
  part('C05','选中外发光',[20,590,200,720],-1)
 ];
 const text=[{content:'活动',referenceBBox:[65,650,110,690]}];
 const changes=suggestOrder(selected,text,source);
 const values=Object.fromEntries(changes.map(c=>[c.componentId??'文字',c.to]));
 assert.deepEqual(Object.keys(values).sort(),['C01','C02','C03','文字']);
 assert.ok(values.C03<values.C02&&values.C02< -1);
 assert.ok(values.C01>1&&values.文字>1);
 assert.equal(selected[0].z,undefined);
 assert.equal(text[0].z,undefined);
});

test('接边、空观察框和手动同层冲突不自动改写',()=>{
 const selected=[
  part('C01','按钮',[0,0,10,10],5),part('C02','按钮',[0,0,8,8],5),
  part('C03','按钮',[10,0,20,20]),part('C04','未定位')
 ];
 assert.deepEqual(suggestOrder(selected,[],source),[]);
});
