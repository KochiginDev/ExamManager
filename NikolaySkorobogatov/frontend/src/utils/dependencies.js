import { api } from '../api/client';

// Планирование зависимостей без записи на сервер: проверяем весь доступный граф.
/** Проверяет план добавления и удаления рёбер без записи на сервер. */
export function planDependencyChanges(tasks, additions, removals = []) {
  const graph = new Map(tasks.map(task => [task.id, new Set((task.dependencies || []).map(dep => dep.id))]));
  const deleted = [];
  for (const edge of removals) {
    if (graph.get(edge.taskId)?.delete(edge.dependencyId)) deleted.push(edge);
  }
  // Ищет путь от вершины к цели для предварительной проверки цикла.
  function reaches(from, target) {
    const seen = new Set(), pending = [from];
    while (pending.length) {
      const id = pending.pop();
      if (id === target) return true;
      if (seen.has(id)) continue;
      seen.add(id); pending.push(...(graph.get(id) || []));
    }
    return false;
  }
  const added = [];
  for (const edge of additions) {
    const { taskId, dependencyId } = edge;
    if (taskId === dependencyId) throw new Error('Задача не может зависеть от самой себя.');
    if (!graph.has(taskId)) throw new Error('Одна из выбранных задач больше недоступна.');
    if (graph.get(taskId).has(dependencyId)) continue;
    if (!graph.has(dependencyId)) throw new Error('Одна из выбранных задач больше недоступна.');
    if (reaches(dependencyId, taskId)) throw new Error('Выбранные связи образуют цикл зависимостей. Измените выбор.');
    graph.get(taskId).add(dependencyId); added.push(edge);
  }
  return { additions: added, removals: deleted };
}

// Независимые предшественники/последователи не обязаны выполняться по очереди.
/** Строит только прямые рёбра между текущей задачей и выбранными задачами. */
export function relativeEdges(anchor, before, after) {
  return [...before.map(dependencyId => ({taskId: anchor, dependencyId})),
    ...after.map(taskId => ({taskId, dependencyId: anchor}))];
}

/** Определяет ранее сохранённые прямые связи, которые сняты пользователем. */
export function relativeRemovals(anchor, initialBefore, initialAfter, before, after) {
  return [...initialBefore.filter(id => !before.includes(id)).map(dependencyId => ({taskId: anchor, dependencyId})),
    ...initialAfter.filter(id => !after.includes(id)).map(taskId => ({taskId, dependencyId: anchor}))];
}

/** Предварительно проверяет право изменять затронутые задачи. */
export async function checkDependencyPermissions(plan, user, newId = null) {
  if (user.role === 'ADMIN') return;
  const ids = [...new Set([...plan.additions, ...plan.removals].map(edge => edge.taskId))].filter(id => id !== newId);
  for (const id of ids) {
    const full = await api('/tasks/' + id);
    const role = full.members?.find(member => member.userId === user.id)?.role;
    if (!['owner', 'editor'].includes(role)) throw new Error('Нет прав менять связи задачи «' + full.name + '».');
  }
}

/** Последовательно отправляет удаление и добавление зависимостей. */
export async function writeDependencyChanges(plan, anchor, actualId) {
  const resolve = id => id === anchor ? actualId : id;
  let done = 0;
  try {
    for (const [method, edges] of [['DELETE', plan.removals], ['POST', plan.additions]]) {
      for (const {taskId, dependencyId} of edges) {
        await api('/tasks/' + resolve(taskId) + '/dependencies/' + resolve(dependencyId), method);
        done++;
      }
    }
  } catch (err) {
    throw new Error((done ? 'Уже сохранено изменений связей: ' + done + '. ' : '') + err.message);
  }
}

// Связи направленные: dependency выполняется перед task.
/** Возвращает уникальные прямые предшественники и последователи. */
export function directLinks(task, tasks) {
  const before = [...new Map((task.dependencies || []).map(dep => [dep.id, dep])).values()];
  const after = [...new Map(tasks.filter(item => item.id !== task.id && (item.dependencies || []).some(dep => dep.id === task.id)).map(item => [item.id, item])).values()];
  return { before, after };
}
