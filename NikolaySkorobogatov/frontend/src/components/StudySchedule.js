import { useMemo, useState } from 'react';
import { BrandLogo } from './common';
import { deadlineDay, timeLabel, weekDays } from '../utils/preparation';
import { buildStudySchedule, validDailyLimit } from '../utils/studySchedule';
import { formatDuration, isTaskCompleted } from '../utils/taskFields';

export function StudyWeek({ week, today, tasks, exams, sessions, showDeadlines = false, onOpenTask, onOpenExams }) {
  const taskById = new Map(tasks.map(task => [task.id, task]));
  const byDay = new Map(week.map(day => [day.key, { exams: [], sessions: [], deadlines: [] }]));
  for (const exam of exams) byDay.get(exam.date)?.exams.push(exam);
  for (const session of sessions) byDay.get(session.day)?.sessions.push(session);
  if (showDeadlines) {
    for (const task of tasks) byDay.get(deadlineDay(task.deadline))?.deadlines.push(task);
  }

  return <ol className="calendar-week" aria-label="События недели">
    {week.map(({ key, title }) => {
      const entries = byDay.get(key);
      const lessons = entries.sessions.filter(session => taskById.has(session.taskId));
      const minutes = lessons.reduce((sum, lesson) => sum + lesson.minutes, 0);
      return <li className={entries.exams.length ? 'calendar-day exam-day' : 'calendar-day'}
        key={key} aria-current={key === today ? 'date' : undefined}>
        <h3><time dateTime={key}>{title}</time></h3>
        {minutes > 0 && <small className="calendar-load">{formatDuration(minutes)} занятий</small>}
        {!lessons.length && !entries.exams.length && !entries.deadlines.length && <small>Свободно</small>}
        <ul className="calendar-events">
          {entries.exams.map(exam => <li key={exam.id}>
            {onOpenExams ? <button type="button" className="calendar-event calendar-exam" onClick={onOpenExams}>
              <span>{exam.name}</span><small>Экзамен</small>
            </button> : <div className="calendar-event calendar-exam"><span>{exam.name}</span><small>Экзамен</small></div>}
          </li>)}
          {lessons.map(({ taskId, minutes: lessonMinutes }) => {
            const task = taskById.get(taskId);
            const completed = isTaskCompleted(task.status);
            const content = <><span>{task.name}</span><small>{formatDuration(lessonMinutes)}{completed ? ' · выполнена' : ''}</small></>;
            return <li key={'study-' + taskId}>
              {onOpenTask ? <button type="button" className="calendar-event calendar-study" onClick={() => onOpenTask(taskId)}>
                {content}
              </button> : <div className="calendar-event calendar-study">{content}</div>}
            </li>;
          })}
          {entries.deadlines.sort((a, b) => Date.parse(a.deadline) - Date.parse(b.deadline)).map(task =>
            <li key={'due-' + task.id}><button type="button" className="secondary calendar-event calendar-deadline"
              onClick={() => onOpenTask(task.id)}>
              <span>{task.name}</span><small>Срок · {timeLabel(task.deadline)}{isTaskCompleted(task.status) ? ' · выполнена' : ''}</small>
            </button></li>)}
        </ul>
      </li>;
    })}
  </ol>;
}

