const ROOM_KEY='mowu-room-player', NAME_KEY='mowu-room-name';
export function savedNickname() {
  try {const value=JSON.parse(localStorage.getItem(NAME_KEY));if(value?.expires>Date.now())return value.name;localStorage.removeItem(NAME_KEY);}catch{localStorage.removeItem(NAME_KEY);}
  return '';
}
export function rememberNickname(name) {localStorage.setItem(NAME_KEY,JSON.stringify({name,expires:Date.now()+7*86400000}));}
export function forgetNickname() {localStorage.removeItem(NAME_KEY);}
export function savedLanRoom(){try{const value=JSON.parse(sessionStorage.getItem('mowu-lan-room'));return /^[A-Z0-9]{8}$/.test(value?.code)&&typeof value?.name==='string'?value:null;}catch{return null;}}
export function rememberLanRoom(value){sessionStorage.setItem('mowu-lan-room',JSON.stringify({code:value.code,name:value.name}));}
export function forgetLanRoom(){sessionStorage.removeItem('mowu-lan-room');}
// HTTP LAN origins are not secure contexts: randomUUID may be unavailable.
// getRandomValues is available there and keeps reconnect credentials random.
export function roomIdentity() {
  if(crypto.randomUUID)return crypto.randomUUID();
  const bytes=crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
  const hex=[...bytes].map(x=>x.toString(16).padStart(2,'0')).join('');
  return hex.slice(0,8)+'-'+hex.slice(8,12)+'-'+hex.slice(12,16)+'-'+hex.slice(16,20)+'-'+hex.slice(20);
}
export function playerToken() {let id=sessionStorage.getItem(ROOM_KEY);if(!id){id=roomIdentity();sessionStorage.setItem(ROOM_KEY,id);}return id;}
export function roomUrl(code,name,create,options={}) {
  const origin=location.pathname.startsWith('/lan/') || location.pathname==='/' && document.documentElement.dataset.lan==='true' ? location.origin : (import.meta.env.VITE_ROOMS_URL||location.origin).replace(/\/$/,'');
  const url=new URL(origin+'/api/rooms/'+code);
  url.protocol=url.protocol==='https:'?'wss:':'ws:';
  url.search=new URLSearchParams({player:playerToken(),name,...(create?{create:'1',limit:String(options.limit||10),private:options.private?'1':'0'}:{})});
  return url.href;
}
