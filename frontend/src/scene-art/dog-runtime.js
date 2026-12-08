import * as Art from './art';
/* 哮天犬互动控制器：时间线 + 逐帧插值，每个动作的身体部位与道具都在动，而不只是换气泡。 */
export function createDog (root, o) {
  o = o || {};
  const A = Art, night = !!o.night, media = matchMedia('(prefers-reduced-motion:reduce)');
  const L = (a, b, t) => a + (b - a) * t, E = (t) => t * t * (3 - 2 * t), cl = (t) => Math.max(0, Math.min(1, t));
  const seg = (t, a, b) => E(cl((t - a) / (b - a)));
  const wag = (t, f, a) => Math.sin(t * f) * a;
  /* 每个动作：返回 {pose, S, line} ，t 为秒 */
  const ACTIONS = {
    pet: { dur: 2.6, say: ['摸摸头？', '呼噜呼噜…尾巴停不下来。', '好舒服，再摸一下嘛。'], frame(t) {
      const inn = seg(t, 0, .45), out = seg(t, 2.1, 2.6), h = inn - out, press = Math.sin(t * 9) * 0.5 + 0.5;
      return { pose: 'pet', S: { hdy: L(-70, 4 + press * 5, h) , hdx: 0, hrot: wag(t, 9, 6) * h, hy: 10 * h + press * 3 * h, hx: 6 * h, hr: 11 * h, ear: -26 * h, eye: h > .5 ? 'happy' : 'open', mouth: 10 * h, tail: wag(t, 16, 11) * Math.min(1, t * 2), heart: cl((t - .7) / .5) * (1 - seg(t, 2, 2.6)), heartY: (t - .7) * 26 } }; } },
    feed: { dur: 3.4, say: ['开饭啦！', '咔嚓咔嚓…', '好吃！还要！'], frame(t) {
      const near = seg(t, .2, 1.3), bite = seg(t, 1.3, 1.45), eaten = t > 1.45, chew = t > 1.45 && t < 2.8 ? (Math.sin((t - 1.45) * 14) * .5 + .5) : 0;
      const bx = eaten ? 238 : L(285, 238, near), by = eaten ? 108 : L(150, 106, near), bs = eaten ? 0 : 1;
      return { pose: 'feed', S: { bx, by, br: L(40, 6, near), bs, hx: L(0, 10, near), hy: L(0, 12, near), hr: L(0, 9, near) - 5 * chew, mouth: eaten ? 4 + chew * 12 : L(2, 30, near) * (1 - bite) + 4 * bite, gx: 3, gy: 2, tail: wag(t, 13, 14), ear: eaten ? -6 : 0 } }; } },
    tease: { dur: 3.6, say: ['看这个！', '扑——！', '抓到了…没抓到！'], frame(t) {
      const sw = Math.sin(t * 3.4), pounce = Math.max(0, Math.sin(t * 3.4 - 1.1));
      const hold = cl(t / .3) * (1 - seg(t, 3.2, 3.6));
      return { pose: 'tease', S: { tx: sw * 34 * hold, ty: (Math.cos(t * 6.8) * 6 - 4) * hold, gx: sw * 5 * hold, gy: -3, hr: (-13 + sw * 9) * hold, hx: 4 + sw * 6 * hold, hy: -2 + pounce * 12 * hold, paw: -46 * pounce * hold, ear: 14 * hold, mouth: 14 + pounce * 8, tongue: pounce > .3 ? 1 : 0, tail: wag(t, 18, 13) * hold } }; } },
  };

  let raf=0,timer=0,finishTimer=0,busy=false,elapsed=0,last=0,current=null,destroyed=false;
  root.classList.add('mwpet');
  root.innerHTML=`<div class="mwpet-bubble" role="status" aria-live="polite"></div>${night?'':'<div class="mwpet-panel" role="group" aria-label="和哮天犬互动"><button data-a="pet">摸头</button><button data-a="feed">投喂</button><button data-a="tease">逗犬</button></div>'}<div class="mwpet-dog"></div>`;
  const bub=root.querySelector('.mwpet-bubble'),dogEl=root.querySelector('.mwpet-dog');
  const setSay=s=>{if(bub.textContent!==s)bub.textContent=s;};
  const draw=f=>{dogEl.innerHTML=f?A.dog(f.pose,{kind:'black',S:f.S}):A.dog('idle',{kind:'black'});};
  const drawSleep=w=>{dogEl.innerHTML=A.sleepDog({wake:w,zColor:'#b8c4e6'});};
  const setBusy=b=>{busy=b;root.querySelectorAll('button').forEach(x=>x.disabled=b);root.dataset.busy=b?'1':'';};
  function cancel(){cancelAnimationFrame(raf);clearTimeout(timer);clearTimeout(finishTimer);raf=timer=finishTimer=0;}
  function finish(){cancel();current=null;if(night)drawSleep(0);else draw(null);setSay('');setBusy(false);}
  function render(){if(!current)return;const t=elapsed/1000;if(current==='wake'){drawSleep(seg(t,0,.6)-seg(t,1.7,2.5));return;}const a=ACTIONS[current];draw(a.frame(t));setSay(a.say[Math.min(a.say.length-1,Math.floor(t/a.dur*a.say.length))]);}
  function schedule(){if(destroyed||document.hidden||!busy)return;if(media.matches||o.reduce){render();finishTimer=setTimeout(finish,900);return;}last=performance.now();timer=setTimeout(()=>{timer=0;raf=requestAnimationFrame(step);},33);}
  function step(now){raf=0;if(destroyed||document.hidden||!busy)return;elapsed+=now-last;const duration=current==='wake'?2.6:ACTIONS[current].dur;if(elapsed>=duration*1000){finish();return;}render();schedule();}
  function begin(name){if(destroyed||busy||document.hidden)return;cancel();current=name;elapsed=(media.matches||o.reduce)?(name==='wake'?1200:ACTIONS[name].dur*500):0;setBusy(true);setSay(name==='wake'?'唔…（抬头看了你一眼）':ACTIONS[name].say[0]);render();schedule();}
  function run(name){if(ACTIONS[name])begin(name);}
  function wakeUp(){begin('wake');}
  const click=e=>{const action=e.target.closest('button[data-a]');if(action)run(action.dataset.a);};
  const greet=()=>{if(night)wakeUp();else o.onGreet?.();};
  const key=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();greet();}};
  if(night){drawSleep(0);dogEl.style.cursor='pointer';dogEl.tabIndex=0;dogEl.setAttribute('role','button');dogEl.setAttribute('aria-label','唤醒白犬');dogEl.addEventListener('click',wakeUp);dogEl.addEventListener('keydown',key);setSay('点一点，白犬会抬头');}else{draw(null);dogEl.tabIndex=0;dogEl.setAttribute('role','button');dogEl.setAttribute('aria-label','与哮天犬互动');dogEl.addEventListener('click',greet);dogEl.addEventListener('keydown',key);setSay('摸摸头？尾巴已经开始摇了。');root.addEventListener('click',click);}
  function visibility(){cancel();if(!document.hidden)schedule();}
  function motion(){if(busy)finish();}
  document.addEventListener('visibilitychange',visibility);media.addEventListener('change',motion);
  function destroy(){if(destroyed)return;destroyed=true;cancel();document.removeEventListener('visibilitychange',visibility);media.removeEventListener('change',motion);root.removeEventListener('click',click);dogEl.removeEventListener('click',wakeUp);dogEl.removeEventListener('click',greet);dogEl.removeEventListener('keydown',key);root.dataset.busy='';}
  return {run,wakeUp,ACTIONS,frameAt:(n,t)=>ACTIONS[n].frame(t),draw,drawSleep,destroy,getState:()=>({busy,current,elapsed,pending:!!(raf||timer||finishTimer),destroyed})};
}