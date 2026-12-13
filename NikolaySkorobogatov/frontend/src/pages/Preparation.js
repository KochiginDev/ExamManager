import { useEffect, useState } from 'react';
import { api, fetchTaskList } from '../api/client';
import { StudyPlanner, StudyWeek } from '../components/StudySchedule';
import { TaskStatus } from '../components/TaskStatus';
import { dateKey, examDateLabel, preparationTasks, timeLabel, weekDays } from '../utils/preparation';
import { readStudyPlan, studyPlanKey } from '../utils/studySchedule';
import { Exams } from './Exams';

const emptyExams = [];

export function Preparation({ tab, tasks, tasksReady, tasksError, dataRevision, userId, weekOffset, onWeekChange,
  onOpenTask, onTabChange, onReloadTasks }) {
  const today = dateKey(new Date());
  const [exams, setExams] = useState({ items: null, error: '', unavailable: false });
  const [examRevision, setExamRevision] = useState(0);
  const [studyPlan, setStudyPlan] = useState(() => readStudyPlan(userId));

  function saveStudyPlan(plan) {
    localStorage.setItem(studyPlanKey(userId), JSON.stringify(plan));
    setStudyPlan(plan);
  }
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
    {tab === 'today' && <>
      <TodayHeader today={today} exams={exams.items || emptyExams} onOpenExams={() => onTabChange('exams')} />
      {exams.error && <div className="panel row">
        <p role="alert">Не удалось загрузить экзамены для расчёта расписания.</p>
        <button type="button" className="secondary" onClick={reloadExams}>Повторить загрузку</button>
      </div>}
      {exams.unavailable && <p className="schedule-message">Сервер пока не отдаёт экзамены. План будет рассчитан по срокам задач.</p>}
      <StudyPlanner tasks={tasks} exams={exams.items || emptyExams} ready={tasksReady && !tasksError && Boolean(exams.items || exams.unavailable)}
        today={today} saved={studyPlan} onSave={saveStudyPlan} onOpenTask={onOpenTask} onOpenCalendar={() => onTabChange('calendar')} />
      <Today tasks={tasks} tasksReady={tasksReady && !tasksError} tasksLoading={!tasksReady && !tasksError}
        today={today} dataRevision={dataRevision} onOpenTask={onOpenTask} onTabChange={onTabChange} />
    </>}
    {tab === 'calendar' && <Calendar tasks={tasks} tasksLoading={!tasksReady && !tasksError} exams={exams}
      weekOffset={weekOffset} onWeekChange={onWeekChange} today={today} onOpenTask={onOpenTask}
      onTabChange={onTabChange} onReloadExams={reloadExams} studyPlan={studyPlan} />}
  </div>;
}

function TodayHeader({ today, exams, onOpenExams }) {
  const nextExam = exams.filter(exam => exam.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0];
  return <header className="row heading preparation-hero">
    <div><p className="preparation-date">{examDateLabel(today)}</p><h1>План на сегодня</h1></div>
    {nextExam && <button type="button" className="next-exam" onClick={onOpenExams}>
      <small>Ближайший экзамен · {examDateLabel(nextExam.date)}</small>
      <strong>{nextExam.name}</strong>
    </button>}
  </header>;
}

function Today({ tasks, tasksReady, tasksLoading, today, dataRevision, onOpenTask, onTabChange }) {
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
  return <section className="panel stack">
    <h2>Задачи подготовки</h2>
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
    <h3>{title}</h3>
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

function Calendar({ tasks, tasksLoading, exams, today, weekOffset, onWeekChange, onOpenTask, onTabChange, onReloadExams, studyPlan }) {
  const week = weekDays(weekOffset);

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
    {!studyPlan && <div className="row">
      <p>Добавьте расписание, чтобы увидеть занятия между сроками и экзаменами.</p>
      <button type="button" className="secondary" onClick={() => onTabChange('today')}>Составить расписание</button>
    </div>}
    <StudyWeek week={week} today={today} tasks={tasks} exams={exams.items || emptyExams}
      sessions={studyPlan?.sessions || []} showDeadlines onOpenTask={onOpenTask} onOpenExams={() => onTabChange('exams')} />
  </section>;
}
