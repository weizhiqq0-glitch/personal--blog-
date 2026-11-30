import {ambienceFixture,frameSample} from '../scripts/ambience-fixture.mjs';
import {writeFile} from 'node:fs/promises';import {join} from 'node:path';
const out=process.env.MOWU_UNIFIED_EVIDENCE;if(!out)throw Error('External evidence directory required');
const result={environment:'same Windows PC, Edge headless,1440x960, Vite development and in-memory SQLite; synthetic local sample, not physical-device FPS guarantee',samples:[]};
for(const baseline of [true,false]){
 const f=await ambienceFixture(baseline?{baselineRoot:join(out,'before')}:{});
 try{const s=await f.open({theme:'dark',realTime:true});try{
  await s.page.waitForTimeout(800);await s.page.screenshot({path:join(out,'screenshots',baseline?'performance-before.png':'performance-current.png')});const sceneCount=await s.page.locator('.sun-cycle').count();const idle=await frameSample(s.page);
  await s.page.mouse.move(200,240);await s.page.mouse.move(1250,800,{steps:35});await s.page.mouse.wheel(0,600);const interaction=await frameSample(s.page);
  const longTasks=await s.page.evaluate(()=>new Promise(resolve=>{const entries=[];const o=new PerformanceObserver(list=>entries.push(...list.getEntries().map(v=>({duration:v.duration,start:v.startTime}))));o.observe({type:'longtask'});window.scrollBy(0,-600);setTimeout(()=>{o.disconnect();resolve(entries);},1500);}));
  const hidden=await s.page.evaluate(async()=>{Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));await new Promise(r=>setTimeout(r,150));return [...document.querySelectorAll('.journal-ambience,.sun-cycle,.xiaotian-art')].flatMap(el=>el.getAnimations({subtree:true})).filter(a=>a.playState==='running').map(a=>a.animationName||'WebAnimation');});
  result.samples.push({kind:baseline?'before':'current',sceneCount,idle,interaction,longTasks,hiddenRunningAnimations:hidden,errors:s.failures});
 }finally{await s.context.close();}}finally{await f.close();}
}
await writeFile(join(out,'performance-comparison.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
