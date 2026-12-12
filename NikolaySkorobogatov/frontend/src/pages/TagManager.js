import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { SystemTagLabel } from '../components/TaskForm';
import { ConfirmDialog } from '../components/common';
import { canManageTag, isSystemTag } from '../utils/taskFields';

/** Управляет видимыми тегами, созданием, переименованием и удалением. */
export function TagManager({ onChanged, user }) {
  const [items, setItems] = useState(null);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState(null);
  const [tagOpen, setTagOpen] = useState(false);
  const tagDialog=useRef(null);
  useEffect(()=>{if(!tagOpen)return;const el=tagDialog.current;el.showModal();return()=>el.close();},[tagOpen]);
  const [remove, setRemove] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Перечитывает справочник видимых тегов.
  const reload = useCallback(async () => setItems(await api('/tags?scope=VISIBLE')), []);
  useEffect(() => { reload().catch(err => setError(err.message)); }, [reload]);
  // Обновляет справочник и данные рабочего пространства.
  async function refreshAfterTagChange(message) {
    const results = await Promise.allSettled([reload(), onChanged()]);
    const failed = results.filter(result => result.status === 'rejected');
    if (failed.length) setError(message + ' Не удалось обновить данные: ' + failed.map(result => result.reason.message).join('; '));
  }
  // Создаёт новый тег или переименовывает существующий.
  async function submit(event) {
    event.preventDefault(); if (!name.trim() || busy) return;
    setBusy(true); setError('');
    try { await api(editing ? '/tags/' + editing.id : '/tags', editing ? 'PATCH' : 'POST', { name: name.trim() }); setEditing(null); setName(''); setTagOpen(false); await refreshAfterTagChange('Тег сохранён.'); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return <section className="panel stack"><div className="row heading"><h1>Теги {items !== null && <span className="task-total" aria-label={'Всего тегов: '+items.length} title="Всего тегов">{items.length}</span>}</h1><button type="button" disabled={busy} onClick={()=>{setEditing(null);setName('');setError('');setTagOpen(true);}}>+ Создать тег</button></div>
    {tagOpen&&<dialog ref={tagDialog} className="panel link-dialog" aria-labelledby="tag-dialog-title" onCancel={e=>{e.preventDefault();if(!busy)setTagOpen(false);}}><form className="stack" onSubmit={submit}><h2 id="tag-dialog-title">{editing?'Изменить тег':'Новый тег'}</h2><label>Название тега<input autoFocus value={name} onChange={e=>setName(e.target.value)} maxLength={50} required disabled={busy}/></label>{error&&<p role="alert">{error}</p>}<div className="row"><button disabled={busy||!name.trim()}>{busy?'Сохраняю…':'Сохранить'}</button><button type="button" className="secondary" disabled={busy} onClick={()=>{setTagOpen(false);setError('');}}>Отмена</button></div></form></dialog>}
    {!tagOpen && error && <div className="row"><p role="alert">{error}</p><button type="button" className="secondary" disabled={busy} onClick={() => {setError(''); refreshAfterTagChange('Повторная загрузка.');}}>Обновить данные</button></div>}{items === null ? (error ? null : <p role="status">Загрузка…</p>) : items.length ? <ul className="record-list">{items.map(item => <li className="row" key={item.id}><span className="tag-list-name"><span className="tag">{item.name}</span></span>{isSystemTag(item) ? <SystemTagLabel tag={item}/> : !canManageTag(item,user) ? <small title="Этот тег принадлежит другому пользователю">Чужой · только просмотр</small> : <><button className="secondary" disabled={busy} onClick={() => {setEditing(item);setName(item.name);setError('');setTagOpen(true);}}>Изменить</button><button className="danger-action" disabled={busy} onClick={() => setRemove(item)}>Удалить</button></>}</li>)}</ul> : <p>Тегов пока нет.</p>}
    {remove && <ConfirmDialog title="Удаление тега" message={'Удалить тег «' + remove.name + '» из справочника?'} onClose={() => setRemove(null)} onConfirm={async () => { await api('/tags/' + remove.id, 'DELETE'); setError(''); await refreshAfterTagChange('Тег удалён.'); }} />}
  </section>;
}
