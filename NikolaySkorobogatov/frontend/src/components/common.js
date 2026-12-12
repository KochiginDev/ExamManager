import { useEffect, useRef, useState } from 'react';
import { milliseconds } from '../utils/taskFields';

/** Отображает логотип приложения. */
export function BrandLogo({ size = 44 }) {
  return <img className="pineapple-logo" src={process.env.PUBLIC_URL + '/pineapple-logo.webp'} alt="" width={size} height={size} />;
}

/** Показывает числовой результат измерения, если он доступен. */
export function ExecutionTime({ label, value }) {
  if (!Number.isFinite(value) || value < 0) return null;
  return <p className="execution-time" title={label.includes("запрос") || label === "Время поиска" ? "Полное время запроса, включая передачу данных и обработку сервером" : "Время выполнения по данным сервера"}>{label} <strong>{milliseconds.format(value)} мс</strong></p>;
}

/** Показывает позиционированную подсказку по наведению или фокусу. */
export function HelpTip({ text }) {
  const [position,setPosition] = useState(null);
  // Вычисляет положение подсказки относительно кнопки и окна.
  function show(event) {
    const rect=event.currentTarget.getBoundingClientRect();
    const width=Math.min(300,window.innerWidth-24);
    setPosition({left:Math.max(12,Math.min(rect.right-width,window.innerWidth-width-12)),top:rect.bottom+8,width});
  }
  useEffect(()=>{
    if(!position)return;
    const close=()=>setPosition(null);
    window.addEventListener('resize',close); window.addEventListener('scroll',close,true);
    return ()=>{window.removeEventListener('resize',close);window.removeEventListener('scroll',close,true);};
  },[position]);
  return <span className="help-tip"><button type="button" className="help-icon secondary" aria-label={text} aria-expanded={Boolean(position)} onMouseEnter={show} onFocus={e=>{if(e.currentTarget.matches(':focus-visible'))show(e);}} onMouseLeave={()=>setPosition(null)} onBlur={()=>setPosition(null)} onClick={show} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();setPosition(null);}}}>?</button>{position&&<span className="help-bubble fixed-help" style={{left:position.left,top:Math.max(8,Math.min(position.top,window.innerHeight-180)),width:position.width}} role="tooltip">{text}</span>}</span>;
}

/** Подтверждает необратимое действие и показывает ошибку операции. */
export function ConfirmDialog({ title, message, onConfirm, onClose, confirmLabel = 'Удалить', pendingLabel = 'Удаляю…' }) {
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { const dialog = ref.current; dialog.showModal(); return () => dialog.close(); }, []);
  return <dialog ref={ref} className="panel link-dialog" aria-labelledby="confirm-title" onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <div className="stack"><h2 id="confirm-title">{title}</h2><p>{message}</p>{error && <p role="alert">{error}</p>}
    <div className="row"><button autoFocus className="secondary" disabled={busy} onClick={onClose}>Отмена</button><button className="danger-action" disabled={busy} onClick={async () => { setBusy(true); setError(''); try { await onConfirm(); onClose(); } catch (err) { setError(err.message); } finally { setBusy(false); } }}>{busy ? pendingLabel : confirmLabel}</button></div></div>
  </dialog>;
}
