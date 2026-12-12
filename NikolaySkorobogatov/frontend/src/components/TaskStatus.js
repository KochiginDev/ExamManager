import { formatDuration, statuses } from '../utils/taskFields';

/** Выводит предполагаемую длительность задачи. */
export function DurationLabel({ task }) {
  const duration = formatDuration(task.estimatedDurationMinutes);
  return duration ? <span className="duration-chip" title="Предполагаемая длительность">◷ {duration}</span> : null;
}

/** Отображает текстовую и цветовую отметку статуса. */
export function TaskStatus({ status }) {
  return <span className={`task-status task-status-${status}`}>{statuses[status]}</span>;
}

/** Позволяет выбрать статус с учётом доступности действия. */
export function TaskStatusPicker({ task, onChange, disabled = false, readOnly = false }) {
  if (readOnly || !onChange) return <TaskStatus status={task.status}/>;
  return <select className={`task-status task-status-${task.status} task-status-picker`} value={task.status}
    aria-label={'Изменить статус задачи «' + task.name + '»'} title="Изменить статус" disabled={disabled}
    onChange={event => onChange(task, event.target.value)}>
    {Object.entries(statuses).map(([key,title]) => <option key={key} value={key}>{title}</option>)}
  </select>;
}
