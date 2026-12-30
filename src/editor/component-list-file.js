import {isDeepStrictEqual} from 'node:util';

const columns=['id','name','description','outputType','englishName'];
const header=['组件编号','组件名称','组件描述','输出类型','组件英文名'];
const decodeText=new TextDecoder('utf-8',{fatal:true});
const text=(value,max)=>typeof value==='string'&&value.trim().length>0&&value.length<=max;

function columnsOf(line){
 if(!line.startsWith('|')||!line.endsWith('|'))return [];
 const cells=[''];
 for(let index=1;index<line.length-1;index++){
  const char=line[index];
  if(char==='\\'&&line[index+1]==='|'&&index+1<line.length-1){cells[cells.length-1]+='|';index++;}
  else if(char==='|')cells.push('');
  else cells[cells.length-1]+=char;
 }
 return cells.map(cell=>cell.trim());
}

export function componentMarkdown(rows){
 const lines=[header,header.map(()=>'---'),...rows.map(row=>columns.map(key=>row[key].replaceAll('|','\\|')))];
 return lines.map(values=>'| '+values.join(' | ')+' |\n').join('');
}

export function readRows(service,bytes){
 let markdown;
 try{markdown=decodeText.decode(bytes);}catch{throw service.editError('权威组件清单须为 UTF-8 Markdown');}
 const lines=markdown.trim().split(/\r?\n/).map(line=>line.trim());
 const [head,separator,...body]=lines.map(columnsOf);
 if(lines.length>202||/[\p{Cf}]/u.test(markdown)||markdown.includes('```')||/<!--|-->/.test(markdown)||
    !isDeepStrictEqual(head,header)||separator?.length!==5||!separator.every(value=>/^:?-{3,}:?$/.test(value)))
  throw service.editError('权威组件清单须使用原 skill 的固定五列 Markdown 表格');
 const names=new Set();
 return body.map((values,index)=>{
  const [id,name,description,outputType,englishName]=values;
  if(values.length!==5||id!==`C${String(index+1).padStart(2,'0')}`||!text(name,80)||!text(description,1000)||
   !['透明PNG','单图','白底组件','黑底组件'].includes(outputType)||!/^([a-z0-9]+)(-[a-z0-9]+)*$/.test(englishName)||names.has(englishName))
   throw service.editError(`权威组件清单第 ${index+1} 行无效，请运行原 skill 的 validate-list`);
  names.add(englishName);
  return Object.fromEntries(columns.map((key,i)=>[key,values[i]]));
 });
}
