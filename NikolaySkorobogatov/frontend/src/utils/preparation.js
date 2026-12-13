import { isTaskCompleted } from './taskFields';

const shortDay = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' });
const calendarDay = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
const clock = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });
const days = new Intl.PluralRules('ru');

export function dateKey(date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function deadlineDay(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? dateKey(date) : '';
}

export function weekDays(offset, now = new Date()) {
  const monday = now.getDate() - (now.getDay() + 6) % 7 + 7 * offset;
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth(), monday + index, 12);
    return { key: dateKey(date), title: calendarDay.format(date), short: shortDay.format(date) };
  });
}

export function timeLabel(value) {
  return clock.format(new Date(value));
}

export function examDateLabel(value) {
  return shortDay.format(new Date(value + 'T12:00:00'));
}

export function daysUntilExam(value, today) {
  const remaining = (Date.parse(value) - Date.parse(today)) / 86400000;
  if (remaining < 0) return 'Экзамен прошёл';
  if (remaining === 0) return 'Экзамен сегодня';
  const form = { one: 'день', few: 'дня', many: 'дней' }[days.select(remaining)];
  return `До экзамена ${remaining} ${form}`;
}

export function preparationTasks(tasks, recommended, today) {
  const rank = new Map(recommended.map((task, index) => [task.id, index]));
  const statuses = new Map(tasks.map(task => [task.id, task.status]));
  const active = tasks.filter(task => !isTaskCompleted(task.status)).map(task => ({
    task,
    day: deadlineDay(task.deadline),
    blockers: (task.dependencies || []).filter(dep => !isTaskCompleted(statuses.get(dep.id) ?? dep.status)),
  }));
  active.sort((a, b) => {
    const priority = (rank.get(a.task.id) ?? rank.size) - (rank.get(b.task.id) ?? rank.size);
    return priority || (a.day || '9999').localeCompare(b.day || '9999')
      || b.task.priority - a.task.priority || a.task.id - b.task.id;
  });
  return {
    overdue: active.filter(item => item.day && item.day < today),
    due: active.filter(item => item.day === today),
    ready: active.filter(item => (!item.day || item.day > today) && !item.blockers.length),
  };
}
