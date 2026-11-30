import {test} from 'node:test';import assert from 'node:assert/strict';import {qrMatrix} from '../qr.mjs';
// A separate, read-only Version-4/L/mask-0 decoder. It reads the QR standard
// layout and validates all Reed-Solomon syndromes, not the encoder's internals.
export function decodeV4(matrix){
 assert.equal(matrix.length,33);const n=33;
 const reserved=(x,y)=>x===6||y===6||(x<=8&&y<=8)||(x>=25&&y<=8)||(x<=8&&y>=25)||(x>=24&&x<=28&&y>=24&&y<=28);
 let bits=[],up=true;for(let right=n-1;right>=1;right-=2){if(right===6)right--;for(let j=0;j<n;j++){const y=up?n-1-j:j;for(const x of [right,right-1])if(!reserved(x,y))bits.push(Number(matrix[y][x])^Number((x+y)%2===0));}up=!up;}
 const bytes=[];for(let i=0;i<800;i+=8)bytes.push(bits.slice(i,i+8).reduce((a,b)=>2*a+b,0));
 const multiply=(a,b)=>{let p=0;for(let bit=0;bit<8;bit++){if(b&(1<<bit))p^=a;a=(a<<1)^((a&128)?0x11d:0);}return p;};
 let point=1;for(let root=0;root<20;root++){let syndrome=0;for(const b of bytes)syndrome=multiply(syndrome,point)^b;assert.equal(syndrome,0,'QR error-correction syndrome '+root);point=multiply(point,2);}
 let at=0;const read=n=>{let v=0;while(n--)v=(v<<1)|bits[at++];return v;};assert.equal(read(4),4);const count=read(8);assert.ok(count<=78);return new TextDecoder().decode(Uint8Array.from({length:count},()=>read(8)));
}
test('本地二维码独立解析与RS校验：大厅、邀请、极限容量与损坏拒绝',()=>{
 for(const value of ['http://192.168.43.1:8790/#','http://10.18.247.71:8790/#snake?room=ABC12345','http://10.18.247.71:8790/#undercover?room=ABC12345','a'.repeat(78)])assert.equal(decodeV4(qrMatrix(value)),value);
 const bad=qrMatrix('test');bad[32][32]=!bad[32][32];assert.throws(()=>decodeV4(bad));
});
