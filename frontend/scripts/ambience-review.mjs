import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {ambienceFixture,showReviewPage,frameSample} from './ambience-fixture.mjs';
const phase=process.argv[2];assert.ok(['before','after'].includes(phase));
const output=fileURLToPath(new URL('../../private/stage9/',import.meta.url)),folder=join(output,phase);
if(phase==='before')await assert.rejects(readFile(join(output,'before.json')),{code:'ENOENT'},'不能覆盖原始截图基线');
await mkdir(folder,{recursive:true});const fixture=await ambienceFixture({baselineApp:phase==='before'?process.env.BLOG_AMBIENCE_BASELINE_APP:undefined}),results=[];
try{
  for(const width of [320,390,820,1440])for(const theme of ['light','dark']){
    const {page,context,failures,requests,environmentNotices}=await fixture.open({width,theme});
    try{
      for(const view of ['home','list','detail','search']){
        await showReviewPage(page,view);await page.waitForTimeout(700);
        await page.evaluate(()=>document.fonts.ready);
        if(view==='detail')await page.locator('.article-body').evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
        else await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
        const bounds=await page.locator('.layout').boundingBox();
        const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
        assert.equal(overflow,false);assert.deepEqual(failures,[]);
        // Capture one representative instant. No animation time overrides in product code.
        await page.evaluate(()=>{
          let meteor=0;
          for(const animation of document.querySelector('.journal-ambience')?.getAnimations({subtree:true})||[]){
            const {duration,delay}=animation.effect.getTiming();animation.pause();
            animation.currentTime=animation.animationName==='ambience-streak'?delay+duration*(1+(meteor++===0?.035:.4)):12000;
          }
        });
        const name=width+'-'+theme+'-'+view;
        await page.screenshot({path:join(folder,name+'.png'),animations:'allow',caret:'hide',style:'.site-status { visibility:hidden!important; }'});
        if(phase==='after')await page.evaluate(()=>{
          for(const a of document.querySelector('.journal-ambience')?.getAnimations({subtree:true})||[])if(getComputedStyle(a.effect.target).animationPlayState==='running')a.play();
        });
        let performance=null;if(view==='home')performance=await frameSample(page);
        results.push({name,bounds,overflow,errors:[...failures],environmentNotices:[...environmentNotices],performance,apiRequests:requests.filter(p=>p.startsWith('/api/')).length});
        console.log(name);
      }
    }finally{await context.close();}
  }
  await writeFile(join(output,phase+'.json'),JSON.stringify(results,null,2));
}finally{await fixture.close();}