export function StudyPlanner({ tasks, exams, ready, today, saved, onSave, onOpenTask, onOpenCalendar }) {
  const [editing, setEditing] = useState(!saved);
  const [dailyLimit, setDailyLimit] = useState(saved?.dailyLimit ?? 120);
  const [skipWeekends, setSkipWeekends] = useState(saved?.skipWeekends ?? false);
  const [showPreview, setShowPreview] = useState(false);
  const [offset, setOffset] = useState(0);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const preview = useMemo(() => showPreview && ready && validDailyLimit(Number(dailyLimit))
    ? buildStudySchedule(tasks, exams, today, Number(dailyLimit), skipWeekends)
    : null, [showPreview, ready, tasks, exams, today, dailyLimit, skipWeekends]);
  const byId = new Map(tasks.map(task => [task.id, task]));
  const missed = saved?.sessions.some(session => {
    const task = byId.get(session.taskId);
    return session.day < today && task && !isTaskCompleted(task.status);
  });
  const todaySessions = (saved?.sessions || []).filter(session => session.day === today && byId.has(session.taskId));
  const visibleWeek = weekDays(offset);
  const lastSession = preview?.sessions.at(-1)?.day;

  function save() {
    if (!preview) return;
    try {
      const history = (saved?.sessions || []).filter(session => session.day < today
        && isTaskCompleted(byId.get(session.taskId)?.status));
      onSave({ ...preview, sessions: [...history, ...preview.sessions] });
      setError('');
      setNotice('Расписание сохранено.');
      setEditing(false);
      setShowPreview(false);
    } catch {
      setError('Не удалось сохранить расписание в этом браузере.');
    }
  }

  return <section className="panel stack study-planner" aria-labelledby="study-title">
    <header className="row heading">
      <div><h2 id="study-title">Расписание занятий</h2>
        <p className="preparation-muted">{saved
          ? `Дневной лимит ${formatDuration(saved.dailyLimit)}${saved.skipWeekends ? ' · по будням' : ''}`
          : 'Распределите темы по дням с учётом экзаменов и зависимостей.'}</p>
      </div>
      {saved && !editing && <button type="button" className="secondary" onClick={() => { setEditing(true); setNotice(''); }}>
        Пересчитать план
      </button>}
    </header>
    {notice && <p role="status">{notice}</p>}
    {missed && <p className="schedule-message warning">Есть пропущенные занятия. Пересчитайте оставшуюся нагрузку с сегодняшнего дня.</p>}
    {saved && <div className="stack">
      {todaySessions.length ? <ul className="schedule-today">
        {todaySessions.map(({ taskId, minutes }) => <li key={taskId}>
          <button type="button" className="secondary calendar-event calendar-study" onClick={() => onOpenTask(taskId)}>
            <span>{byId.get(taskId).name}</span><small>{formatDuration(minutes)}
              {isTaskCompleted(byId.get(taskId).status) ? ' · выполнена' : ''}</small>
          </button>
        </li>)}
      </ul> : <p>На сегодня занятий по плану нет.</p>}
      <button type="button" className="secondary schedule-calendar-link" onClick={onOpenCalendar}>Открыть календарь</button>
      {!editing && ready && <UnscheduledTasks items={saved.unscheduled.filter(item => byId.has(item.taskId)
        && !isTaskCompleted(byId.get(item.taskId).status))} byId={byId} onOpenTask={onOpenTask} />}
    </div>}
    {editing && <form className="box stack" onSubmit={event => {
      event.preventDefault();
      setError('');
      setOffset(0);
      setShowPreview(true);
    }}>
      <div className="row study-settings">
        <label>Минут в день<input type="number" min="15" max="720" required value={dailyLimit}
          onChange={event => { setDailyLimit(event.target.value); setShowPreview(false); }} /></label>
        <label className="study-weekends"><input type="checkbox" checked={skipWeekends}
          onChange={event => { setSkipWeekends(event.target.checked); setShowPreview(false); }} /> Оставлять выходные свободными</label>
      </div>
      <div className="row">
        <button type="submit" disabled={!ready || !validDailyLimit(Number(dailyLimit))}>Предпросмотр плана</button>
        {saved && <button type="button" className="secondary" onClick={() => {
          setDailyLimit(saved.dailyLimit);
          setSkipWeekends(saved.skipWeekends);
          setEditing(false);
          setShowPreview(false);
          setError('');
        }}>Отмена</button>}
      </div>
    </form>}
    {preview && <section className="stack" aria-labelledby="preview-title">
      <div className="row heading"><h3 id="preview-title">Предпросмотр · {visibleWeek[0].short} – {visibleWeek[6].short}</h3>
        <div className="row" aria-label="Неделя предпросмотра">
          <button type="button" className="secondary" disabled={offset === 0} onClick={() => setOffset(offset - 1)}
            aria-label="Предыдущая неделя плана">←</button>
          <button type="button" className="secondary" disabled={!lastSession || lastSession <= visibleWeek[6].key}
            onClick={() => setOffset(offset + 1)} aria-label="Следующая неделя плана">→</button>
        </div>
      </div>
      <p className="schedule-message" role="status">{preview.sessions.length
        ? `Запланировано ${formatDuration(preview.sessions.reduce((sum, session) => sum + session.minutes, 0))} занятий.`
        : 'В расписании пока нет занятий.'}</p>
      <StudyWeek week={visibleWeek} today={today} tasks={tasks} exams={exams} sessions={preview.sessions}
        onOpenTask={onOpenTask} />
      <UnscheduledTasks items={preview.unscheduled} byId={byId} onOpenTask={onOpenTask} />
      <div className="row">
        <button type="button" onClick={save} disabled={!saved && !preview.sessions.length}>Сохранить расписание</button>
        <small className="preparation-muted">Сохраняется в этом браузере.</small>
      </div>
      {error && <p role="alert">{error}</p>}
    </section>}
  </section>;
}

