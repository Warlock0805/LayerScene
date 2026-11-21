// The tool composition runtime exposes typed arrays, but no native crypto or Buffer.
export function sha256Bytes(input){
 const k=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
 const h=new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
 const bytes=new Uint8Array(Math.ceil((input.length+9)/64)*64),words=new Uint32Array(64);
 const view=new DataView(bytes.buffer),length=8*input.length;
 bytes.set(input);bytes[input.length]=128;
 view.setUint32(bytes.length-8,Math.floor(length/0x100000000));view.setUint32(bytes.length-4,length);
 const rotate=(word,bits)=>(word>>>bits)|(word<<(32-bits));
 for(let offset=0;offset<bytes.length;offset+=64){
  for(let i=0;i<16;i++)words[i]=view.getUint32(offset+i*4);
  for(let i=16;i<64;i++){
   const a=words[i-15],b=words[i-2];
   words[i]=words[i-16]+(rotate(a,7)^rotate(a,18)^(a>>>3))+words[i-7]+(rotate(b,17)^rotate(b,19)^(b>>>10));
  }
  let [a,b,c,d,e,f,g,last]=h;
  for(let i=0;i<64;i++){
   const t1=last+(rotate(e,6)^rotate(e,11)^rotate(e,25))+((e&f)^(~e&g))+k[i]+words[i];
   const t2=(rotate(a,2)^rotate(a,13)^rotate(a,22))+((a&b)^(a&c)^(b&c));
   last=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0;
  }
  h[0]+=a;h[1]+=b;h[2]+=c;h[3]+=d;h[4]+=e;h[5]+=f;h[6]+=g;h[7]+=last;
 }
 return Array.from(h,word=>word.toString(16).padStart(8,'0')).join('');
}

export function utf8Bytes(text){
 const bytes=new Uint8Array(text.length*3);
 let offset=0;
 for(const char of text){
  const point=char.codePointAt(0);
  if(point<0x80)bytes[offset++]=point;
  else if(point<0x800){bytes[offset++]=0xc0|(point>>6);bytes[offset++]=0x80|(point&63);}
  else if(point<0x10000){bytes[offset++]=0xe0|(point>>12);bytes[offset++]=0x80|((point>>6)&63);bytes[offset++]=0x80|(point&63);}
  else{bytes[offset++]=0xf0|(point>>18);bytes[offset++]=0x80|((point>>12)&63);bytes[offset++]=0x80|((point>>6)&63);bytes[offset++]=0x80|(point&63);}
 }
 return bytes.subarray(0,offset);
}

export function base64Bytes(value){
 if(value.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(value))throw new Error('图片工具返回的 PNG 编码无效');
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/',lookup=new Uint8Array(128);
 for(let i=0;i<alphabet.length;i++)lookup[alphabet.charCodeAt(i)]=i;
 const padding=value.endsWith('==')?2:value.endsWith('=')?1:0;
 const bytes=new Uint8Array(value.length*3/4-padding);
 for(let i=0,offset=0;i<value.length;i+=4){
  const word=lookup[value.charCodeAt(i)]<<18|lookup[value.charCodeAt(i+1)]<<12|lookup[value.charCodeAt(i+2)]<<6|lookup[value.charCodeAt(i+3)];
  bytes[offset++]=word>>16;bytes[offset++]=word>>8;bytes[offset++]=word;
 }
 return bytes;
}
