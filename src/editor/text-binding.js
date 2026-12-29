// 识别时的分类保留在原始证据中。用户主动切换用途后，后续保存和交付均读人工选择。
export function textRoleChange(layer,role){
 return role!==undefined&&role!==(layer.role??'ordinary')?{manualTextRole:true}:{};
}
export function textClassification(layer){
 if(layer.manualTextRole)return layer.role==='value'?'variable':'fixed';
 return layer.restorationText?.classification;
}

// 明确的配置属性优先于按数值、用途或内容推断的规则。
export function declaredVariable(layer){
 const type=textClassification(layer);
 if(type==='fixed')return false;
 if(type==='variable'||layer.role==='value')return true;
}

export function variableText(layer){
 const declared=declaredVariable(layer);
 if(declared!=null)return declared;
 const value=String(layer.content??'').normalize('NFKC').trim();
 return /^[+×x]?\d[\d.,万亿%/]*$/.test(value)||/\d+:\d{2}/.test(value)||
  /倒计时|剩余时间/.test([layer.name,layer.purpose,value].join(' '))&&/\d/.test(value);
}
