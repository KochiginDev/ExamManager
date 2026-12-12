import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { roleLabels } from '../utils/taskFields';

/** Отображает первую букву логина участника. */
export function MemberAvatar({username}) { return <span className="member-avatar" aria-hidden="true">{(username||'?').slice(0,1).toUpperCase()}</span>; }

/** Открывает компактный список участников и загружает его по запросу. */
export function MembersDisclosure({task,revision}) {
  const [open,setOpen]=useState(false),[members,setMembers]=useState(null),[error,setError]=useState(''),[retry,setRetry]=useState(0);
  const [position,setPosition]=useState(null);
  const root=useRef(null), trigger=useRef(null), popup=useRef(null);
  // Рассчитывает положение раскрывающегося списка участников.
  function place(){
    const rect=trigger.current.getBoundingClientRect();
    const width=Math.min(300,window.innerWidth-24);
    const below=window.innerHeight-rect.bottom-20, above=rect.top-20;
    const upward=below<270&&above>below;
    setPosition({left:Math.max(12,Math.min(rect.right-width,window.innerWidth-width-12)),width,
      ...(upward?{bottom:window.innerHeight-rect.top+9}:{top:rect.bottom+9}),
      maxHeight:Math.max(70,(upward?above:below)-54)});
  }
  useEffect(()=>{
    if(!open)return;
    const controller=new AbortController();setMembers(null);setError('');
    api('/tasks/'+task.id+'/members','GET',undefined,controller.signal).then(result=>{if(!controller.signal.aborted)setMembers(result);}).catch(err=>{if(!controller.signal.aborted)setError(err.message);});return()=>controller.abort();
  },[open,task.id,revision,retry]);
  useEffect(()=>{
    if(!open)return;
    const outside=e=>{if(!root.current?.contains(e.target))setOpen(false);};
    const key=e=>{if(e.key==='Escape'){setOpen(false);trigger.current?.focus();}};
    const scroll=e=>{if(!popup.current?.contains(e.target))setOpen(false);};
    const resize=()=>setOpen(false);
    document.addEventListener('pointerdown',outside);document.addEventListener('keydown',key);
    window.addEventListener('scroll',scroll,true);window.addEventListener('resize',resize);
    return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',key);window.removeEventListener('scroll',scroll,true);window.removeEventListener('resize',resize);};
  },[open]);
  if(task.memberCount<=1)return null;
  return <div className="members-disclosure" ref={root}><button ref={trigger} type="button" className="secondary member-count" aria-expanded={open} aria-controls={open?'task-members-'+task.id:undefined} aria-label={'Участники задачи: '+task.memberCount} title="Показать участников" onClick={()=>{if(!open)place();setOpen(!open);}}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><circle cx="9" cy="8" r="3"/><path d="M3 19v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6m5 8v-2a6 6 0 0 0-3-5"/></svg>{task.memberCount}<span>уч.</span><span aria-hidden="true">{open?'▴':'▾'}</span></button>
    {open&&position&&<div ref={popup} id={'task-members-'+task.id} className="members-popover" style={{left:position.left,width:position.width,top:position.top,bottom:position.bottom}} role="region" aria-label="Участники задачи">
      <div className="members-popover-heading"><strong>Участники</strong><small>{task.memberCount}</small></div>
      <div className="members-popover-list" style={{maxHeight:Math.min(5*42,position.maxHeight)}} tabIndex={0} aria-label="Список участников">
        {error?<div className="stack"><small role="alert">{error}</small><button type="button" className="secondary" onClick={()=>setRetry(n=>n+1)}>Повторить</button></div>:members===null?<small role="status">Загрузка…</small>:members.length===0?<small>Нет участников</small>:members.map(member=><div className="member-view-row" key={member.userId}><MemberAvatar username={member.username}/><strong title={member.username}>{member.username}</strong><small>{roleLabels[member.role]}</small></div>)}
      </div>
    </div>}</div>;
}

/** Ищет пользователей по логину и добавляет выбранного участника. */
export function MemberPicker({ selectedIds = [], onAdd, busy }) {
  const [search, setSearch] = useState('');
  const [results, setResults] = useState([]);
  const [selected, setSelected] = useState(null);
  const [role, setRole] = useState('editor');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const query = search.trim();
  useEffect(() => {
    const controller = new AbortController();
    setResults([]); setError(''); setLoading(Boolean(query));
    if (!query) return () => controller.abort();
    const timer = setTimeout(async () => {
      try { const list = await api('/users/search?' + new URLSearchParams({query}), 'GET', undefined, controller.signal); if (!controller.signal.aborted) setResults(list); }
      catch (err) { if (!controller.signal.aborted) setError(err.message); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    }, 250);
    return () => {clearTimeout(timer);controller.abort();};
  }, [query,retry]);
  const choices = results.filter(item => !selectedIds.includes(item.id));
  const valid = selected && !selectedIds.includes(selected.id);
  return <div className="member-picker stack">
    <label className="member-search-label">Найти участника<input type="search" maxLength={50} autoComplete="off" value={search} onKeyDown={event=>{if(event.key==='Enter')event.preventDefault();}} onChange={event => {const value=event.target.value;setSelected(null);if(value.trim()!==query){setResults([]);setError('');setLoading(Boolean(value.trim()));}setSearch(value);}} placeholder="Логин пользователя" aria-label="Поиск пользователя по логину"/></label>
    {!selected && query && <div className="member-search-results" aria-live="polite">
      {loading ? <small>Поиск…</small> : error ? <div className="stack"><small role="alert">{error}</small><button type="button" className="secondary" onClick={() => setRetry(n=>n+1)}>Повторить</button></div> : choices.length ? choices.map(item => <button key={item.id} type="button" className="secondary member-result" onClick={() => setSelected(item)}><span className="member-avatar" aria-hidden="true">{item.username.slice(0,1).toUpperCase()}</span><strong>{item.username}</strong><span aria-hidden="true">＋</span></button>) : <small>Нет доступных совпадений. Уточните логин.</small>}
    </div>}
    {valid && <div className="member-selection"><div className="row"><span className="member-avatar" aria-hidden="true">{selected.username.slice(0,1).toUpperCase()}</span><strong className="record-name">{selected.username}</strong><button type="button" className="secondary icon-action" aria-label="Отменить выбор" onClick={() => setSelected(null)}>×</button></div><div className="member-add-controls"><label>Роль<select value={role} onChange={event => setRole(event.target.value)}><option value="editor">Редактор</option><option value="viewer">Читатель</option></select></label><button type="button" disabled={busy} onClick={() => {onAdd({userId:selected.id,username:selected.username,role});setSelected(null);setSearch('');}}>Добавить</button></div><small>{role === 'editor' ? 'Может редактировать задачу.' : 'Может только просматривать задачу.'}</small></div>}
  </div>;
}
