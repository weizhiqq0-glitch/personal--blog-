// QR Model 2, fixed version 4 / error correction L, byte mode, mask 0.
// Local encoding only. Capacity is deliberately bounded to 78 UTF-8 bytes.
export function qrMatrix(text){
 const bytes=new TextEncoder().encode(text);if(bytes.length>78)throw Error('分享地址过长，使用复制链接');
 const bits=[];const push=(v,n)=>{for(let i=n-1;i>=0;i--)bits.push((v>>>i)&1);};push(4,4);push(bytes.length,8);for(const b of bytes)push(b,8);for(let i=0;i<4&&bits.length<640;i++)bits.push(0);while(bits.length%8)bits.push(0);
 const data=[];for(let i=0;i<bits.length;i+=8)data.push(bits.slice(i,i+8).reduce((v,b)=>v*2+b,0));for(let i=0;data.length<80;i++)data.push(i%2?0x11:0xec);
 const mul=(a,b)=>{let v=0;while(b){if(b&1)v^=a;a<<=1;if(a&256)a^=0x11d;b>>=1;}return v;};let generator=[1],power=1;
 for(let i=0;i<20;i++){const next=Array(generator.length+1).fill(0);for(let j=0;j<generator.length;j++){next[j]^=generator[j];next[j+1]^=mul(generator[j],power);}generator=next;power=mul(power,2);}
 const remainder=[...data,...Array(20).fill(0)];for(let i=0;i<data.length;i++){const v=remainder[i];for(let j=0;j<generator.length;j++)remainder[i+j]^=mul(generator[j],v);}const message=[...data,...remainder.slice(-20)];
 const n=33,m=Array.from({length:n},()=>Array(n).fill(false)),reserved=Array.from({length:n},()=>Array(n).fill(false));const set=(x,y,v)=>{if(x>=0&&x<n&&y>=0&&y<n){m[y][x]=!!v;reserved[y][x]=true;}};
 for(const [cx,cy]of [[3,3],[n-4,3],[3,n-4]])for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){const d=Math.max(Math.abs(dx),Math.abs(dy));set(cx+dx,cy+dy,d!==2&&d!==4);}
 for(let i=8;i<n-8;i++){set(6,i,i%2===0);set(i,6,i%2===0);}for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)set(26+dx,26+dy,Math.max(Math.abs(dx),Math.abs(dy))!==1);
 const format=()=>{const data=8;let rem=data;for(let i=0;i<10;i++)rem=(rem<<1)^((rem>>>9)*0x537);const value=((data<<10)|rem)^0x5412,b=i=>((value>>>i)&1)!==0;
  for(let i=0;i<=5;i++)set(8,i,b(i));set(8,7,b(6));set(8,8,b(7));set(7,8,b(8));for(let i=9;i<15;i++)set(14-i,8,b(i));for(let i=0;i<8;i++)set(n-1-i,8,b(i));for(let i=8;i<15;i++)set(8,n-15+i,b(i));set(8,n-8,true);
 };format();let index=0,up=true;
 for(let right=n-1;right>=1;right-=2){if(right===6)right--;for(let vertical=0;vertical<n;vertical++){const y=up?n-1-vertical:vertical;for(let j=0;j<2;j++){const x=right-j;if(!reserved[y][x]){const b=index<message.length*8?((message[index>>>3]>>>(7-(index&7)))&1):0;index++;m[y][x]=!!(b^((x+y)%2===0?1:0));}}}up=!up;}format();return m;
}
export function qrSvg(text){const m=qrMatrix(text),n=m.length;return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n+8} ${n+8}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path fill="#152030" d="${m.flatMap((row,y)=>row.flatMap((on,x)=>on?[`M${x+4} ${y+4}h1v1h-1z`]:[])).join('')}"/></svg>`;}
