import { useEffect, useRef, useState } from 'react';
import {publishWeather} from './weather-session';
export const SITE_STARTED_AT = '2026-11-06T13:18:45+08:00';
const weatherName = code => code === 0 ? '晴' : code <= 3 ? '多云' : code <= 48 ? '有雾' : code <= 67 ? '有雨' : code <= 77 ? '有雪' : code <= 82 ? '阵雨' : code <= 86 ? '阵雪' : '雷雨';
const cities={'北京':[39.9,116.4],'上海':[31.2,121.5],'广州':[23.1,113.3],'深圳':[22.5,114.1],'成都':[30.6,104.1],'武汉':[30.6,114.3],'西安':[34.3,108.9],'杭州':[30.3,120.2],'重庆':[29.6,106.6],'南京':[32.1,118.8],'天津':[39.1,117.2],'香港':[22.3,114.2],'台北':[25.0,121.5]};
export function SiteStatus() {
  const [now, setNow] = useState(() => new Date());
  const [weather, setWeather] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(0);
  const [city,setCity]=useState('北京'),controller=useRef(null);
  useEffect(() => {
    const requestCounter = pending;
    const clock = { timer: undefined };
    function update() {
      clearInterval(clock.timer);
      if (document.hidden) return;
      setNow(new Date());
      clock.timer = setInterval(() => setNow(new Date()), 1000);
    }
    update(); document.addEventListener('visibilitychange', update);
    return () => { clearInterval(clock.timer); requestCounter.current++;controller.current?.abort(); document.removeEventListener('visibilitychange', update); };
  }, []);
  function clearWeather() { pending.current++;controller.current?.abort(); setWeather(null);publishWeather(null); setMessage('已关闭本次天气显示，刷新页面也不会自动定位。'); setBusy(false); }
  async function queryWeather(latitude,longitude,request,label='约略位置'){
    controller.current?.abort();const abort=new AbortController();controller.current=abort;
    try{
      const response=await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,weather_code&timezone=auto`,{signal:AbortSignal.any([abort.signal,AbortSignal.timeout(12000)]),referrerPolicy:'no-referrer',credentials:'omit'});
      if(!response.ok)throw Error('天气服务暂不可用');const data=await response.json();
      if(!Number.isFinite(data.current?.temperature_2m)||!Number.isFinite(data.current?.weather_code))throw Error('天气数据暂不可用');
      if(request===pending.current){const snapshot={latitude,longitude,label,temperature:data.current.temperature_2m,description:weatherName(data.current.weather_code),time:new Date()};setWeather(snapshot);publishWeather(snapshot);setMessage('');}
    }catch(e){if(request===pending.current&&!abort.signal.aborted)setMessage(e.name==='TimeoutError'?'天气查询超时，请稍后重试。':'天气查询失败，请稍后重试；已有结果仅为上次查询。');}
    finally{if(request===pending.current)setBusy(false);}
  }
  function manual(){const request=++pending.current;setBusy(true);setMessage('正在查询所选城市…');queryWeather(...cities[city],request,city+'（手动选择）');}
  function locate() {
    if (!navigator.geolocation) { setMessage('此浏览器不支持定位。'); return; }
    const request = ++pending.current;
    setBusy(true); setMessage('正在等待定位授权…');
    navigator.geolocation.getCurrentPosition(async position => {
      if (request !== pending.current) return;
      // Approximate to 0.1 degree before contacting the weather provider. Never send to blog API.
      const latitude = Number(position.coords.latitude.toFixed(1)), longitude = Number(position.coords.longitude.toFixed(1));
      await queryWeather(latitude,longitude,request);
    }, error => {
      if (request !== pending.current) return;
      setBusy(false); setMessage(error.code === 1 ? '未获得定位授权，天气保持关闭。' : '无法获取位置，请检查系统定位设置或稍后重试。');
    }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 600000 });
  }
  const seconds = Math.max(0, Math.floor((now.getTime() - Date.parse(SITE_STARTED_AT)) / 1000));
  return <section className="site-status" aria-label="小站时光与天气"><div><p className="eyebrow">小站时光</p><strong>{now.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' })}</strong><p>已相伴 {Math.floor(seconds / 86400)} 天 {Math.floor(seconds / 3600) % 24} 时 {Math.floor(seconds / 60) % 60} 分 {seconds % 60} 秒</p></div><div className="weather-widget"><p className="eyebrow">你的此刻</p>
    {weather ? <><strong>{weather.description} · {weather.temperature}°C</strong><p>所在区域：纬度 {weather.latitude}°，经度 {weather.longitude}°（约略位置）</p><p className="muted">更新于 {weather.time.toLocaleTimeString('zh-CN')} · <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">天气数据 Open-Meteo</a></p><button disabled={busy} onClick={locate}>更新天气</button> <button onClick={clearWeather}>关闭天气</button></> : <><p>允许后，仅向你显示本地天气。查询会向 Open-Meteo 发送约略位置。</p><details><summary>定位与天气说明</summary><p className="muted">点击下方按钮表示同意获取位置，并将取整到0.1°的经纬度发送至 Open-Meteo 查询天气。天气服务也会接收你的网络 IP。博客服务器不接收或保存定位，其他用户和站主看不到你的天气。关闭后可在浏览器设置中撤销定位权限。</p></details><button disabled={busy} onClick={locate}>{busy ? '正在查询…' : '同意定位并显示本地天气'}</button></>}
    <details><summary>不定位，手动选择城市</summary><p>从本地城市表选择，不调用城市搜索服务。点击查询后向同一天气服务 Open-Meteo 发送所选城市经纬度及网络IP；不发送博客账号。结果只保留当前页面内存，关闭天气即清除。第三方的请求记录按其隐私政策保存，本站不控制其期限。</p><label>天气城市<select value={city} onChange={e=>setCity(e.target.value)} disabled={busy}>{Object.keys(cities).map(name=><option key={name}>{name}</option>)}</select></label><button disabled={busy} onClick={manual}>同意查询所选城市天气</button><a href="https://open-meteo.com/en/terms" target="_blank" rel="noreferrer">服务条款与隐私说明</a></details>
    {message && <p role="status">{message}</p>}
  </div></section>;
}
