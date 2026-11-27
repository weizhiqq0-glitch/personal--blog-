import { nightPeriod } from './pet-clock';
import { createWidget } from 'l2d-widget';
import { catRuntime } from './pet-runtime';
import './pet-interactions.css';
const tell = petStatus => parent.postMessage({ petStatus }, location.origin);
const loading = document.getElementById('loading');
const bubble = document.createElement('p');
bubble.className = 'cat-bubble'; bubble.setAttribute('role','status'); bubble.setAttribute('aria-live','polite'); bubble.hidden = true;
const panel = document.createElement('div'); panel.className = 'cat-controls';
const toggle = document.createElement('button'); toggle.className = 'cat-menu-toggle'; toggle.textContent = '互动 ♡'; toggle.setAttribute('aria-expanded','false');
const menu = document.createElement('div'); menu.className = 'cat-menu'; menu.hidden = true; menu.id='cat-interactions'; toggle.setAttribute('aria-controls',menu.id);
const credit=document.createElement('a');credit.className='cat-credit';credit.href='./models/twin-cats/NOTICE.html';credit.target='_blank';credit.rel='noopener';credit.textContent='模型版权 · Live2D';menu.append(credit);
panel.append(menu,toggle); document.body.append(bubble,panel);
let widget, runtime, ready = false, disposed = false, sleeping = false, lastAction = 0, hideBubble;
let desired = new URLSearchParams(location.search).get('theme') === 'dark' ? 'tororo' : 'hijiki';
let current, switching = false, settleLoad, timeout, fadeTimer;
document.documentElement.dataset.theme = desired === 'tororo' ? 'dark' : 'light';
const modelPath = name => new URL(`./models/twin-cats/${name}/model.json`, location.href).href;
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const pick = items => items[Math.floor(Math.random()*items.length)];
function say(text) {
  clearTimeout(hideBubble); bubble.textContent=text; bubble.hidden=false;
  hideBubble=setTimeout(()=>{bubble.hidden=true;},5000);
}
function motion(index) {
  if (!ready || sleeping || reduce.matches || document.hidden) return;
  try { widget.l2d.playMotion('',index ?? Math.floor(Math.random()*8),3); } catch { /* Dialogue still works if a motion is unavailable. */ }
}
function interact(action) {
  if (!ready) { say('我还在赶来，等我一下喵～'); return; }
  if (Date.now()-lastAction<800) return; lastAction=Date.now();
  if (action==='sleep') {
    setSleep(!sleeping);
    if(currentNight){if(!sleeping)sessionStorage.setItem('mowu-cat-awake',currentNight);else sessionStorage.removeItem('mowu-cat-awake');}
    say(sleeping?'呼噜…我在这里陪你安静一会儿。':'睡醒啦！又是元气满满的小猫。');
    if(!sleeping)motion(0); return;
  }
  if(sleeping){say('呼噜…点「叫醒小猫」，再一起玩吧。');return;}
  if(action==='search'){parent.postMessage({petAction:'search'},location.origin);say('想找什么？我带你去搜索小站！');menu.hidden=true;toggle.setAttribute('aria-expanded','false');return;}
  const replies={
    pet:['呼噜呼噜…这个力度刚刚好。','耳朵也想被摸摸，喵～','摸摸头，烦恼都跑掉。'],
    feed:['小鱼干收到！今天你就是我最喜欢的人。','啊呜…吃完这条，就陪你认真看文章。','谢谢投喂！也记得好好吃饭哦。'],
    play:['抓到啦！再来一次，再来一次！','逗猫棒往这边一点…嘿！','猫猫出击！刚才只是热身。'],
    mood:['今日心情：像晒过太阳的被子一样软。','猫猫签：今天适合完成一件小事。','今日幸运物：一杯水，和一个好好休息的你。','今天也想听你说：我做得不错。'],
    body:['肚肚是猫猫的秘密基地！','被发现啦，我正在偷偷伸懒腰。','喵？你也想和我一起发呆吗？'],
  };
  say(pick(replies[action]||replies.pet)); motion(action==='feed'?2:action==='play'?5:undefined);
}
let sleepButton, clockTimer, currentNight;
function setSleep(value) {
  sleeping=value;
  syncActivity();
  sleepButton.textContent=sleeping?'☀ 叫醒小猫':'☾ 休息一下';
}
function syncClock() {
  const period=nightPeriod();
  if(currentNight===period)return;
  currentNight=period;
  const awake=period && sessionStorage.getItem('mowu-cat-awake')===period;
  setSleep(!!period&&!awake);
  // Clock sleep remains the original 6/18-hour rule; appearance comes from App.
}

