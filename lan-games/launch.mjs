import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline/promises';
import {stdin,stdout} from 'node:process';
import {createServer as pipeServer,connect} from 'node:net';
import {randomBytes} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {startLanServer,addresses} from './server.mjs';


const base=dirname(fileURLToPath(import.meta.url)),stateDir=join(base,'.runtime'),stateFile=join(stateDir,'active.json');
await mkdir(stateDir,{recursive:true});
const rl=createInterface({input:stdin,output:stdout});let service,pipe,closing=false;const children=[];
async function stop(){if(closing)return;closing=true;if(!service&&!pipe){rl.close();return;}for(const child of children)child.kill();await service?.stop();if(pipe)await new Promise(r=>pipe.close(r));await writeFile(stateFile,JSON.stringify({stopped:true}));rl.close();console.log('本任务局域网服务已停止，房间已清空。');}
try{
 let old;try{old=JSON.parse(await readFile(stateFile,'utf8'));}catch{}
 if(old?.pipe){const alive=await new Promise(r=>{const s=connect(old.pipe);s.once('connect',()=>{s.end();r(true);});s.once('error',()=>r(false));});if(alive)throw Error('本启动包已有服务运行。请先双击停止入口，不会关闭其他Node进程。');}
 const ips=addresses();console.log('\nMOWU 局域网游戏 · 不连接生产数据库或云房间\n0. 仅本机 127.0.0.1');ips.forEach((x,i)=>console.log(`${i+1}. ${x.name} — ${x.address}${/vmware|virtual|vpn|veth/i.test(x.name)?'（虚拟网卡，通常不要选）':''}`));
 const argHost=process.argv.find(x=>x.startsWith('--host='))?.slice(7);const recommended=ips.filter(x=>!/vmware|virtual|vpn|veth/i.test(x.name));const defaultIndex=recommended.length===1?ips.indexOf(recommended[0])+1:0;const index=argHost?null:Number(await rl.question('选择网卡编号（其他设备请选真实Wi-Fi/有线，回车使用推荐）：')||String(defaultIndex));const host=argHost||(index===0?'127.0.0.1':ips[index-1]?.address);if(!host)throw Error('网卡选择无效');
 const value=process.argv.find(x=>x.startsWith('--port='))?.slice(7)??await rl.question('端口（默认8790）：');const port=Number(value||8790);if(!Number.isInteger(port)||port<1024||port>65535)throw Error('请选择1024—65535端口。');
 const games=[];
 service=await startLanServer({host,port,games});
 const secret=randomBytes(24).toString('hex'),pipeName=process.platform==='win32'?`\\\\.\\pipe\\mowu-lan-${secret}`:join(stateDir,'control-'+secret+'.sock');
 pipe=pipeServer(socket=>{socket.setEncoding('utf8');socket.once('data',async data=>{if(data.trim()!==secret){socket.end('denied');return;}socket.end('stopping');await stop();});});await new Promise((resolve,reject)=>{pipe.once('error',reject);pipe.listen(pipeName,resolve);});await writeFile(stateFile,JSON.stringify({pipe:pipeName,secret,pid:process.pid,host,port}));
 console.log(`\n游戏地址：http://${host}:${port}/\n请复制此地址给同网设备。${host==='127.0.0.1'?'当前仅本机，其他设备无法连接。':''}\n保持此窗口运行；输入q回车、Ctrl+C或双击“停止局域网游戏.cmd”停止。`);
 if(!process.argv.includes('--no-open')){const url='http://'+host+':'+port+'/';const opener=process.platform==='win32'?spawn('explorer.exe',[url],{windowsHide:true,stdio:'ignore'}):null;opener?.on('error',()=>console.log('未能自动打开浏览器，请打开上方地址'));opener?.unref();}
 console.log('不自动改防火墙。若Windows提示网络访问，只有信任当前网络时才手动允许“专用网络”的此端口；不要勾公用网络或开放公网。');
 rl.on('line',line=>{if(line.trim().toLowerCase()==='q')void stop();});for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>void stop());
}catch(e){console.error(e.code==='EADDRINUSE'?'端口已占用，请重新启动并选择其他端口；不会终止占用端口的进程。':e.message);await stop();process.exitCode=1;}
