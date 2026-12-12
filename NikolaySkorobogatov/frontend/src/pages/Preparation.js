import { useEffect, useState } from 'react';
import { api, fetchTaskList } from '../api/client';
import { TaskStatus } from '../components/TaskStatus';
import { dateKey, deadlineDay, examDateLabel, preparationTasks, timeLabel, weekDays } from '../utils/preparation';
import { Exams } from './Exams';

export function Preparation({ tab, tasks, tasksReady, tasksError, dataRevision, weekOffset, onWeekChange,
  onOpenTask, onTabChange, onReloadTasks }) {
  const today = dateKey(new Date());
  const [exams, setExams] = useState({ items: null, error: '', unavailable: false });
  const [examRevision, setExamRevision] = useState(0);
  function reloadExams() {
    setExams({ items: null, error: '', unavailable: false });
    setExamRevision(value => value + 1);
  }

  useEffect(() => {
    const controller = new AbortController();
    api('/exams', 'GET', undefined, controller.signal).then(items => {
      const examList = Array.isArray(items) && items.every(item => Number.isSafeInteger(item?.id)
        && typeof item.name === 'string' && typeof item.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.date)
        && Number.isFinite(Date.parse(item.date)) && Array.isArray(item.taskIds));
      if (!examList) throw new Error('Сервер вернул экзамены в неожиданном формате.');
      if (!controller.signal.aborted) setExams({ items, error: '', unavailable: false });
    }).catch(error => {
      if (!controller.signal.aborted) {
        const unavailable = [404, 405, 501].includes(error.status);
        setExams({ items: null, error: unavailable ? '' : error.message, unavailable });
      }
    });
    return () => controller.abort();
  }, [examRevision]);

  return <div className="stack preparation">
    {tasksError && <div className="panel row">
      <p role="alert">Не удалось загрузить задачи. {tasksError}</p>
      <button type="button" className="secondary" onClick={onReloadTasks}>Повторить загрузку</button>
    </div>}
    {tab === 'exams' && <Exams exams={exams} tasks={tasks} tasksReady={tasksReady && !tasksError}
      today={today} onOpenTask={onOpenTask} onReload={reloadExams} />}
    {tab === 'today' && <Today tasks={tasks} tasksReady={tasksReady && !tasksError} tasksLoading={!tasksReady && !tasksError} exams={exams.items || []}
      today={today} dataRevision={dataRevision} onOpenTask={onOpenTask} onTabChange={onTabChange} />}
    {tab === 'calendar' && <Calendar tasks={tasks} tasksLoading={!tasksReady && !tasksError} exams={exams}
      weekOffset={weekOffset} onWeekChange={onWeekChange} today={today} onOpenTask={onOpenTask}
      onTabChange={onTabChange} onReloadExams={reloadExams} />}
  </div>;
}

function Today({ tasks, tasksReady, tasksLoading, exams, today, dataRevision, onOpenTask, onTabChange }) {
  const [recommendations, setRecommendations] = useState({ items: null, error: '' });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setRecommendations({ items: null, error: '' });
    fetchTaskList('/tasks/recommended', controller.signal).then(result => {
      if (!controller.signal.aborted) setRecommendations({ items: result.tasks, error: '' });
    }).catch(error => {
      if (!controller.signal.aborted) setRecommendations({ items: null, error: error.message });
    });
    return () => controller.abort();
  }, [revision, dataRevision]);

  const groups = preparationTasks(tasks, recommendations.items || [], today);
  const nextExam = exams.filter(exam => exam.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0];
  return <section className="panel stack">
    <header><p className="preparation-date">{examDateLabel(today)}</p><h1>План на сегодня</h1></header>
    {nextExam && <div className="box row heading">
      <p>Ближайший экзамен <b>{nextExam.name}</b> · {examDateLabel(nextExam.date)}</p>
      <button type="button" className="secondary" onClick={() => onTabChange('exams')}>К экзаменам</button>
    </div>}
    {recommendations.error && <div className="row">
      <p role="alert">Рекомендуемый порядок недоступен. Задачи показаны по сроку.</p>
      <button type="button" className="secondary" onClick={() => setRevision(value => value + 1)}>Повторить</button>
    </div>}
    {tasksLoading && <p role="status">Загружаю задачи…</p>}
    {tasksReady && <>
      <DayTaskGroup title="Просрочено" items={groups.overdue} empty="Просроченных задач нет." onOpenTask={onOpenTask} />
      <DayTaskGroup title="Срок сегодня" items={groups.due} empty="На сегодня сроков нет." onOpenTask={onOpenTask} />
      <DayTaskGroup title="Можно начать" items={groups.ready.slice(0, 5)} empty="Других задач, которые можно начать, пока нет." onOpenTask={onOpenTask} />
      <div className="row">
        <button type="button" className="secondary" onClick={() => onTabChange('tasks')}>Все задачи</button>
        <button type="button" className="secondary" onClick={() => onTabChange('plan')}>Рекомендуемый порядок</button>
      </div>
    </>}
  </section>;
}

