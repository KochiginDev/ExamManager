import { deadlineDay } from './preparation';
import { isTaskCompleted } from './taskFields';

const dayMs = 86400000;
const horizonDays = 365;
const dayNumber = key => Date.parse(key) / dayMs;
const dayKey = day => new Date(day * dayMs).toISOString().slice(0, 10);

function compareTasks(a, b) {
  if (a.cutoff !== b.cutoff) return a.cutoff - b.cutoff;
  return b.task.priority - a.task.priority || a.task.id - b.task.id;
}

function enqueue(queue, node) {
  let index = queue.length;
  queue.push(node);
  while (index > 0) {
    const parent = Math.floor((index - 1) / 2);
    if (compareTasks(queue[parent], node) <= 0) break;
    queue[index] = queue[parent];
    index = parent;
  }
  queue[index] = node;
}

function dequeue(queue) {
  const first = queue[0];
  const last = queue.pop();
  if (!queue.length) return first;
  let index = 0;
  while (index * 2 + 1 < queue.length) {
    const left = index * 2 + 1;
    const right = left + 1;
    const child = right < queue.length && compareTasks(queue[right], queue[left]) < 0 ? right : left;
    if (compareTasks(last, queue[child]) <= 0) break;
    queue[index] = queue[child];
    index = child;
  }
  queue[index] = last;
  return first;
}

export function validDailyLimit(minutes) {
  return Number.isInteger(minutes) && minutes >= 15 && minutes <= 720;
}

export function buildStudySchedule(tasks, exams, startDate, dailyLimit, skipWeekends = false) {
  const start = dayNumber(startDate);
  const examDays = new Set(exams.map(exam => dayNumber(exam.date)));
  const examCutoffs = new Map();
  const pastExamCutoffs = new Map();
  for (const exam of exams) {
    const examDay = dayNumber(exam.date);
    const cutoffs = examDay < start ? pastExamCutoffs : examCutoffs;
    for (const id of exam.taskIds) cutoffs.set(id, Math.min(examDay - 1, cutoffs.get(id) ?? Infinity));
  }

  const allTasks = new Map(tasks.map(task => [task.id, task]));
  const graph = new Map();
  for (const task of allTasks.values()) {
    if (isTaskCompleted(task.status)) continue;
    const deadline = deadlineDay(task.deadline);
    graph.set(task.id, {
      task,
      cutoff: Math.min(deadline ? dayNumber(deadline) : Infinity, examCutoffs.get(task.id) ?? pastExamCutoffs.get(task.id) ?? Infinity),
      prerequisites: [],
      successors: [],
      unavailable: false,
    });
  }

  for (const node of graph.values()) {
    const prerequisiteIds = new Set();
    for (const dep of node.task.dependencies || []) {
      if (isTaskCompleted(allTasks.get(dep.id)?.status ?? dep.status)) continue;
      const prerequisite = graph.get(dep.id);
      if (!prerequisite) {
        node.unavailable = true;
        continue;
      }
      if (!prerequisiteIds.has(dep.id)) {
        prerequisiteIds.add(dep.id);
        node.prerequisites.push(prerequisite);
        prerequisite.successors.push(node);
      }
    }
    node.pending = node.prerequisites.length;
  }

  // Передаём ближайший срок от последующих тем к их предшественникам.
  const roots = [...graph.values()].filter(node => node.pending === 0);
  const ordered = [...roots];
  for (const node of ordered) {
    for (const successor of node.successors) {
      successor.pending--;
      if (successor.pending === 0) ordered.push(successor);
    }
  }
  for (const node of ordered.reverse()) {
    for (const prerequisite of node.prerequisites) prerequisite.cutoff = Math.min(prerequisite.cutoff, node.cutoff);
    node.pending = node.prerequisites.length;
  }

  const ready = [];
  for (const root of roots) enqueue(ready, root);
  const processed = new Set();
  const finished = new Set();
  const sessions = [];
  const unscheduled = [];
  let day = start;
  let available = dailyLimit;

  while (ready.length) {
    const node = dequeue(ready);
    const { task } = node;
    let remaining = task.estimatedDurationMinutes;
    const hasEstimate = Number.isSafeInteger(remaining) && remaining > 0;
    const blocked = node.unavailable || node.prerequisites.some(dep => !finished.has(dep.task.id));
    const lastDay = Math.min(node.cutoff, start + horizonDays - 1);
    processed.add(task.id);

    if (!blocked && hasEstimate) {
      while (remaining > 0 && day <= lastDay) {
        const weekday = new Date(day * dayMs).getUTCDay();
        if (!available || examDays.has(day) || (skipWeekends && (weekday === 0 || weekday === 6))) {
          day++;
          available = dailyLimit;
          continue;
        }
        const minutes = Math.min(remaining, available);
        sessions.push({ day: dayKey(day), taskId: task.id, minutes });
        available -= minutes;
        remaining -= minutes;
      }
    }

    if (!blocked && hasEstimate && remaining === 0) finished.add(task.id);
    else {
      const reason = blocked ? 'Не запланированы предшествующие темы'
        : !hasEstimate ? 'Укажите длительность'
          : node.cutoff < start ? 'Срок уже прошёл'
            : node.cutoff < start + horizonDays ? 'Не хватает времени до срока' : 'За пределами ближайших 365 дней';
      unscheduled.push({ taskId: task.id, remaining: hasEstimate ? remaining : null, reason });
    }

    for (const successor of node.successors) {
      successor.pending--;
      if (successor.pending === 0) enqueue(ready, successor);
    }
  }

  for (const { task } of graph.values()) {
    if (!processed.has(task.id)) unscheduled.push({ taskId: task.id, remaining: null, reason: 'Цикл в зависимостях' });
  }

  return { startDate, dailyLimit, skipWeekends, sessions, unscheduled };
}

export function studyPlanKey(userId) {
  return 'exammanager.study-plan.v1.' + userId;
}

export function readStudyPlan(userId) {
  try {
    const plan = JSON.parse(localStorage.getItem(studyPlanKey(userId)));
    if (validDailyLimit(plan?.dailyLimit) && Array.isArray(plan.sessions) && Array.isArray(plan.unscheduled)) return plan;
  } catch {
    return null;
  }
  return null;
}
