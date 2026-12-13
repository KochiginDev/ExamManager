import { useEffect, useRef, useState } from 'react';
import { DependencyGroup } from './DependencyGroup';
import { MemberAvatar, MemberPicker } from './Members';
import { HelpTip } from './common';
import { directLinks, planDependencyChanges, relativeEdges, relativeRemovals } from '../utils/dependencies';
import { canManageTag, isSystemTag, isTaskCompleted, localDateTime, roleLabels, statuses } from '../utils/taskFields';

/** Обозначает тег, который нельзя редактировать. */
export function SystemTagLabel({ tag }) {
  return isSystemTag(tag) ? <small className="system-tag-label" title="Системный тег: нельзя переименовать или удалить">Системный · неизменяемый</small> : null;
}

// Нативное раскрытие сохраняет состояние полей при сворачивании.
/** Сворачиваемый раздел формы со счётчиком выбранных элементов. */
export function FormSection({ title, count, sectionRef, children }) {
  return <details ref={sectionRef} className="form-disclosure" onInvalidCapture={event => { event.currentTarget.open = true; }}>
    <summary className="form-disclosure-title"><span>{title}</span>{count > 0 && <small className="form-disclosure-count">{count}</small>}<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6"/></svg></summary>
    <div className="stack form-disclosure-body">{children}</div>
  </details>;
}

