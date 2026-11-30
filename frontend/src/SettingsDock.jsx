import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { UserSettings } from './UserSettings';

export function SettingsOverlay({ onClose, ...settings }) {
  const dialog = useRef(null);
  const timer = useRef(null);
  const [closing, setClosing] = useState(false);
  function close() {
    if (timer.current) return;
    setClosing(true);
    timer.current = setTimeout(onClose, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 160);
  }
  useEffect(() => {
    const element = dialog.current;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    element.showModal();
    return () => { clearTimeout(timer.current); element.close(); document.body.style.overflow = previous; };
  }, []);
  return <dialog ref={dialog} className={'settings-overlay cosmic-settings' + (closing ? ' is-closing' : '')} aria-label="我的设置" onCancel={event => { event.preventDefault(); close(); }} onClick={event => {
    if (event.target === event.currentTarget || event.target.closest('a[href]')) close();
  }}><div className="settings-overlay-bar"><h2>我的设置</h2><button autoFocus onClick={close} aria-label="收起用户设置">×</button></div><UserSettings {...settings} compact onLogin={() => { onClose(); settings.onLogin?.(); }} /></dialog>;
}

export function SettingsDock(props) {
  const [open, setOpen] = useState(false);
  const launcher=useRef(null),wasOpen=useRef(false);
  useEffect(()=>{if(!open&&wasOpen.current)launcher.current?.focus();wasOpen.current=open;},[open]);
  return <><button ref={launcher} className="settings-dock-toggle" aria-label="展开用户设置" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}><Icon name="settings" size={19} /></button>{open && <SettingsOverlay {...props} onClose={() => setOpen(false)} onSaved={text => { setOpen(false); props.onSaved(text); }} />}</>;
}
