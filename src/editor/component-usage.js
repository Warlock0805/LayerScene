import {readUsage} from './component-meter.js';

const count=n=>Number.isSafeInteger(n)&&n>=0?n:null;
const sum=values=>values.includes(null)?null:values.reduce((a,b)=>a+b,0);
const span=rows=>{
 const valid=rows.filter(row=>row?.startedAtMs>0&&row.finishedAtMs>=row.startedAtMs);
 if(!valid.length)return {};
 const startedAtMs=Math.min(...valid.map(s=>s.startedAtMs)),finishedAtMs=Math.max(...valid.map(s=>s.finishedAtMs));
 return {startedAtMs,finishedAtMs,durationMs:finishedAtMs-startedAtMs};
};

function component(member,componentId){
 const stages=member.stages??[];
 const reserved=sum(stages.map(s=>count(s.usage?.reserved)));
 const receipts=sum(stages.map(s=>count(s.usage?.receipts)));
 const qualified=(member.status??member.qualification)==='qualified';
 const firstPass=reserved===null||receipts===null||!reserved?null:qualified&&reserved===1&&receipts===1;
 return {componentId,reserved,receipts,qualified,firstPass,durationMs:null,
  unknown:reserved==null||receipts==null?null:Math.max(0,reserved-receipts),...span(stages.map(s=>s.usage))};
}

function total(records,qualified){
 const have=records.length>0;
 const field=name=>have?sum(records.map(r=>r[name])):null;
 const input=field('input'),cachedInput=field('cachedInput'),output=field('output');
 const total=have?input+output:null;
 // 入口到收尾间的区间不包含委派前后或其他失去计量的模型轮次。
 return {coverage:have?'partial':'unknown',toolCalls:have?new Set(records.flatMap(r=>r.calls)).size:null,
  tokens:{input,cachedInput,uncachedInput:have?input-cachedInput:null,output,total,averagePerQualified:null,
   observedPerQualified:have&&qualified?total/qualified:null}};
}

function externallyConfirmed(records,run){
 // 单据计数与服务侧证据分开。只匹配宿主明确完成、图像摘要与唯一账本回执一致的调用。
 const attempts=new Map(),generations=new Map(),matched=new Set();
 for(const m of run.members)for(const s of m.stages??[])for(const image of s.usage?.images??[]){
  const seen=attempts.get(image.sha256);
  attempts.set(image.sha256,seen!==undefined&&seen!==image.attemptId?null:image.attemptId);
 }
 for(const record of records)for(const [generation,sha] of record.images){
  const id=attempts.get(sha);
  if(id&&(record.role!=='alpha'||record.attemptId===id)){
   const seen=generations.get(generation);
   generations.set(generation,seen!==undefined&&seen!==id?null:id);
  }
 }
 for(const id of generations.values())if(id)matched.add(id);
 const covered=run.members.filter(m=>(m.status??m.qualification)==='qualified'&&
  (m.stages??[]).some(stage=>stage.status==='done'&&matched.has(stage.attemptId))).length;
 return {count:matched.size,covered};
}

export async function componentUsage(run,options={}){
 const {summary={},members=[],target={}}=run??{};
 const evidence=summary.call_evidence??{};
 const reserved=count(summary.reserved_calls),receipts=count(evidence.recorded_return_receipts);
 const components=members.map((m,i)=>component(m,m.componentId??target.componentIds?.[i]??m.row?.['组件编号']));
 const qualified=components.filter(c=>c.qualified).length;
 const attempted=components.filter(c=>c.reserved>0);
 const firstPass=components.some(c=>c.reserved===null||c.reserved>0&&c.receipts===null)?null:
  attempted.filter(c=>c.firstPass).length;
 let records=[];
 try{
  const seen=new Set();
  const samples=run.authorityError?[]:await readUsage(run,options);
  for(const sample of samples){
   for(const id of sample.responses){
    if(seen.has(id))throw Error('重叠区间');
    seen.add(id);
   }
  }
  records=samples;
 }catch{ /* 原账本展示不依赖可选的会话计量。 */ }
 const verified=externallyConfirmed(records,run);
 const actualLowerBound=Math.max(verified.count,count(evidence.externally_confirmed_return_lower_bound)??0);
 const roles=['main','image','alpha'].map(role=>({role,...total(records.filter(r=>r.role===role),verified.covered)}));
 return {reserved,actual:count(summary.actual_calls)??(reserved!==null&&reserved===verified.count?verified.count:null),
  actualLowerBound,receipts,unknown:count(evidence.unknown_dispatch_calls),qualified,firstPass,
  firstPassRate:attempted.length&&firstPass!==null?firstPass/attempted.length:null,
  durationMs:span(components).durationMs??null,durationBasis:'verified-file-span',
  ...total(records,verified.covered),roles,components,
  reason:(run.authorityError?'原任务待核对，以下采用上次已验证的账本快照。':records.length?
    '已记录区间内核实 '+verified.covered+' 件合格交付。未覆盖的模型轮次和生图服务用量未知。':
    '缺少可归属的宿主计量或区间边界不完整，工具次数与 Token 未知。')+
   '制作时间取冻结输入至阶段进度文件的时间跨度，含等待。'};
}