function DayTaskGroup({ title, items, empty, onOpenTask }) {
  return <section className="stack preparation-group">
    <h2>{title}</h2>
    {items.length === 0 ? <p>{empty}</p> : <ul className="preparation-list">
      {items.map(({ task, day, blockers }) => <li key={task.id}>
        <div className="row heading">
          <button type="button" className="secondary preparation-task" onClick={() => onOpenTask(task.id)}>{task.name}</button>
          <TaskStatus status={task.status} />
        </div>
        {day && <small>{examDateLabel(day)}, {timeLabel(task.deadline)}</small>}
        {blockers.length > 0 && <p className="preparation-blocked">Сначала выполнить {blockers.map(dep => `«${dep.name}»`).join(', ')}.</p>}
      </li>)}
    </ul>}
  </section>;
}

function Calendar({ tasks, tasksLoading, exams, today, weekOffset, onWeekChange, onOpenTask, onTabChange, onReloadExams }) {
  const week = weekDays(weekOffset);
  const events = new Map(week.map(day => [day.key, []]));
  for (const task of tasks) events.get(deadlineDay(task.deadline))?.push({ task });
  for (const exam of exams.items || []) events.get(exam.date)?.push({ exam });

  return <section className="panel stack">
    <header className="row heading">
      <div><p className="preparation-date">{week[0].short} – {week[6].short}</p><h1>Календарь подготовки</h1></div>
      <div className="row" aria-label="Выбор недели">
        <button type="button" className="secondary" aria-label="Предыдущая неделя" onClick={() => onWeekChange(weekOffset - 1)}>←</button>
        <button type="button" className="secondary" onClick={() => onWeekChange(0)}>Эта неделя</button>
        <button type="button" className="secondary" aria-label="Следующая неделя" onClick={() => onWeekChange(weekOffset + 1)}>→</button>
      </div>
    </header>
    {exams.error && <div className="row"><p role="alert">Не удалось загрузить даты экзаменов.</p>
      <button type="button" className="secondary" onClick={onReloadExams}>Повторить</button></div>}
    {tasksLoading && <p role="status">Загружаю сроки задач…</p>}
    <ol className="calendar-week">
      {week.map(day => {
        const entries = events.get(day.key).sort((a, b) => {
          if (a.exam || b.exam) return Number(Boolean(b.exam)) - Number(Boolean(a.exam));
          return Date.parse(a.task.deadline) - Date.parse(b.task.deadline);
        });
        return <li className="calendar-day" key={day.key} aria-current={day.key === today ? 'date' : undefined}>
          <h2><time dateTime={day.key}>{day.title}</time></h2>
          {entries.length === 0 ? <small>Нет событий</small> : <ul className="calendar-events">
            {entries.map(({ task, exam }) => task
              ? <li key={'task-' + task.id}><button type="button" className="secondary calendar-event" onClick={() => onOpenTask(task.id)}>
                <span>{task.name}</span><small>{timeLabel(task.deadline)}{task.status === 'completed' ? ' · выполнена' : ''}</small>
              </button></li>
              : <li key={'exam-' + exam.id}><button type="button" className="calendar-event" onClick={() => onTabChange('exams')}>
                <span>{exam.name}</span><small>Экзамен</small>
              </button></li>)}
          </ul>}
        </li>;
      })}
    </ol>
  </section>;
}
