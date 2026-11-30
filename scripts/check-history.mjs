import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';import {readFile} from 'node:fs/promises';import {resolve,dirname,join} from 'node:path';import {fileURLToPath} from 'node:url';
export const canonical=value=>JSON.stringify(value,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b,'en'))):v);
export const digest=value=>createHash('sha256').update(typeof value==='string'?value:canonical(value)).digest('hex');
export function verifyArchive(archive,baseline){
 if(!Array.isArray(archive)||!Array.isArray(baseline))throw Error('Archive must be an array');
 const ids=new Set();let previous='GENESIS',lastTime=-Infinity;
 for(const event of archive){const {hash,...body}=event;if(typeof event.id!=='string'||!event.id||ids.has(event.id))throw Error('Duplicate or invalid archive ID');
  if(event.previous!==previous||digest(body)!==hash)throw Error('Broken archive hash chain');
  const time=Date.parse(event.archivedAt);if(!Number.isFinite(time)||time<lastTime||time>Date.now()+300000)throw Error('Invalid archive time');if(event.type==='correction'&&!ids.has(event.corrects))throw Error('Unknown corrected event');
  ids.add(event.id);
  previous=hash;lastTime=time;
 }
 if(archive.length<baseline.length)throw Error('Archived events were deleted');
 for(let i=0;i<baseline.length;i++)if(canonical(archive[i])!==canonical(baseline[i]))throw Error('Archived event modified or reordered: '+baseline[i].id);
 return {events:archive.length,baseline:baseline.length,head:previous};
}
export async function check({root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),trusted}={}){
 const archive=JSON.parse(await readFile(join(root,'frontend/src/history-archive.json'),'utf8'));
 const pin=JSON.parse(await readFile(join(root,'frontend/src/history-pin.json'),'utf8'));
 const baseline=trusted?JSON.parse(await readFile(trusted,'utf8')):archive.slice(0,pin.count);
 // Check both the checkout and its predecessor: CI builds a committed candidate,
 // so checking HEAD alone would compare a rewritten archive with itself.
 for(const ref of ['HEAD','HEAD^']){
  let publishedBaseline=null;try{publishedBaseline=JSON.parse(execFileSync('git',['show',ref+':frontend/src/history-archive.json'],{cwd:root,stdio:['ignore','pipe','ignore']}).toString());}catch{/* First archive has no predecessor; release still requires its independent copy. */}
  if(publishedBaseline)verifyArchive(archive,publishedBaseline);
 }
 if(process.env.CI&& !trusted){try{execFileSync('git',['rev-parse','HEAD^'],{cwd:root,stdio:'ignore'});}catch{throw Error('History gate requires checkout fetch-depth >= 2 in CI');}}
 const result=verifyArchive(archive,baseline);if(digest(archive.slice(0,pin.count))!==pin.digest)throw Error('Pinned archive prefix changed');
 for(const event of archive)for(const resource of event.resources||[]){if(!/^history\/[a-z0-9-]+\.png$/.test(resource.path))throw Error('Invalid archived resource path');const b=await readFile(join(root,'frontend/public',resource.path));if(createHash('sha256').update(b).digest('hex')!==resource.sha256)throw Error('Archived image modified: '+resource.path);}
 return {...result,trustedIndependentBaseline:!!trusted};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){const trusted=process.argv.find(x=>x.startsWith('--trusted='))?.slice(10);if(process.argv.includes('--release')&&!trusted)throw Error('Release requires independently retained trusted archive path');console.log(await check({trusted}));}
