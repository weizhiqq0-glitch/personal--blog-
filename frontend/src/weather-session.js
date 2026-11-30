import {useSyncExternalStore} from 'react';
let weather=null;const listeners=new Set();
export function publishWeather(value){weather=value;for(const listener of listeners)listener();}
export function useWeather(){return useSyncExternalStore(fn=>{listeners.add(fn);return()=>listeners.delete(fn);},()=>weather,()=>null);}