function UnscheduledTasks({ items, byId, onOpenTask }) {
  if (!items.length) return null;
  return <details className="schedule-issues" open>
    <summary>Не вошли в план ({items.length})</summary>
    <ul className="preparation-list">
      {items.map(({ taskId, reason, remaining }) => <li key={taskId}>
        <button type="button" className="secondary preparation-task" onClick={() => onOpenTask(taskId)}>
          {byId.get(taskId).name}
        </button>
        <small>{reason}{remaining ? ` · ${formatDuration(remaining)}` : ''}</small>
      </li>)}
    </ul>
  </details>;
}

const demoDate = '2026-12-14';
const demoTasks = [
  { id: 1, name: 'Пределы', priority: 8, estimatedDurationMinutes: 90, dependencies: [] },
  { id: 2, name: 'Производные', priority: 9, estimatedDurationMinutes: 120, dependencies: [{ id: 1 }] },
  { id: 3, name: 'Интегралы', priority: 10, estimatedDurationMinutes: 120, dependencies: [{ id: 2 }] },
  { id: 4, name: 'Теория', priority: 5, estimatedDurationMinutes: 60, dependencies: [] },
  { id: 5, name: 'Пробник', priority: 10, estimatedDurationMinutes: 120, dependencies: [{ id: 3 }, { id: 4 }] },
  { id: 6, name: 'Разбор ошибок', priority: 7, estimatedDurationMinutes: 60, dependencies: [{ id: 5 }] },
];
const demoExams = [{ id: 1, name: 'Матанализ', date: '2026-12-20', taskIds: demoTasks.map(task => task.id) }];

export function StudyDemo({ onBack }) {
  const [dailyLimit, setDailyLimit] = useState(120);
  const plan = buildStudySchedule(demoTasks, demoExams, demoDate, dailyLimit);
  const free = dailyLimit * 6 - demoTasks.reduce((sum, task) => sum + task.estimatedDurationMinutes, 0);
  return <main className="workspace stack">
    <header className="row heading workspace-header">
      <strong className="app-brand"><BrandLogo size={32} />ExamManager</strong>
      <button type="button" className="secondary" onClick={onBack}>К планировщику</button>
    </header>
    <section className="preparation-hero stack">
      <p className="preparation-date">14–20 декабря 2026</p>
      <h1>Шесть дней до матанализа</h1>
      <p>До экзамена нужно пройти шесть тем за 9 ч 30 мин. Измените дневной лимит, чтобы увидеть распределение занятий.</p>
    </section>
    <section className="panel stack" aria-label="Демонстрационное расписание">
      <label className="demo-limit"><span>Время на занятия в день <b>{formatDuration(dailyLimit)}</b></span>
        <input type="range" min="30" max="240" step="15" value={dailyLimit}
          onChange={event => setDailyLimit(Number(event.target.value))} />
      </label>
      <p role="status" className={free < 0 ? 'schedule-message warning' : 'schedule-message'}>
        {free < 0 ? `До экзамена не хватает ${formatDuration(-free)}.`
          : free ? `Все темы помещаются до экзамена. В запасе ${formatDuration(free)}.` : 'Все темы помещаются до экзамена.'}
      </p>
      <StudyWeek week={weekDays(0, new Date(demoDate + 'T12:00:00'))} tasks={demoTasks}
        exams={demoExams} sessions={plan.sessions} />
    </section>
  </main>;
}