for (const [action,label] of [['pet','♡ 摸摸头'],['feed','魚 喂小鱼'],['play','✧ 逗猫玩'],['mood','☁ 今日心情'],['search','⌕ 帮我搜索'],['sleep','☾ 休息一下']]) {
  const button=document.createElement('button');button.type='button';button.textContent=label;button.addEventListener('click',()=>interact(action));menu.append(button);if(action==='sleep')sleepButton=button;
}
toggle.addEventListener('click',()=>{menu.hidden=!menu.hidden;toggle.setAttribute('aria-expanded',String(!menu.hidden));});
document.addEventListener('keydown',event=>{if(event.key==='Escape'){menu.hidden=true;toggle.setAttribute('aria-expanded','false');toggle.focus();}});
function syncActivity() {
  if (!ready || !runtime || disposed) return;
  runtime.look();
  runtime.resting(sleeping);
  widget.l2d.getCanvas().style.opacity = sleeping ? '.6' : '1';
  if (document.hidden || sleeping || reduce.matches || switching) runtime.pause();
  else runtime.resume();
  document.body.dataset.paused = String(document.hidden || sleeping || reduce.matches || switching);
}
function fail() {
  if (disposed) return;
  ready = false; runtime?.pause(); clearTimeout(timeout);
  widget?.l2d.getCanvas().style.setProperty('opacity','0');
  loading.hidden = false; loading.textContent = '模型暂时未加载，请收起后重新唤醒。';
  document.body.dataset.status = 'error'; tell('error');
  settleLoad?.(false); settleLoad = null;
}
function bindCanvas() {
  const canvas = widget.l2d.getCanvas();
  canvas.style.transition = reduce.matches ? 'none' : 'opacity .22s';
  canvas.style.touchAction = 'pan-y';
  canvas.setAttribute('role','button'); canvas.tabIndex = 0;
  canvas.setAttribute('aria-label','看板猫：点击互动，睡眠时点击唤醒');
  let down;
  canvas.addEventListener('pointerdown',event=>{down={x:event.clientX,y:event.clientY,id:event.pointerId};},{passive:true});
  canvas.addEventListener('pointercancel',()=>{down=null;});
  canvas.addEventListener('pointerup',event=>{
    const start=down; down=null;
    if(event.button!==0 || !start || start.id!==event.pointerId || Math.hypot(event.clientX-start.x,event.clientY-start.y)>10)return;
    const box=canvas.getBoundingClientRect(),x=(event.clientX-box.left)/box.width,y=(event.clientY-box.top)/box.height;
    if(x<.17||x>.83||y<.18||y>.94)return;
    interact(sleeping?'sleep':y<.52?'pet':'body');
  });
  canvas.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();interact(sleeping?'sleep':'pet');}});
  canvas.addEventListener('pointermove',event=>{
    if(event.pointerType!=='mouse'||!ready||switching||sleeping||document.hidden||reduce.matches)return;
    const box=canvas.getBoundingClientRect();runtime.look(((event.clientX-box.left)/box.width-.5)*.44,(.5-(event.clientY-box.top)/box.height)*.32);
  },{passive:true});
  canvas.addEventListener('pointerleave',()=>runtime?.look());
}
function loaded() {
  if (disposed) return;
  try {
    runtime = catRuntime(widget.l2d); ready = true; clearTimeout(timeout);
    loading.hidden = true; document.body.dataset.model = current;
    document.body.dataset.status = 'ready';
    // Cubism schedules its next frame after emitting 'loaded'. Pause afterwards.
    queueMicrotask(syncActivity);
    settleLoad?.(true); settleLoad = null;
    tell('ready');
    if (!switching && desired !== current) void changeModel();
  } catch { fail(); }
}
function waitForModel() {
  clearTimeout(timeout); timeout = setTimeout(fail,20000);
  return new Promise(resolve=>{settleLoad=resolve;});
}
async function changeModel() {
  if(disposed || switching || !ready || desired===current || document.hidden)return;
  switching=true;
  try {
    while(!disposed && ready && desired!==current && !document.hidden){
      runtime.pause(); runtime.look();
      widget.l2d.getCanvas().style.opacity='0';
      bubble.hidden=true; clearTimeout(hideBubble);
      await new Promise(resolve=>{fadeTimer=setTimeout(resolve,reduce.matches?0:220);});
      if(disposed)return;
      current=desired; ready=false; runtime=null; tell('loading');
      loading.hidden=false; loading.textContent='昼夜交班中…';document.body.dataset.status='loading';
      const completed=waitForModel();
      // Reuse the same L2D instance/canvas: no duplicate iframe or event binding.
      widget.l2d.load({path:modelPath(current),volume:0,logLevel:'error'}).catch(fail);
      if(!await completed)break;
    }
  } finally {switching=false;syncActivity();}
}
function receive(event) {
  if(event.origin!==location.origin||event.source!==parent||!['light','dark'].includes(event.data?.petTheme))return;
  desired=event.data.petTheme==='dark'?'tororo':'hijiki';
  document.documentElement.dataset.theme=event.data.petTheme;
  void changeModel();
}
function visibility() {
  bubble.hidden=true; clearTimeout(hideBubble);
  if(!document.hidden)syncClock();
  syncActivity(); void changeModel();
}
window.addEventListener('message',receive);
document.addEventListener('visibilitychange',visibility);
reduce.addEventListener('change',syncActivity);
current=desired;
waitForModel();
try {
  widget=createWidget({
    model:{path:modelPath(current),volume:0,tips:false,logLevel:'error'},
    size:{width:Math.min(230,innerWidth),height:Math.min(270,innerHeight-44)},position:'bottom-left',primaryColor:'rgba(107,143,113,.94)',transitionType:'fade',transitionDuration:220,
    menus:{items:[]},
  });
  bindCanvas(); widget.l2d.on('loaded',loaded); widget.l2d.on('error',fail);
} catch {fail();}
syncClock(); clockTimer=setInterval(()=>{if(!document.hidden)syncClock();},15000);
tell('listening');
window.addEventListener('pagehide',()=>{
  disposed=true;runtime?.pause();clearTimeout(timeout);clearTimeout(fadeTimer);clearTimeout(hideBubble);clearInterval(clockTimer);
  document.removeEventListener('visibilitychange',visibility);window.removeEventListener('message',receive);reduce.removeEventListener('change',syncActivity);
  widget?.destroy().catch(()=>{});
},{once:true});
