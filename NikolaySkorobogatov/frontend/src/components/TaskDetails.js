import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { DurationLabel, TaskStatus, TaskStatusPicker } from './TaskStatus';
import { directLinks } from '../utils/dependencies';
import { isTaskCompleted, roleLabels } from '../utils/taskFields';

/** Показывает подробности задачи и доступные действия. */
export function TaskDetails({ task, onClose, onStatusChange, statusBusy, readOnly }) {
  return <section className="panel stack task-detail-page" aria-labelledby="task-details-title">
    <header className="row heading"><h1 id="task-details-title">{task.name}</h1><button type="button" className="secondary" onClick={onClose}>Назад</button></header>
    <div className="row"><TaskStatusPicker task={task} onChange={onStatusChange} disabled={statusBusy} readOnly={readOnly}/><span className="task-role">Приоритет {task.priority}</span><DurationLabel task={task}/></div>
    <dl className="detail-meta"><div><dt>Срок выполнения</dt><dd>{task.deadline ? new Date(task.deadline).toLocaleString('ru-RU', {year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}) : 'Не указан'}</dd></div><div><dt>Дата создания</dt><dd>{task.createdAt ? new Date(task.createdAt).toLocaleString('ru-RU') : 'Не указана'}</dd></div></dl>
    <h2>Описание</h2><p className="note">{task.description || 'У задачи пока нет описания.'}</p>
    <h2>Предшествующие задачи</h2>{task.dependencies.length ? <ul className="record-list">{task.dependencies.map(dep => <li className="row" key={dep.id}><span className="record-name">{dep.name}</span><TaskStatus status={dep.status}/></li>)}</ul> : <p>Нет зависимостей.</p>}
    <h2>Теги</h2><div className="row">{task.tags.length ? task.tags.map(tag => <span className="tag" key={tag.id}>{tag.name}</span>) : 'Нет тегов.'}</div>
    <h2>Участники</h2><ul className="record-list">{task.members.map(member => <li key={member.userId} className="row"><span className="record-name">{member.username}</span><span className="task-role">{roleLabels[member.role]}</span></li>)}</ul>
  </section>;
}

// Краткий ответ API не содержит описания. Подгружаем его при приближении
// карточки к видимой области, независимо от нажатия на многоточие.
/** Подгружает описание видимой карточки и раскрывает длинный текст. */
export function TaskDescription({ taskId, revision = 0, base = '/tasks' }) {
  const element = useRef(null);
  const [visible, setVisible] = useState(false);
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const requestKey = `${base}/${taskId}:${revision}:${attempt}`;
  const current = result?.key === requestKey ? result : null;
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') { setVisible(true); return; }
    const observer = new IntersectionObserver(entries => {
      setVisible(entries.some(entry => entry.isIntersecting));
    }, { rootMargin: '100px 0px' });
    observer.observe(element.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible || current) return;
    const controller = new AbortController();
    api(base + '/' + taskId, 'GET', undefined, controller.signal)
      .then(data => { if (!controller.signal.aborted) setResult({key: requestKey, text: data.description || ''}); })
      .catch(err => { if (!controller.signal.aborted) setResult({key: requestKey, error: err.message}); });
    return () => controller.abort();
  }, [visible, base, taskId, requestKey, current]);
  const text = current?.text?.trim() || '';
  const compact = text.replace(/\s+/gu, ' ');
  const chars = Array.from(compact);
  // Короткое превью остаётся слева; не обрываем слово, если рядом есть пробел.
  const previewLimit = 44;
  const long = chars.length > previewLimit || text !== compact;
  let preview = chars.slice(0, previewLimit).join('');
  if (chars.length > previewLimit && preview.lastIndexOf(' ') >= 30) {
    preview = preview.slice(0, preview.lastIndexOf(' '));
  }
  // Последние символы превью и многоточие остаются вместе при переносе строки.
  const previewChars = Array.from(preview);
  const previewStart = long ? previewChars.slice(0, -4).join('') : preview;
  const previewEnd = long ? previewChars.slice(-4).join('') : '';
  // Стрелка находится над прокручиваемым текстом и всегда доступна.
  const collapseButton = <button type="button" className="secondary description-more description-collapse" aria-expanded={true} aria-label="Свернуть описание" title="Свернуть описание" onClick={() => setOpen(false)}>
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 15 6-6 6 6"/></svg>
  </button>;
  return <div ref={element} className="task-description-inline">
    {!current ? <span className="description-loading" aria-hidden="true"> </span> : current.error ? <p className="description-error" role="status">Не удалось загрузить описание. <button type="button" className="secondary description-more" onClick={() => setAttempt(n => n + 1)}>Повторить</button></p> : text && (open && long ?
      <div className="description-expanded">
        {collapseButton}
        <p className="description-text is-expanded">{text}</p>
      </div> : <p className="description-text description-preview">
        {previewStart}{long && <span className="description-preview-end">{previewEnd}<button type="button" className="secondary description-more" aria-expanded={false} aria-label="Показать полное описание" title="Показать полное описание" onClick={() => setOpen(true)}>…</button></span>}
      </p>)}
  </div>;
}

/** Кратко показывает прямые связи задачи. */
export function TaskLinkSummary({ task, allTasks }) {
  const {before, after} = directLinks(task, allTasks);
  if (!before.length && !after.length) return null;
  const render = items => <ul className="record-list">{items.map(item => <li key={item.id} className="row"><span className="record-name">{item.name}</span><TaskStatus status={item.status}/></li>)}</ul>;
  return <section className="task-link-summary" aria-label="Связанные задачи">
    <div><strong>Выполнить до этой задачи</strong>{before.length ? render(before) : <small>Нет предшествующих задач.</small>}</div>
    <div><strong>Выполнить после этой задачи</strong>{after.length ? render(after) : <small>Нет последующих доступных задач.</small>}</div>
  </section>;
}

/** Раскрывает список предшественников и последователей. */
export function TaskLinkDisclosure({ task, allTasks = [], children }) {
  const [open, setOpen] = useState(false);
  const {before, after} = directLinks(task, allTasks);
  const hasLinks = before.length > 0 || after.length > 0;
  const blocked = !isTaskCompleted(task.status) && before.some(dep => !isTaskCompleted(dep.status));
  return <div className="task-links-disclosure stack">
    <div className="task-link-heading">
      <div className="task-link-heading-content">{children}</div>
      {hasLinks && <button type="button" className={'secondary task-links-toggle' + (blocked ? ' is-blocked' : '')} aria-expanded={open} aria-label={open ? 'Свернуть связи задач' : 'Показать связи задач'} title={open ? 'Свернуть связи' : 'Показать связи задач'} onClick={() => setOpen(value => !value)}>
        {blocked ? <span aria-hidden="true">!</span> : <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M10 13.5a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4l-1.6 1.6M14 10.5a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1.6-1.6"/></svg>}
      </button>}
    </div>
    {open && hasLinks && <TaskLinkSummary task={task} allTasks={allTasks}/>}
  </div>;
}
