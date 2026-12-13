import { useState } from 'react';
import { api } from '../api/client';
import { ConfirmDialog } from '../components/common';
import { daysUntilExam, examDateLabel } from '../utils/preparation';
import { isTaskCompleted } from '../utils/taskFields';

export function Exams({ exams, tasks, tasksReady, today, onOpenTask, onReload }) {
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [notice, setNotice] = useState('');
  const byId = new Map(tasks.map(task => [task.id, task]));
  const ordered = [...(exams.items || [])].sort((a, b) => (a.date < today) - (b.date < today)
    || a.date.localeCompare(b.date) || a.name.localeCompare(b.name, 'ru'));

  function saved(message) {
    setEditing(null);
    setNotice(message);
    onReload();
  }

  return <section className="panel stack">
    <header className="row heading">
      <h1>Экзамены</h1>
      {exams.items && !editing && <button type="button" onClick={() => { setEditing({}); setNotice(''); }}>Добавить экзамен</button>}
    </header>
    {notice && <p role="status">{notice}</p>}
    {exams.unavailable && <div className="box stack">
      <p>Сервер пока не поддерживает экзамены. Сроки задач уже доступны в календаре.</p>
      <div><button type="button" className="secondary" onClick={onReload}>Проверить подключение</button></div>
    </div>}
    {exams.error && <div className="row">
      <p role="alert">Не удалось загрузить экзамены. {exams.error}</p>
      <button type="button" className="secondary" onClick={onReload}>Повторить</button>
    </div>}
    {!exams.items && !exams.unavailable && !exams.error && <p role="status">Загружаю экзамены…</p>}
    {editing && <ExamForm key={editing.id ?? 'new'} exam={editing} tasks={tasks} tasksReady={tasksReady}
      onSaved={saved} onClose={() => setEditing(null)} />}
    {exams.items?.length === 0 && !editing && <p>Добавьте экзамен и привяжите к нему задачи подготовки.</p>}
    {ordered.length > 0 && <ul className="exam-list">
      {ordered.map(exam => {
        const linked = exam.taskIds.map(id => byId.get(id)).filter(Boolean);
        const completed = linked.filter(task => isTaskCompleted(task.status)).length;
        const count = exam.taskIds.length;
        return <li className="box stack" key={exam.id}>
          <div className="row heading"><h2>{exam.name}</h2><span className="task-role">{daysUntilExam(exam.date, today)}</span></div>
          <time dateTime={exam.date}>{examDateLabel(exam.date)}</time>
          {count > 0 && tasksReady ? <div className="exam-progress">
            <progress max={count} value={completed} aria-label={'Прогресс подготовки к экзамену «' + exam.name + '»'} />
            <span>Выполнено {completed} из {count}</span>
          </div> : count === 0 ? <p>Задачи ещё не добавлены.</p> : null}
          {linked.length > 0 && <ul className="exam-tasks">
            {linked.map(task => <li key={task.id}><button type="button" className="secondary" onClick={() => onOpenTask(task.id)}>{task.name}</button></li>)}
          </ul>}
          <div className="row">
            <button type="button" className="secondary" disabled={Boolean(editing)} onClick={() => { setEditing(exam); setNotice(''); }}>Изменить</button>
            <button type="button" className="danger-action" disabled={Boolean(editing)} onClick={() => setDeleting(exam)}>Удалить</button>
          </div>
        </li>;
      })}
    </ul>}
    {deleting && <ConfirmDialog title="Удаление экзамена"
      message={`Удалить экзамен «${deleting.name}»? Связанные задачи останутся в списке задач.`}
      onClose={() => setDeleting(null)}
      onConfirm={async () => { await api('/exams/' + deleting.id, 'DELETE'); saved('Экзамен удалён.'); }} />}
  </section>;
}

function ExamForm({ exam, tasks, tasksReady, onSaved, onClose }) {
  const [selected, setSelected] = useState(exam.taskIds || []);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const matching = tasks.filter(task => task.name.toLocaleLowerCase('ru').includes(search.trim().toLocaleLowerCase('ru')));

  async function submit(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = data.get('name').trim();
    const date = data.get('date');
    if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError('Укажите название и дату экзамена.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api(exam.id ? '/exams/' + exam.id : '/exams', exam.id ? 'PUT' : 'POST', { name, date, taskIds: selected });
      onSaved(exam.id ? 'Экзамен обновлён.' : 'Экзамен добавлен.');
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <form className="box stack" onSubmit={submit}>
    <h2>{exam.id ? 'Редактирование экзамена' : 'Новый экзамен'}</h2>
    <div className="exam-fields">
      <label>Название<input name="name" required maxLength={120} defaultValue={exam.name} /></label>
      <label>Дата<input name="date" type="date" required defaultValue={exam.date} /></label>
    </div>
    <fieldset className="stack exam-task-picker" disabled={busy || !tasksReady}>
      <legend>Задачи подготовки ({selected.length})</legend>
      {!tasksReady ? <p>Список задач пока недоступен.</p> : tasks.length === 0 ? <p>Создайте задачи в разделе «Задачи».</p> : <>
        <label>Поиск задачи<input type="search" value={search} onChange={event => setSearch(event.target.value)} /></label>
        {matching.length === 0 ? <p>Задачи не найдены.</p> : <div className="choice-list" tabIndex={0}>
          {matching.map(task => <label className="check-option" key={task.id}>
            <input type="checkbox" checked={selected.includes(task.id)} onChange={event => setSelected(current => event.target.checked
              ? [...current, task.id] : current.filter(id => id !== task.id))} />
            <span>{task.name}</span>
          </label>)}
        </div>}
      </>}
    </fieldset>
    {error && <p role="alert">{error}</p>}
    <div className="row">
      <button type="submit" disabled={busy}>{busy ? 'Сохраняю…' : 'Сохранить экзамен'}</button>
      <button type="button" className="secondary" disabled={busy} onClick={onClose}>Отмена</button>
    </div>
  </form>;
}
