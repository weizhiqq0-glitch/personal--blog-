import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ambienceFixture,showReviewPage} from '../scripts/ambience-fixture.mjs';

test('昼夜留白氛围：真实本地页面、主题、无障碍与暂停恢复',async t=>{
  const fixture=await ambienceFixture();t.after(()=>fixture.close());
  async function check(options,fn){const state=await fixture.open(options);try{await fn(state);assert.deepEqual(state.failures,[]);if(state.environmentNotices.length)console.log('隔离环境记录：'+JSON.stringify(state.environmentNotices));}finally{await state.context.close();}}
  const active=page=>page.locator('.journal-ambience').evaluate(root=>root.getAnimations({subtree:true}).filter(a=>a.playState==='running'&&a.animationName).map(a=>a.animationName));
  async function settled(page){await page.waitForTimeout(800);}
  async function hit(page,locator){
    await locator.scrollIntoViewIfNeeded();
    assert.equal(await locator.evaluate(el=>{const r=el.getBoundingClientRect(),target=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return el.contains(target);}),true,'交互/阅读目标不能被动画遮挡');
  }
  await t.test('四宽度昼夜数量、留白边界、内容页与搜索保持可读',async()=>{
    for(const width of [320,390,820,1440])for(const theme of ['light','dark'])await check({width,theme},async({page})=>{
      await settled(page);assert.equal(await page.locator('.journal-ambience').getAttribute('aria-hidden'),'true');
      const animations=await active(page);
      assert.equal(animations.length,theme==='light'?(width<=520?6:14):(width<=520?1:2));
      assert.ok(animations.every(name=>theme==='light'?['ambience-fall','ambience-sway','branch-sway'].includes(name):name==='ambience-streak'));
      if(theme==='dark')assert.equal(await page.locator('.ambience-night').evaluate(mode=>{
        return [...mode.querySelectorAll('.ambience-streak')].filter(el=>getComputedStyle(el).display!=='none').every(el=>{
          const animation=el.getAnimations()[0],time=animation.currentTime,{duration,delay}=animation.effect.getTiming();
          animation.pause();animation.currentTime=delay+duration*1.035;
          const r=el.getBoundingClientRect(),clip=el.parentElement.getBoundingClientRect();
          const visible=Number(getComputedStyle(el).opacity)>.1&&r.left<clip.right&&r.right>clip.left&&r.top<clip.bottom&&r.bottom>clip.top;
          animation.currentTime=time;animation.play();return visible;
        });
      }),true,'流星光尾在窄屏也应有可见轨迹，不能被完全裁掉');
      for(const view of ['home','list','detail','search']){
        await showReviewPage(page,view);
        const safe=await page.locator('.journal-ambience').evaluate(root=>{
          const layout=document.querySelector('.layout').getBoundingClientRect();
          return getComputedStyle(root).pointerEvents==='none'&&Number(getComputedStyle(root).zIndex)<Number(getComputedStyle(document.querySelector('.layout')).zIndex)&&[...root.querySelectorAll('.ambience-rail')].every(rail=>{
            const r=rail.getBoundingClientRect();return r.right<=layout.left||r.left>=layout.right;
          });
        });assert.equal(safe,true,'动画必须裁切在正文左右的留白中');
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        await hit(page,page.locator(view==='home'?'.hero-copy h1':view==='list'?'.archive-row':view==='detail'?'.article-body':'.site-search input').first());
      }
    });
  });
  await t.test('登录、设置、圆盘、文章、评论、搜索和猫入口仍能操作',async()=>{
    for(const theme of ['light','dark'])await check({width:390,theme},async({page})=>{
      await page.getByRole('button',{name:'登录',exact:true}).click();await page.locator('.auth-dialog[open]').waitFor();await page.keyboard.press('Escape');
      await page.getByRole('button',{name:'展开用户设置',exact:true}).click();await page.locator('.settings-overlay[open]').waitFor();await page.keyboard.press('Escape');
      await page.getByRole('button',{name:'打开圆盘导航',exact:true}).click();await page.locator('.wheel-dialog[open]').waitFor();await page.getByRole('link',{name:'搜索',exact:true}).last().click();await page.locator('.wheel-dialog').waitFor({state:'detached'});
      await page.locator('.site-search input[type=search]').fill('留白');await page.locator('.site-search-result h3 button').click();await page.locator('.reading-page').waitFor();
      await hit(page,page.locator('.comment p'));await page.getByRole('button',{name:'← 返回文章列表',exact:true}).click();await page.locator('.hero-card').waitFor();
      await page.getByRole('button',{name:'唤醒看板猫 ✦',exact:true}).click();await page.locator('.pet-frame').waitFor();await page.getByRole('button',{name:'收起看板猫 ×',exact:true}).click();assert.equal(await page.locator('.pet-frame').count(),0);
    });
  });
  await t.test('手动切换交叉淡入，快速切换、刷新及路由不残留旧图层',async()=>{
    await check({},async({page})=>{
      await page.getByLabel('主题模式',{exact:true}).selectOption('dark');await settled(page);
      assert.equal(await page.locator('.journal-ambience').getAttribute('data-night'),'true');
      assert.equal(await page.locator('.ambience-day').evaluate(el=>getComputedStyle(el).opacity),'0');
      assert.equal(await page.locator('.ambience-night').evaluate(el=>getComputedStyle(el).opacity),'1');
      assert.deepEqual(await active(page),['ambience-streak','ambience-streak']);
      for(const theme of ['light','dark','light','dark'])await page.getByLabel('主题模式',{exact:true}).selectOption(theme);
      await settled(page);await page.reload();await page.locator('.journal.dark').waitFor();
      for(const view of ['list','detail','search','home']){await showReviewPage(page,view);assert.equal(await page.locator('.journal-ambience[data-night=true]').count(),1);}
      await page.getByLabel('主题模式',{exact:true}).selectOption('light');await settled(page);assert.equal((await active(page)).length,14);
    });
  });
  await t.test('沿用现有6/18点自动主题，系统配色变化不覆盖原有选择',async()=>{
    await check({theme:'auto'},async({page})=>{
      assert.equal(await page.locator('.journal-ambience').getAttribute('data-night'),'false');
      await page.emulateMedia({colorScheme:'dark'});assert.equal(await page.locator('.journal-ambience').getAttribute('data-night'),'false');
      await page.clock.setFixedTime(new Date('2026-11-08T18:00:01+08:00'));await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await page.locator('.journal.dark').waitFor();
      assert.equal(await page.locator('.journal-ambience').getAttribute('data-night'),'true');
      await page.clock.setFixedTime(new Date('2026-11-09T06:00:01+08:00'));await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await page.locator('.journal:not(.dark)').waitFor();
      await page.getByLabel('主题模式',{exact:true}).selectOption('dark');await page.emulateMedia({colorScheme:'light'});assert.equal(await page.locator('.journal-ambience').getAttribute('data-night'),'true');
    });
  });
  await t.test('隐藏时CSS时间暂停，恢复继续；后台不挂载且清除监听器',async()=>{
    await check({},async({page})=>{
      await settled(page);
      await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});
      assert.equal((await active(page)).length,0);await page.waitForTimeout(80);
      const times=()=>page.locator('.journal-ambience').evaluate(root=>root.getAnimations({subtree:true}).map(a=>a.currentTime));
      const paused=await times();await page.waitForTimeout(300);assert.deepEqual(await times(),paused);
      await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new Event('visibilitychange'));});
      await page.waitForTimeout(120);assert.equal((await active(page)).length,14);assert.notDeepEqual(await times(),paused);
      await page.evaluate(()=>{window.detachedAmbience=document.querySelector('.journal-ambience');location.hash='/admin';});await page.locator('.journal-ambience').waitFor({state:'detached'});
      assert.equal(await page.evaluate(()=>{window.detachedAmbience.dataset.paused='sentinel';document.dispatchEvent(new Event('visibilitychange'));return window.detachedAmbience.dataset.paused;}),'sentinel','卸载后不能保留可触发的监听器');
      await page.evaluate(()=>{location.hash='/';delete window.detachedAmbience;});await page.locator('.journal-ambience').waitFor();assert.equal(await page.locator('.journal-ambience').count(),1);
    });
  });
  await t.test('减少动态效果初始及实时开关均完全关闭动画',async()=>{
    await check({width:320,motion:'reduce'},async({page})=>{
      assert.equal(await page.locator('.journal-ambience').isVisible(),true);assert.equal((await active(page)).length,0);
      assert.equal(await page.locator('.journal-ambience').evaluate(el=>el.getAnimations({subtree:true}).length),0);
      await hit(page,page.locator('.hero-copy .primary-button'));
      await page.emulateMedia({reducedMotion:'no-preference'});await settled(page);assert.equal((await active(page)).length,6);
      await page.emulateMedia({reducedMotion:'reduce'});assert.equal((await active(page)).length,0);assert.equal(await page.locator('.journal-ambience').isVisible(),true);
    });
  });
  await t.test('Swarm期间暂停，跳过开场后恢复；壁纸和正文图片不被覆盖',async()=>{
    await check({intro:true},async({page})=>{
      await page.locator('.swarm-intro').waitFor();assert.equal(await page.locator('.journal-ambience').getAttribute('data-active'),'false');assert.equal((await active(page)).length,0);
      await page.getByRole('button',{name:'跳过动画 ↗',exact:true}).click();await settled(page);assert.equal(await page.locator('.journal-ambience').getAttribute('data-active'),'true');assert.equal((await active(page)).length,14);
    });
    await check({width:390,wallpaper:true},async({page})=>{
      await page.locator('.journal.has-wallpaper').waitFor();await page.locator('.personal-wallpaper img').evaluate(img=>img.decode());
      await showReviewPage(page,'detail');const img=page.locator('.reading-image img');await img.scrollIntoViewIfNeeded();await img.evaluate(img=>img.decode());assert.equal(await img.evaluate(img=>img.naturalWidth),360);await hit(page,img);
      assert.equal(await page.locator('.ambience-rail').first().evaluate(el=>el.getBoundingClientRect().width),4);
    });
  });
});
