const DAY=[[169,126,62],[171,71,53],[203,147,143],[220,204,163]];
const NIGHT=[[147,146,195],[213,222,233],[139,178,210],[178,166,207]];
const MAX_PARTICLES=32,MIN_INTERVAL=24,MIN_DISTANCE=5;
// Rectangles are cached on emission, never read during the animation loop.
const PROTECTED='h1,h2,h3,h4,p,a,button,input,textarea,select,label,img,video,iframe,[role=dialog],.article-body,.comment,.site-search-result,.stats-row';
export function createCursorTrail(canvas){
  let context;
  try{context=canvas.getContext('2d',{alpha:true});}catch{/* Canvas is optional. */}
  const noop={setDark(){},setActive(){},destroy(){}};
  if(!context)return noop;
  const fine=matchMedia('(pointer:fine) and (hover:hover)'),reduce=matchMedia('(prefers-reduced-motion:reduce)');
  let active=false,dark=false,disposed=false,frame=0,particles=[],last=null,lastEmit=-Infinity,lastMask=-Infinity,regions=[],dirty=true;
  let width=0,height=0,ratio=1,palette=DAY;
  function allowed(){return active&&!disposed&&!document.hidden&&fine.matches&&!reduce.matches;}
  function clear(){
    cancelAnimationFrame(frame);frame=0;particles=[];last=null;lastEmit=-Infinity;
    context.clearRect(0,0,width,height);
  }
  function resize(){
    clear();width=innerWidth;height=innerHeight;
    // A 3MP budget as well as a DPR cap bounds wide/high-resolution displays.
    ratio=Math.min(devicePixelRatio||1,1.5,Math.sqrt(3_000_000/Math.max(1,width*height)));
    canvas.width=fine.matches&&!reduce.matches?Math.max(1,Math.floor(width*ratio)):1;
    canvas.height=fine.matches&&!reduce.matches?Math.max(1,Math.floor(height*ratio)):1;
    context.setTransform(ratio,0,0,ratio,0,0);dirty=true;
  }
  function masks(now){
    if(!dirty&&now-lastMask<120)return;
    regions=[];
    for(const el of canvas.parentElement.querySelectorAll(PROTECTED)){
      const r=el.getBoundingClientRect();
      if(r.width&&r.height&&r.bottom>0&&r.top<height&&r.right>0&&r.left<width)regions.push({x:r.left-4,y:r.top-4,w:r.width+8,h:r.height+8});
    }
    lastMask=now;dirty=false;
  }
  function draw(now){
    frame=0;if(!allowed()){resize();return;}
    context.clearRect(0,0,width,height);
    particles=particles.filter(p=>now-p.born<p.life);
    const target=dark?NIGHT:DAY;
    // Smooth theme colour convergence, including particles already in flight.
    palette=palette.map((rgb,i)=>rgb.map((v,j)=>v+(target[i][j]-v)*.16));
    for(const p of particles){
      const age=(now-p.born)/p.life,seconds=(now-p.born)/1000;
      const x=p.x+p.vx*seconds,y=p.y+p.vy*seconds+12*seconds*seconds;
      const radius=p.size*(1-age*.48),color=palette[p.color].map(Math.round);
      context.globalAlpha=p.alpha*Math.min(1,age*8)*(1-age);
      context.fillStyle=`rgb(${color.join(',')})`;context.beginPath();
      if(p.star&&dark){
        context.moveTo(x,y-radius*1.7);context.lineTo(x+radius*.42,y-radius*.42);context.lineTo(x+radius*1.7,y);context.lineTo(x+radius*.42,y+radius*.42);context.lineTo(x,y+radius*1.7);context.lineTo(x-radius*.42,y+radius*.42);context.lineTo(x-radius*1.7,y);context.lineTo(x-radius*.42,y-radius*.42);context.closePath();
      }else{context.ellipse(x,y,radius*1.15,radius*.65,p.rotation,0,Math.PI*2);}
      context.fill();
    }
    context.globalAlpha=1;
    for(const r of regions)context.clearRect(r.x,r.y,r.w,r.h);
    if(particles.length)frame=requestAnimationFrame(draw);
  }
  function move(event){
    if(!allowed()||event.pointerType!=='mouse'||event.buttons||document.getSelection()?.type==='Range')return;
    // Also reconcile on input: some browsers defer media-query change events
    // while CSS hides a canvas. This restores its buffer without a polling loop.
    if(canvas.width===1)resize();
    const now=performance.now(),x=event.clientX,y=event.clientY;
    const distance=last?Math.hypot(x-last.x,y-last.y):MIN_DISTANCE;
    if(now-lastEmit<MIN_INTERVAL||distance<MIN_DISTANCE)return;
    masks(now);
    last={x,y};lastEmit=now;
    const target=event.target;
    if(target instanceof Element&&target.closest(PROTECTED))return;
    const count=Math.min(3,1+Math.floor(distance/28));
    for(let i=0;i<count;i++){
      if(particles.length>=MAX_PARTICLES)particles.shift();
      const angle=Math.random()*Math.PI*2,speed=8+Math.random()*22;
      particles.push({x:x+(Math.random()-.5)*10,y:y+(Math.random()-.5)*10,born:now,life:350+Math.random()*300,vx:Math.cos(angle)*speed,vy:Math.sin(angle)*speed+4,size:1.8+Math.random()*2.0,alpha:.5+Math.random()*.22,color:Math.floor(Math.random()*4),star:Math.random()<.2,rotation:Math.random()*Math.PI});
    }
    if(!frame)frame=requestAnimationFrame(draw);
  }
  function reset(){clear();dirty=true;}
  function leave(event){if(!event.relatedTarget)reset();}
  resize();
  window.addEventListener('pointermove',move,{passive:true});
  window.addEventListener('pointerout',leave,{passive:true});
  window.addEventListener('resize',resize,{passive:true});
  window.addEventListener('scroll',reset,{passive:true,capture:true});
  window.addEventListener('hashchange',reset);
  document.addEventListener('visibilitychange',reset);
  fine.addEventListener('change',resize);reduce.addEventListener('change',resize);
  // Test observation boundary. No production global or per-frame React state.
  return {
    setDark(value){dark=!!value;},
    setActive(value){active=!!value;if(!active)reset();},
    destroy(){
      disposed=true;clear();canvas.width=canvas.height=1;
      window.removeEventListener('pointermove',move);window.removeEventListener('pointerout',leave);window.removeEventListener('resize',resize);window.removeEventListener('scroll',reset,true);window.removeEventListener('hashchange',reset);document.removeEventListener('visibilitychange',reset);fine.removeEventListener('change',resize);reduce.removeEventListener('change',resize);
    },
  };
}