/** Единая форма создания и редактирования задачи, участников, тегов и связей. */
export function TaskForm({ task, onSave, onCancel, tags = [], directory, user, allTasks = [], adminCreate = false, initialOwnerId }) {
  const dialog = useRef(null);
  const saving = useRef(false);
  const tagsSection = useRef(null);
  const dependenciesSection = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const canManageMembers = !task || user.role === 'ADMIN' || (task.members || []).some(member => member.userId === user.id && member.role === 'owner');
  const [newMembers, setNewMembers] = useState([]);
  const [memberChanges, setMemberChanges] = useState({});
  const [ownerId, setOwnerId] = useState(()=>directory?.some(item=>item.id===initialOwnerId)?initialOwnerId:user.id);
  const [initialBefore] = useState(() => (task?.dependencies || []).map(item => item.id));
  const [initialAfter] = useState(() => task ? directLinks(task, allTasks).after.map(item => item.id) : []);
  const [dependencies, setDependencies] = useState(initialBefore);
  const [successors, setSuccessors] = useState(initialAfter);
  const dependencyChoices = [...new Map([...allTasks, ...(task?.dependencies || [])].map(item => [item.id, item])).values()].filter(item => item.id !== task?.id);
  const anchor = task?.id ?? 0;
  const dependencyGraph = [...allTasks, ...dependencyChoices.filter(item => !allTasks.some(t => t.id === item.id)), task || {id: anchor, dependencies: []}];
  // Проверяет предварительный план связей и права на затронутые задачи.
  const validDependencies = (before, after) => {
    try {
      const plan=planDependencyChanges(dependencyGraph,relativeEdges(anchor,before,after),relativeRemovals(anchor,initialBefore,initialAfter,before,after));
      return user.role==='ADMIN' || [...plan.additions,...plan.removals].every(edge=>edge.taskId===anchor || ['owner','editor'].includes(allTasks.find(item=>item.id===edge.taskId)?.currentUserRole));
    } catch { return false; }
  };
  const dependenciesValid = validDependencies(dependencies, successors);
  useEffect(() => { if (!dependenciesValid && dependenciesSection.current) dependenciesSection.current.open = true; }, [dependenciesValid]);
  const [selectedTags, setSelectedTags] = useState((task?.tags || []).map(tag => tag.id));
  const [newTags, setNewTags] = useState([]);
  const [tagName, setTagName] = useState('');
  const assignableTagIds = new Set(tags.map(tag => tag.id));
  // Чужие теги могут уже находиться на совместной задаче, хотя их нет в ASSIGNABLE.
  const attachedOnlyTags = (task?.tags || []).filter(tag => !assignableTagIds.has(tag.id));
  // Добавляет или снимает идентификатор тега в черновике.
  function toggleTag(id, checked) {
    setSelectedTags(ids => checked ? [...new Set([...ids, id])] : ids.filter(value => value !== id));
  }
  // Находит существующий тег или ставит новый в очередь создания.
  function queueTag() {
    const name = tagName.trim();
    if (!name) return;
    const sameName = tag => tag.name.toLocaleLowerCase('ru') === name.toLocaleLowerCase('ru');
    // Повторный ввод уже прикреплённого тега не должен создавать его копию.
    const existing = tags.find(tag=>sameName(tag)&&canManageTag(tag,user)) || tags.find(tag=>sameName(tag)&&isSystemTag(tag)) || (task?.tags || []).find(sameName) || tags.find(sameName);
    if (existing) toggleTag(existing.id, true);
    else if (!newTags.some(tag => tag.toLocaleLowerCase('ru') === name.toLocaleLowerCase('ru'))) setNewTags(items => [...items, name]);
    setTagName('');
  }

  // showModal переносит фокус в форму и блокирует взаимодействие со списком за окном.
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  // Читает значения формы, проверяет их и передаёт изменения в Workspace.
  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = form.get('name').trim();
    if (saving.current || busy) return;
    if (!dependenciesValid) { if (dependenciesSection.current) dependenciesSection.current.open = true; setError('Измените выбор связей: текущий набор содержит цикл или недоступную задачу.'); return; }
    if (!name) { setError('Введи название задачи.'); return; }
    if (tagName.trim()) { if (tagsSection.current) tagsSection.current.open = true; setError('Добавьте введённый тег в задачу кнопкой «Добавить тег в задачу» или очистите поле.'); return; }
    const values = { name, description: form.get('description') };
    values.priority = Number(form.get('priority'));
    const day = form.get('deadlineDate'), time = form.get('deadlineTime');
    if (!day && time) { setError('Укажите дату срока или очистите время.'); return; }
    const deadline = day ? day + 'T' + (time || '23:59') : '';
    values.deadline = task && deadline === localDateTime(task.deadline) ? task.deadline : deadline ? new Date(deadline).toISOString() : null;
    const hours = Number(form.get('durationHours') || 0);
    const minutes = Number(form.get('durationMinutes') || 0);
    const duration = hours * 60 + minutes;
    if (!Number.isInteger(duration) || duration < 0 || duration > 2147483647) { setError('Укажите допустимую длительность.'); return; }
    values.estimatedDurationMinutes = duration || null;
    values.status = form.get('status') === 'true';
    // Сравниваем с исходной формой; перед PUT объединяем изменения с актуальным ответом сервера.
    const changes = task
      ? Object.fromEntries(Object.entries(values).filter(([key, value]) =>
        value !== (key === 'status' ? isTaskCompleted(task.status) : task[key])))
      : values;
    saving.current = true;
    setBusy(true);
    setError('');
    try { await onSave(changes, { selectedTags, newTags, newMembers: newMembers.filter(member => task || member.userId !== ownerId || !adminCreate), dependencies, successors, initialBefore, initialAfter, ownerId, memberChanges }); } catch (err) { setError(err.message); } finally { saving.current = false; setBusy(false); }
  }
  return <dialog ref={dialog} className="panel task-form-dialog" aria-labelledby="task-form-title"
    onCancel={event => { event.preventDefault(); if (!busy) onCancel(); }}>
    <form className="stack" onSubmit={submit} aria-busy={busy}>
      <h2 id="task-form-title">{task ? 'Редактирование задачи' : 'Новая задача'}</h2>
      <fieldset className="task-form-body stack" disabled={busy}>
      {adminCreate && !task && <label>Владелец новой задачи<select required value={ownerId} onChange={event => {const id=Number(event.target.value);setOwnerId(id);setNewMembers(items=>items.filter(item=>item.userId!==id));}}>{(directory || [user]).map(item => <option value={item.id} key={item.id}>{item.username}</option>)}</select></label>}
      <label>Название<input name="name" defaultValue={task?.name} maxLength={255} required /></label>
      <label>Описание<textarea name="description" defaultValue={task?.description} maxLength={5000} rows={3} /></label>
      <div className="task-form-fields">
        <label>Приоритет<input name="priority" type="number" min="0" max="10" defaultValue={task?.priority ?? 5} required /></label>

        <label>Статус<select name="status" defaultValue={String(isTaskCompleted(task?.status))}>{Object.entries(statuses).map(([key,title]) => <option key={key} value={key}>{title}</option>)}</select></label>
      </div>
      <div className="deadline-fields"><span className="field-caption">Срок выполнения <HelpTip text="Можно оставить пустым. Если указана только дата, срок устанавливается на 23:59."/></span><div className="deadline-inputs"><label>Дата<input name="deadlineDate" type="date" onChange={e=>{if(!e.target.value)e.currentTarget.form.elements.deadlineTime.value='';}} defaultValue={localDateTime(task?.deadline).slice(0,10)} /></label><label>Время<input name="deadlineTime" type="time" step="60" defaultValue={localDateTime(task?.deadline).slice(11,16)} /></label><button type="button" className="secondary clear-deadline" onClick={e=>{const form=e.currentTarget.form;form.elements.deadlineDate.value='';form.elements.deadlineTime.value='';}}>Очистить</button></div></div>
      <div className="duration-field"><span className="duration-label">Длительность <HelpTip text="Оценка времени выполнения. При одинаковых приоритете и сроке сервер рекомендует сначала более короткую задачу."/></span><div className="duration-inputs"><label>Часы<input name="durationHours" type="number" min="0" max="35791394" step="1" placeholder="0" defaultValue={task?.estimatedDurationMinutes ? Math.floor(task.estimatedDurationMinutes / 60) : ''}/></label><label>Минуты<input name="durationMinutes" type="number" min="0" max="59" step="1" placeholder="0" defaultValue={task?.estimatedDurationMinutes ? task.estimatedDurationMinutes % 60 : ''}/></label></div></div>
      <FormSection title="Совместное выполнение" count={(task?.members || []).filter(member => member.role !== 'owner' && memberChanges[member.userId] !== null).length + newMembers.filter(member => task || !adminCreate || member.userId !== ownerId).length}>
        {!task && <div className="member-edit-row"><MemberAvatar username={adminCreate ? (directory || []).find(item=>item.id===ownerId)?.username || user.username : user.username}/><strong>{adminCreate ? (directory || []).find(item=>item.id===ownerId)?.username || user.username : user.username}</strong><span className="task-role">Владелец</span></div>}
        {canManageMembers ? <>
        <div className="member-form-list">{(task?.members || []).map(member => {
          const role = Object.prototype.hasOwnProperty.call(memberChanges, member.userId) ? memberChanges[member.userId] : member.role;
          return <div className="member-edit-row" key={member.userId}><MemberAvatar username={member.username}/><strong>{member.username}</strong>
            {member.role === 'owner' ? <span className="task-role">Владелец</span> : role === null ? <><small>Доступ будет удалён</small><button type="button" className="secondary" onClick={() => setMemberChanges(changes => {const next = {...changes}; delete next[member.userId]; return next;})}>Восстановить</button></> : <><select aria-label={'Роль ' + member.username} value={role} onChange={event => {const value=event.target.value;setMemberChanges(changes => {const next={...changes};if(value===member.role)delete next[member.userId];else next[member.userId]=value;return next;});}}><option value="editor">Редактор</option><option value="viewer">Читатель</option></select><button type="button" className="secondary icon-action" title="Убрать доступ" aria-label={'Убрать доступ у ' + member.username} onClick={() => setMemberChanges(changes => ({...changes,[member.userId]:null}))}>×</button></>}
          </div>;
        })}
        {newMembers.map(member => <div className="member-edit-row" key={member.userId}><MemberAvatar username={member.username}/><strong>{member.username}</strong><select aria-label={'Роль '+member.username} value={member.role} onChange={event=>setNewMembers(items=>items.map(item=>item.userId===member.userId?{...item,role:event.target.value}:item))}><option value="editor">Редактор</option><option value="viewer">Читатель</option></select><button type="button" className="secondary icon-action" aria-label={'Убрать '+member.username} onClick={() => setNewMembers(items => items.filter(item => item.userId !== member.userId))}>×</button></div>)}
        </div><MemberPicker selectedIds={[...(!task ? [adminCreate ? ownerId : user.id] : []), ...(task?.members || []).map(member => member.userId), ...newMembers.map(member => member.userId)]} busy={busy} onAdd={member => setNewMembers(items => [...items, member])} />
        </> : <><p>Управлять участниками может только владелец задачи (или администратор).</p>
          <div className="member-form-list">{(task?.members || []).map(member => <div className="member-view-row" key={member.userId}><MemberAvatar username={member.username}/><strong>{member.username}</strong><small>{roleLabels[member.role]}</small></div>)}</div></>}
      </FormSection>
      <FormSection title="Теги" count={selectedTags.length + newTags.length} sectionRef={tagsSection}>
        {tags.length > 0 && <div className="stack" role="group" aria-label="Доступные для назначения теги">
          {attachedOnlyTags.length > 0 && <strong>Доступные для назначения</strong>}
          <div className="choice-list tag-choice-list" tabIndex={0} role="group" aria-label="Список доступных тегов">{tags.map(tag => <label className="check-option" key={tag.id}><input type="checkbox" checked={selectedTags.includes(tag.id)} onChange={event => toggleTag(tag.id, event.target.checked)} /><span className="tag-choice-name">{tag.name}{adminCreate&&tag.ownerUsername&&<small className="tag-owner-name"> · {tag.ownerUsername}</small>}</span></label>)}</div>
        </div>}
        {attachedOnlyTags.length > 0 && <div className="stack" role="group" aria-label="Уже назначенные теги вне доступного списка">
          <strong>Уже назначенные теги</strong>
          <small>Эти теги отсутствуют в списке доступных для назначения. Их можно оставить или убрать из задачи. После сохранения повторное назначение может быть недоступно.</small>
          <div className="choice-list tag-choice-list" tabIndex={0} role="group" aria-label="Список уже назначенных тегов">{attachedOnlyTags.map(tag => <label className="check-option" key={tag.id}><input type="checkbox" checked={selectedTags.includes(tag.id)} onChange={event => toggleTag(tag.id, event.target.checked)} /><span className="tag-choice-name">{tag.name}{adminCreate&&tag.ownerUsername&&<small className="tag-owner-name"> · {tag.ownerUsername}</small>}</span></label>)}</div>
        </div>}
        <div className="row">{newTags.map(name => <span className="tag" key={name}>{name}<button type="button" className="secondary" aria-label={'Убрать новый тег ' + name} onClick={() => setNewTags(items => items.filter(item => item !== name))}>×</button></span>)}</div>
        <label>Свой тег<input value={tagName} maxLength={50} onChange={event => setTagName(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); queueTag(); } }} /></label><button type="button" className="secondary" disabled={!tagName.trim() || busy} onClick={queueTag}>Добавить тег в задачу</button>
      </FormSection>
      <FormSection title="Связи с другими задачами" count={dependencies.length + successors.length} sectionRef={dependenciesSection}>
        <div className="dependency-grid">
        <DependencyGroup title="До задачи" help="Все выбранные задачи должны завершиться раньше текущей." choices={dependencyChoices} selected={dependencies} otherSelected={successors} onChange={ids => {setDependencies(ids); setError('');}} canChoose={ids => validDependencies(ids, successors)}/>
        <DependencyGroup title="После задачи" help="Выбранные задачи будут зависеть от текущей." choices={dependencyChoices} selected={successors} otherSelected={dependencies} onChange={ids => {setSuccessors(ids); setError('');}} canChoose={ids => validDependencies(dependencies, ids)}/>
        </div>{!dependenciesValid && <p role="alert">Измените конфликтующие связи.</p>}
      </FormSection>

      </fieldset>
      {error && <p role="alert">{error}</p>}
      <div className="row">
        <button disabled={busy || !dependenciesValid}>{busy ? 'Сохраняю…' : 'Сохранить'}</button>
        <button disabled={busy} type="button" className="secondary" onClick={onCancel}>Отмена</button>
      </div>
    </form>
  </dialog>;
}
