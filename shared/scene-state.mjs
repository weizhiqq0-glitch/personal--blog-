export const SHANGHAI_OFFSET=8*3600000, TRANSITION_MS=8000;
const clamp=x=>Math.max(0,Math.min(1,x));
export function sceneAt(epoch=Date.now(),mode='auto'){
 const ms=((epoch+SHANGHAI_OFFSET)%86400000+86400000)%86400000;
 const day=ms>=21600000&&ms<64800000;
 const pDay=clamp((ms-21600000)/43200000),pNight=((ms-64800000+86400000)%86400000)/43200000;
 if(mode==='light'||mode==='dark')return {mode,dark:mode==='dark',phase:mode==='dark'?'night':'day',pDay:mode==='light'?.5:1,pNight:mode==='dark'?.5:0,transition:1,faviconStage:2,fixed:true,epoch};
 const phase=day?(ms<21608000?'sunrise':'day'):(ms>=64800000&&ms<64808000?'sunset':'night');
 const transition=phase==='sunrise'?(ms-21600000)/TRANSITION_MS:phase==='sunset'?(ms-64800000)/TRANSITION_MS:1;
 return {mode:'auto',dark:!day,phase,pDay:day?pDay:1,pNight:day?0:clamp(pNight),transition:clamp(transition),faviconStage:Math.min(3,Math.floor((day?pDay:pNight)*4)),fixed:false,epoch};
}
export function nextSceneDelay(epoch,mode='auto'){
 if(mode!=='auto')return null;
 const s=sceneAt(epoch),ms=((epoch+SHANGHAI_OFFSET)%86400000+86400000)%86400000;
 if(['sunset','sunrise'].includes(s.phase))return 100;
 const next=[21600000,64800000,86400000].find(x=>x>ms);
 // Absolute resampling also catches clock/timezone changes. No per-frame React updates.
 return Math.max(100,Math.min(30000,next-ms));
}
