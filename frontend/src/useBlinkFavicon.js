import {useEffect} from 'react';import {useScene} from './scene-context';
export function useBlinkFavicon(){
 const {dark,faviconStage}=useScene();
 useEffect(()=>{
  const links=[...document.querySelectorAll('link[data-scene-icon]')],pending=[];let active=true;
  // Load both sizes before replacing either link; default ICO remains in place.
  for(const size of [16,32]){const href=import.meta.env.BASE_URL+`scene-icons/${dark?'night':'day'}-${faviconStage}-${size}.png`;pending.push(new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve({href,size});img.onerror=reject;img.src=href;}));}
  Promise.all(pending).then(images=>{if(!active)return;for(const {href,size}of images){const link=links.find(l=>l.sizes.value===size+'x'+size);if(link&&link.getAttribute('href')!==href)link.setAttribute('href',href);}}).catch(()=>{/* Static ICO continues to work; icon failure never blocks the app. */});
  return()=>{active=false;};
 },[dark,faviconStage]);
}
